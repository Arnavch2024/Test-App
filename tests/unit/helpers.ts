import { BrainError, type Brain, type History } from '../../src/server/brain.ts';
import { loadConfig, type Config } from '../../src/server/config.ts';
import type { FeedbackOutput, TurnOutput } from '../../src/server/persona.ts';

export const testConfig = (overrides: Partial<Config> = {}): Config => ({
  ...loadConfig({ NODE_ENV: 'test', AI_PROVIDER: 'mock' }),
  ...overrides,
});

export const output = (overrides: Partial<TurnOutput> = {}): TurnOutput => ({
  student_wellbeing: 'ok',
  approach: 'neutral',
  shower_decision: 'refusing',
  mood: 'guarded',
  worry_shared: 'none',
  reply: 'Yes, dear?',
  ...overrides,
});

const area = { rating: 'developing', observation: 'o', quote: '', next_step: 'n' } as const;
export const feedback = (overrides: Partial<FeedbackOutput> = {}): FeedbackOutput => ({
  summary: 's',
  communication: area,
  consent: area,
  dignity: area,
  try_saying: 't',
  ...overrides,
});

/** Returns queued outputs in order and records what it was sent. */
export class ScriptedBrain implements Brain {
  readonly mode = 'mock';
  readonly turns: History[] = [];
  readonly transcripts: string[] = [];
  private readonly queue: (TurnOutput | BrainError | Promise<TurnOutput>)[];
  feedbackResult: FeedbackOutput | BrainError = feedback();

  constructor(...queue: (TurnOutput | BrainError | Promise<TurnOutput>)[]) {
    this.queue = queue;
  }

  async turn(history: History) {
    this.turns.push(history);
    const next = await (this.queue.shift() ?? output());
    if (next instanceof BrainError) throw next;
    const text = JSON.stringify(next);
    return {
      data: next,
      text,
      raw: [{ signature: `sig-${this.turns.length}` }, { text }],
      model: 'script',
      costUsd: 0.01,
    };
  }

  async feedback(transcript: string) {
    this.transcripts.push(transcript);
    if (this.feedbackResult instanceof BrainError) throw this.feedbackResult;
    return { data: this.feedbackResult, text: '', model: 'script', costUsd: 0.02 };
  }
}
