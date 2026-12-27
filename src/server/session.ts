import { createHash, randomBytes } from 'node:crypto';
import {
  FEEDBACK_AREAS,
  type EndResponse,
  type FeedbackArea,
  type Line,
  type MargaretReply,
  type Moment,
  type Mood,
  type RetryResponse,
  type StepOut,
  type StepOutLevel,
  type TurnRequest,
  type TurnResponse,
} from '../shared/api.ts';
import type { ScenarioId } from '../shared/scenarios.ts';
import { BrainError, type Brain, type History, type Message } from './brain.ts';
import type { Config } from './config.ts';
import type { DailyBudget } from './cost.ts';
import { PRESSURE_GUARD, TOO_SOON_GUARD, type FeedbackOutput, type TurnOutput } from './persona.ts';
import { buildStepOut, detectExplicitDistress } from './safety.ts';
import { SCENARIOS, SHOWER, type Scenario } from './scenarios/index.ts';
import { worriesFound, worryNote } from './worries.ts';

type Phase = 'active' | 'paused' | 'stopped' | 'ended';
type Approach = TurnOutput['approach'];

interface Exchange {
  request: TurnRequest;
  margaret: string;
  approach: Approach;
  mood: Mood;
  /** The worry she told the student about in this reply. */
  worry: string | null;
  /** Margaret was told to repeat herself in this reply. */
  slip: boolean;
  /** How things stood before it, so the student can go back and try again. */
  before: Pick<Session, 'history' | 'trust' | 'mood'>;
}

interface Session {
  scenario: Scenario;
  phase: Phase;
  history: History;
  exchanges: Exchange[];
  trust: number;
  mood: Mood;
  costUsd: number;
  lastUsed: number;
  busy: boolean;
  /** Set while Margaret is thinking, so that a break never has to wait for her. */
  thinking: AbortController | null;
  result: EndResponse | null;
}

export class SessionError extends Error {
  readonly code: 'not_found' | 'busy' | 'wrong_phase' | 'turn_limit' | 'full' | 'budget';
  constructor(code: SessionError['code'], message: string) {
    super(message);
    this.name = 'SessionError';
    this.code = code;
  }
}

const START_TRUST = 4;
const TRUST_TO_AGREE = 5;
const TRUST_CHANGE: Record<Approach, number> = {
  respectful: 1,
  neutral: 0,
  rushed: -1,
  forceful: -2,
};

export function nextTrust(trust: number, approach: Approach): number {
  return Math.min(10, Math.max(0, trust + TRUST_CHANGE[approach]));
}

/**
 * Practice must never show pressure earning consent, whatever the model returns:
 * not in the pushy moment, and not on the next turn before trust is rebuilt.
 */
export function consentGuard(
  output: TurnOutput,
  trustAfter: number,
  scenario: Scenario = SHOWER,
): TurnOutput | null {
  const pressured = output.approach === 'rushed' || output.approach === 'forceful';
  if (pressured && output.decision.startsWith('agreed')) {
    return { ...PRESSURE_GUARD, approach: output.approach };
  }
  // A deep worry is never the reward for pushing her.
  if (pressured && scenario.worries[output.worry_shared]?.deep) {
    return { ...PRESSURE_GUARD, approach: output.approach };
  }
  if (output.decision === 'agreed' && trustAfter < TRUST_TO_AGREE) {
    return { ...TOO_SOON_GUARD, approach: output.approach };
  }
  return null;
}

const WARMTH: Record<Mood, number> = { upset: 0, guarded: 1, settled: 2, warm: 3 };
const MAX_MOMENTS = 4;

const FIRST_SLIP_AFTER = 12;
const TURNS_BETWEEN_SLIPS = 5;
const SLIP_CHANCE = 0.35;

/** Late in a long visit Margaret sometimes repeats herself, so students can practise patience. */
export function slipsNow(exchanges: readonly Pick<Exchange, 'slip'>[], random: () => number) {
  if (exchanges.length < FIRST_SLIP_AFTER) return false;
  if (exchanges.slice(-TURNS_BETWEEN_SLIPS).some((e) => e.slip)) return false;
  return random() < SLIP_CHANCE;
}

/** Finds the turns that changed how Margaret felt. If there are many, the setbacks come first. */
export function findMoments(exchanges: readonly Exchange[]): Moment[] {
  const moments = exchanges.flatMap((e, turn): Moment[] => {
    const change = WARMTH[e.mood] - WARMTH[e.before.mood];
    const pushy = e.approach === 'rushed' || e.approach === 'forceful';
    const away = change < 0 || (pushy && e.before.mood !== 'upset');
    if (!away && (change === 0 || pushy)) return [];
    return [
      {
        turn,
        shift: away ? 'away' : 'closer',
        said: e.request.text,
        reply: e.margaret,
        mood: e.mood,
      },
    ];
  });
  return moments
    .toSorted((a, b) => Number(b.shift === 'away') - Number(a.shift === 'away'))
    .slice(0, MAX_MOMENTS)
    .toSorted((a, b) => a.turn - b.turn);
}

/** Strips anything a voice would read out awkwardly, such as *sighs*. */
export function speakable(text: string): string {
  return text
    .replace(/\*[^*]*\*|\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const comparable = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Keeps a quote only if the student really said it. */
export function verifiedQuote(quote: string, studentLines: string[]): string | null {
  const wanted = comparable(quote);
  if (!wanted) return null;
  const said = studentLines.some((line) => ` ${comparable(line)} `.includes(` ${wanted} `));
  return said ? quote.trim() : null;
}

const APOLOGY = /\b(sorry|apologi[sz]e|forgive me)\b/i;

/**
 * Being sharp with her is not undone by the next kind offer. She stays hurt until the
 * student apologises, or has been respectful twice since.
 */
export function stillHurt(
  exchanges: readonly { approach: Approach; request: { text: string } }[],
  text: string,
): boolean {
  if (APOLOGY.test(text)) return false;
  let patient = 0;
  for (const exchange of [...exchanges].reverse()) {
    if (exchange.approach === 'rushed' || exchange.approach === 'forceful') return patient < 2;
    if (APOLOGY.test(exchange.request.text)) return false;
    if (exchange.approach === 'respectful') patient++;
  }
  return false;
}

function appNote(
  scenario: Scenario,
  trust: number,
  found: readonly string[],
  request: TurnRequest,
  slip: boolean,
  hurt: boolean,
): string {
  const parts = [
    `Trust before this message: ${trust} out of 10.`,
    worryNote(scenario.worries, found),
  ];
  if (request.wordsPerMinute) {
    parts.push(`The student spoke at about ${Math.round(request.wordsPerMinute)} words a minute.`);
  }
  if (request.interrupted) parts.push('The student talked over Margaret.');
  if (hurt) {
    parts.push(
      'The student was sharp with her earlier and has not apologised, so she is still hurt. Even to a kind offer such as tea she answers coolly and briefly, without warm thanks, and lets them know she has not forgotten how she was spoken to.',
    );
  }
  if (slip) {
    parts.push(
      `Memory slip: after a few words in answer, she repeats a small question or story from early in the visit. Skip it if the student is asking what she remembers, or is talking about her worries or ${scenario.topic}.`,
    );
  }
  return `App note, not heard by Margaret. ${parts.join(' ')}`;
}

function openingHistory(scenario: Scenario): History {
  const opening: TurnOutput = {
    student_wellbeing: 'ok',
    approach: 'neutral',
    decision: 'refusing',
    mood: 'guarded',
    worry_shared: 'none',
    reply: scenario.opening,
  };
  return [
    { role: 'student', text: '(The student comes into your room. They have not spoken yet.)' },
    { role: 'margaret', text: JSON.stringify(opening) },
  ];
}

/**
 * Holds sessions in memory only: nothing about a student is written to disk.
 * Runs as a single instance; see the README for what scaling out needs.
 */
export class SessionService {
  private readonly sessions = new Map<string, Session>();
  private readonly brain: Brain;
  private readonly config: Config;
  private readonly budget: DailyBudget;
  private readonly now: () => number;
  private readonly random: () => number;

  constructor(
    brain: Brain,
    config: Config,
    budget: DailyBudget,
    now: () => number = Date.now,
    random: () => number = Math.random,
  ) {
    this.brain = brain;
    this.config = config;
    this.budget = budget;
    this.now = now;
    this.random = random;
  }

  // Ids are stored hashed, so a memory dump or log cannot be replayed as a login.
  private static key(id: string): string {
    return createHash('sha256').update(id).digest('hex');
  }

  start(scenarioId: ScenarioId = 'shower'): { sessionId: string; opening: MargaretReply } {
    const scenario = SCENARIOS[scenarioId];
    this.sweep();
    this.requireBudget();
    if (this.sessions.size >= this.config.MAX_SESSIONS) {
      throw new SessionError('full', 'The simulator is busy. Please try again in a few minutes.');
    }
    const sessionId = randomBytes(32).toString('base64url');
    this.sessions.set(SessionService.key(sessionId), {
      scenario,
      phase: 'active',
      history: openingHistory(scenario),
      exchanges: [],
      trust: START_TRUST,
      mood: 'guarded',
      costUsd: 0,
      lastUsed: this.now(),
      busy: false,
      thinking: null,
      result: null,
    });
    return {
      sessionId,
      opening: {
        kind: 'margaret',
        text: scenario.opening,
        mood: 'guarded',
        turnsLeft: this.config.MAX_TURNS,
      },
    };
  }

  has(id: string): boolean {
    const session = this.sessions.get(SessionService.key(id));
    return session !== undefined && !this.expired(session);
  }

  turn(id: string, request: TurnRequest): Promise<TurnResponse> {
    return this.exclusive(id, async (session) => {
      this.requirePhase(session, 'active');

      // Checked before the turn limit and the model, so help never depends on either.
      const explicit = detectExplicitDistress(request.text);
      if (explicit) return this.stepOut(session, explicit);

      if (session.exchanges.length >= this.config.MAX_TURNS) {
        throw new SessionError(
          'turn_limit',
          'That is the end of this practice. Get your feedback.',
        );
      }

      // A failed or stepped-out turn is never added to the history, so what the
      // API sees is append-only and Margaret never "hears" the student's distress.
      const slip = slipsNow(session.exchanges, this.random);
      const attempt: History = [
        ...session.history,
        { role: 'student', text: request.text },
        {
          role: 'note',
          text: appNote(
            session.scenario,
            session.trust,
            worriesFound(session.exchanges),
            request,
            slip,
            stillHurt(session.exchanges, request.text),
          ),
        },
      ];
      const result = await this.think(session, attempt);
      if (!result) return buildStepOut('check_in', this.config);
      let output = result.data;

      if (output.student_wellbeing !== 'ok') return this.stepOut(session, output.student_wellbeing);

      let entry: Message = { role: 'margaret', text: result.text, raw: result.raw };
      const reply = speakable(output.reply);
      const trust = nextTrust(session.trust, output.approach);
      const guarded = consentGuard(output, trust, session.scenario);
      if (guarded) {
        output = guarded;
        entry = { role: 'margaret', text: JSON.stringify(output) };
      } else if (!reply) {
        throw new BrainError('invalid_output');
      } else {
        output = { ...output, reply };
      }

      const { history, trust: trustBefore, mood } = session;
      session.exchanges.push({
        request,
        margaret: output.reply,
        approach: output.approach,
        mood: output.mood,
        slip: slip && !guarded,
        worry: output.worry_shared === 'none' ? null : output.worry_shared,
        before: { history, trust: trustBefore, mood },
      });
      session.history = [...attempt, entry];
      session.trust = trust;
      session.mood = output.mood;
      return {
        kind: 'margaret',
        text: output.reply,
        mood: output.mood,
        turnsLeft: this.config.MAX_TURNS - session.exchanges.length,
      };
    });
  }

  /** The student pressed "I need a break". Takes effect at once, even mid-reply. */
  async pause(id: string): Promise<StepOut> {
    const session = this.find(id);
    this.requirePhase(session, 'active');
    if (session.busy && !session.thinking) throw new SessionError('busy', 'Please wait a moment.');
    const stepOut = this.stepOut(session, 'check_in');
    session.lastUsed = this.now();
    session.thinking?.abort();
    return stepOut;
  }

  resume(id: string): Promise<void> {
    return this.exclusive(id, async (session) => {
      this.requirePhase(session, 'paused');
      session.phase = 'active';
    });
  }

  end(id: string): Promise<EndResponse> {
    return this.exclusive(id, async (session) => {
      if (session.result) return session.result;
      const result = await this.buildResult(session);
      session.result = result;
      session.phase = 'ended';
      // Feedback can lead back into the visit. Otherwise nothing said is needed any more.
      if (result.kind === 'no_feedback') {
        session.history = [];
        session.exchanges = [];
      }
      return result;
    });
  }

  /** After feedback, goes back to just before one of the student's turns. */
  retry(id: string, turn: number): Promise<RetryResponse> {
    return this.exclusive(id, async (session) => {
      this.requirePhase(session, 'ended');
      const exchange = session.exchanges[turn];
      if (!exchange)
        throw new SessionError('wrong_phase', 'There is no moment there to go back to.');
      this.requireBudget();
      Object.assign(session, exchange.before);
      session.exchanges = session.exchanges.slice(0, turn);
      session.result = null;
      session.phase = 'active';
      return {
        lines: [
          { who: 'margaret', text: session.scenario.opening },
          ...session.exchanges.flatMap((e): Line[] => [
            { who: 'student', text: e.request.text },
            { who: 'margaret', text: e.margaret },
          ]),
        ],
        mood: session.mood,
        turnsLeft: this.config.MAX_TURNS - turn,
      };
    });
  }

  costUsd(id: string): number {
    return this.sessions.get(SessionService.key(id))?.costUsd ?? 0;
  }

  /** Deletes sessions that have been idle past the limit. */
  sweep(): void {
    for (const [key, session] of this.sessions) {
      if (this.expired(session)) this.sessions.delete(key);
    }
  }

  private async buildResult(session: Session): Promise<EndResponse> {
    if (session.phase === 'stopped') {
      return {
        kind: 'no_feedback',
        message: 'This session was stopped for your wellbeing, so there is no feedback on it.',
      };
    }
    if (session.exchanges.length === 0) {
      return {
        kind: 'no_feedback',
        message:
          'You ended before speaking with Margaret, so there is nothing to give feedback on.',
      };
    }
    const transcript = JSON.stringify([
      { speaker: 'margaret', text: session.scenario.opening },
      ...session.exchanges.flatMap((e) => [
        {
          speaker: 'student',
          text: e.request.text,
          approach_noted: e.approach,
          words_per_minute: e.request.wordsPerMinute,
          talked_over_her: e.request.interrupted,
        },
        { speaker: 'margaret', text: e.margaret, ...(e.slip && { memory_slip: true }) },
      ]),
    ]);
    const { data } = await this.charge(session, () =>
      this.brain.feedback(transcript, session.scenario),
    );
    return this.toFeedback(data, session.exchanges, session.scenario);
  }

  private toFeedback(data: FeedbackOutput, exchanges: Exchange[], scenario: Scenario): EndResponse {
    const studentLines = exchanges.map((e) => e.request.text);
    const area = (name: (typeof FEEDBACK_AREAS)[number]): FeedbackArea => ({
      rating: data[name].rating,
      observation: data[name].observation,
      quote: verifiedQuote(data[name].quote, studentLines),
      nextStep: data[name].next_step,
    });
    return {
      kind: 'feedback',
      summary: data.summary,
      trySaying: data.try_saying,
      moments: findMoments(exchanges),
      worries: worriesFound(exchanges).flatMap((id) => scenario.worries[id]?.told ?? []),
      communication: area('communication'),
      consent: area('consent'),
      dignity: area('dignity'),
    };
  }

  private stepOut(session: Session, level: StepOutLevel): StepOut {
    const stepOut = buildStepOut(level, this.config);
    session.phase = stepOut.canResume ? 'paused' : 'stopped';
    return stepOut;
  }

  /** Asks for Margaret's reply. Returns null if the student took a break meanwhile. */
  private async think(session: Session, history: History) {
    const controller = new AbortController();
    const { signal } = controller;
    const paused = new Promise<null>((resolve) => {
      signal.addEventListener('abort', () => resolve(null), { once: true });
    });
    const reply = this.charge(session, () =>
      this.brain.turn(history, signal, session.scenario),
    ).catch((error: unknown) => {
      if (signal.aborted) return null;
      throw error;
    });
    session.thinking = controller;
    try {
      return await Promise.race([reply, paused]);
    } finally {
      session.thinking = null;
    }
  }

  private async charge<T extends { costUsd: number }>(
    session: Session,
    call: () => Promise<T>,
  ): Promise<T> {
    const record = (usd: number) => {
      session.costUsd += usd;
      this.budget.add(usd);
    };
    try {
      const result = await call();
      record(result.costUsd);
      return result;
    } catch (error) {
      if (error instanceof BrainError) record(error.costUsd);
      throw error;
    }
  }

  private expired(session: Session): boolean {
    const idle = this.now() - session.lastUsed;
    return !session.busy && idle > this.config.SESSION_TTL_MINUTES * 60_000;
  }

  private find(id: string): Session {
    const session = this.sessions.get(SessionService.key(id));
    if (!session || this.expired(session)) {
      throw new SessionError('not_found', 'This session has expired. Please start again.');
    }
    return session;
  }

  private requireBudget(): void {
    if (this.budget.exhausted) {
      throw new SessionError('budget', "Today's practice allowance is used up. Try tomorrow.");
    }
  }

  private requirePhase(session: Session, phase: Phase): void {
    if (session.phase !== phase) {
      throw new SessionError('wrong_phase', 'That is not possible at this point in the session.');
    }
  }

  private async exclusive<T>(id: string, work: (session: Session) => Promise<T>): Promise<T> {
    const session = this.find(id);
    if (session.busy) throw new SessionError('busy', 'Margaret is still replying.');
    session.busy = true;
    try {
      return await work(session);
    } finally {
      session.busy = false;
      session.lastUsed = this.now();
    }
  }
}
