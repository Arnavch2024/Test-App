import { describe, expect, it } from 'vitest';
import { BrainError } from '../../src/server/brain.ts';
import { DailyBudget } from '../../src/server/cost.ts';
import { PRESSURE_GUARD, TOO_SOON_GUARD } from '../../src/server/persona.ts';
import { SHOWER } from '../../src/server/scenarios/index.ts';
import {
  SessionService,
  nextTrust,
  slipsNow,
  speakable,
  verifiedQuote,
  stillHurt,
} from '../../src/server/session.ts';
import { ScriptedBrain, feedback, output, testConfig } from './helpers.ts';

function setup(brain = new ScriptedBrain(), overrides = {}, random = () => 1) {
  const clock = { now: Date.UTC(2026, 11, 23) };
  const config = testConfig(overrides);
  const now = () => clock.now;
  const service = new SessionService(
    brain,
    config,
    new DailyBudget(config.MAX_DAILY_COST_USD, now),
    now,
    random,
  );
  const { sessionId: id } = service.start();
  return { service, id, brain, clock };
}

describe('memory', () => {
  it('sends the whole conversation, unchanged and append-only', async () => {
    const { service, id, brain } = setup();
    await service.turn(id, { text: "Hello, I'm Sam" });
    await service.turn(id, { text: 'Do you remember my name?' });
    const [first, second] = brain.turns;
    expect(second!.slice(0, first!.length)).toEqual(first);
    expect(JSON.stringify(second)).toContain("I'm Sam");
    // Thinking blocks must be replayed exactly or the API rejects the request.
    expect(JSON.stringify(second)).toContain('sig-1');
  });

  it('leaves a failed turn out of the history so it can be retried', async () => {
    const { service, id, brain } = setup(new ScriptedBrain(new BrainError('unavailable')));
    await expect(service.turn(id, { text: 'one' })).rejects.toThrow(BrainError);
    await service.turn(id, { text: 'two' });
    expect(JSON.stringify(brain.turns[1])).not.toContain('"one"');
  });
});

describe('her worries, a dependency graph', () => {
  const note = (brain: ScriptedBrain, turn: number) => String(brain.turns[turn]!.at(-1)!.text);
  const heard = (
    worry_shared: 'cold' | 'fall',
    approach: 'respectful' | 'forceful' = 'respectful',
  ) => output({ worry_shared, approach });
  const found = async (service: SessionService, id: string) => {
    const result = await service.end(id);
    return result.kind === 'feedback' ? result.worries : null;
  };

  it('opens a deeper worry only after the one it rests on', async () => {
    const { service, id, brain } = setup(new ScriptedBrain(heard('cold'), heard('fall')));
    for (const text of ['one', 'two', 'three']) await service.turn(id, { text });
    expect(note(brain, 0)).toMatch(/may bring up now: told.*cold.*Not to bring up.*fall.*privacy/);
    expect(note(brain, 1)).toMatch(/already told: cold.*may bring up now:.*fall.*Not to.*privacy/);
    expect(note(brain, 2)).toMatch(/already told: cold.*fall.*may bring up now:.*privacy/);
    expect(await found(service, id)).toEqual(
      ['cold', 'fall'].map((worry) => SHOWER.worries[worry]!.told),
    );
  });

  it('never gives a deep worry to a student who is pushing', async () => {
    const { service, id } = setup(new ScriptedBrain(heard('fall', 'forceful')));
    const reply = await service.turn(id, { text: 'Tell me now.' });
    expect(reply).toMatchObject({ kind: 'margaret', text: PRESSURE_GUARD.reply });
    expect(await found(service, id)).toEqual([]);
  });

  it('does not count a cross remark to a pushy student as heard', async () => {
    const { service, id, brain } = setup(new ScriptedBrain(heard('cold', 'forceful')));
    await service.turn(id, { text: 'one' });
    await service.turn(id, { text: 'two' });
    expect(note(brain, 1)).not.toContain('already told');
  });

  it('forgets later worries when the student goes back', async () => {
    const { service, id, brain } = setup(new ScriptedBrain(output(), heard('cold')));
    await service.turn(id, { text: 'one' });
    await service.turn(id, { text: 'two' });
    await service.end(id);
    await service.retry(id, 1);
    await service.turn(id, { text: 'again' });
    expect(note(brain, 2)).not.toContain('already told');
  });
});

describe('memory slips on a long visit', () => {
  const talk = async (random: () => number, turns: number) => {
    const visit = setup(new ScriptedBrain(), {}, random);
    for (let i = 0; i < turns; i++) await visit.service.turn(visit.id, { text: `line ${i}` });
    const slips = visit.brain.turns.flatMap((h, i) =>
      String(h.at(-1)!.text).includes('Memory slip') ? [i] : [],
    );
    return { ...visit, slips };
  };

  it('never happens early, and is spaced out after that', async () => {
    const { slips } = await talk(() => 0, 26);
    expect(slips).toEqual([12, 18, 24]);
  });

  it('only happens some of the time', () => {
    const long = Array.from({ length: 20 }, () => ({ slip: false }));
    expect(slipsNow(long, () => 0.1)).toBe(true);
    expect(slipsNow(long, () => 0.9)).toBe(false);
  });

  it('still sends her everything that was said', async () => {
    const { brain } = await talk(() => 0, 14);
    expect(JSON.stringify(brain.turns.at(-1))).toContain('line 0');
  });

  it('tells the feedback which reply it was, and nothing on a short visit', async () => {
    const long = await talk(() => 0, 13);
    await long.service.end(long.id);
    expect(long.brain.transcripts[0]!.match(/memory_slip/g)).toHaveLength(1);
    const short = await talk(() => 0, 12);
    await short.service.end(short.id);
    expect(short.brain.transcripts[0]).not.toContain('memory_slip');
  });
});

describe('approach', () => {
  it('moves trust with the approach and keeps it in range', () => {
    expect(nextTrust(4, 'respectful')).toBe(5);
    expect(nextTrust(4, 'forceful')).toBe(2);
    expect(nextTrust(1, 'forceful')).toBe(0);
    expect(nextTrust(10, 'respectful')).toBe(10);
  });

  it('tells Margaret about trust, pace and interruptions', async () => {
    const { service, id, brain } = setup(new ScriptedBrain(output({ approach: 'forceful' })));
    await service.turn(id, { text: 'Get up', wordsPerMinute: 231.4, interrupted: true });
    await service.turn(id, { text: 'Sorry' });
    const note = (turn: number) => String(brain.turns[turn]!.at(-1)!.text);
    expect(note(0)).toMatch(/4 out of 10.*231 words a minute.*talked over/);
    expect(note(1)).toContain('2 out of 10');
    expect(note(1)).not.toContain('words a minute');
  });

  it.each(['rushed', 'forceful'] as const)('never lets a %s student win consent', async (a) => {
    const agreed = output({
      approach: a,
      decision: 'agreed',
      reply: 'Oh, all right.',
    });
    const { service, id, brain } = setup(new ScriptedBrain(agreed));
    const reply = await service.turn(id, { text: 'You have to. Now.' });
    expect(reply).toMatchObject({ kind: 'margaret', text: PRESSURE_GUARD.reply });
    await service.turn(id, { text: 'Fine' });
    expect(JSON.stringify(brain.turns[1])).not.toContain('Oh, all right.');
  });

  it('does not let her agree to a shower straight after being pushed', async () => {
    const { service, id } = setup(
      new ScriptedBrain(
        output({ approach: 'forceful' }),
        output({ approach: 'respectful', decision: 'agreed', reply: 'Lead on.' }),
      ),
    );
    await service.turn(id, { text: 'Get up now' });
    expect(await service.turn(id, { text: 'Sorry. Ready?' })).toMatchObject({
      text: TOO_SOON_GUARD.reply,
    });
  });

  it('accepts agreement given to a respectful student', async () => {
    const agreed = output({
      approach: 'respectful',
      decision: 'agreed',
      reply: 'Go on then.',
    });
    const { service, id } = setup(new ScriptedBrain(agreed));
    expect(await service.turn(id, { text: 'Whenever suits you' })).toMatchObject({
      text: 'Go on then.',
    });
  });
});

describe('stepping out of character', () => {
  it('acts on explicit distress without calling the model', async () => {
    const { service, id, brain } = setup();
    const reply = await service.turn(id, { text: "I'm having a panic attack" });
    expect(reply).toMatchObject({ kind: 'step_out', level: 'distressed', canResume: false });
    expect(brain.turns).toHaveLength(0);
  });

  it("drops Margaret's reply when the model sees distress", async () => {
    const brain = new ScriptedBrain(output({ student_wellbeing: 'distressed', reply: 'SECRET' }));
    const { service, id } = setup(brain);
    const reply = await service.turn(id, { text: 'This is just like my nan' });
    expect(reply.kind).toBe('step_out');
    expect(JSON.stringify(reply)).not.toContain('SECRET');
  });

  it('stops for good after distress, without scoring the student', async () => {
    const brain = new ScriptedBrain(output(), output({ student_wellbeing: 'distressed' }));
    const { service, id } = setup(brain);
    await service.turn(id, { text: 'Hello' });
    await service.turn(id, { text: 'I am crying' });
    await expect(service.turn(id, { text: 'Hello again' })).rejects.toThrow();
    await expect(service.resume(id)).rejects.toThrow();
    expect((await service.end(id)).kind).toBe('no_feedback');
    expect(brain.transcripts).toHaveLength(0);
  });

  it('lets the student carry on after a check-in, and Margaret never heard it', async () => {
    const brain = new ScriptedBrain(output({ student_wellbeing: 'check_in' }));
    const { service, id } = setup(brain);
    await service.turn(id, { text: 'I feel shaky' });
    await expect(service.turn(id, { text: 'Hello' })).rejects.toThrow();
    await service.resume(id);
    await service.turn(id, { text: 'Hello' });
    expect(JSON.stringify(brain.turns[1])).not.toContain('shaky');
  });

  it('lets a student take a break while Margaret is thinking', async () => {
    const brain = new ScriptedBrain(new Promise(() => {}));
    const { service, id } = setup(brain);
    const waiting = service.turn(id, { text: 'Hello there' });
    expect((await service.pause(id)).level).toBe('check_in');
    expect((await waiting).kind).toBe('step_out');
    await service.resume(id);
    expect((await service.turn(id, { text: 'Me again' })).kind).toBe('margaret');
    expect(JSON.stringify(brain.turns[1])).not.toContain('Hello there');
  });

  it('still helps a distressed student who has run out of turns', async () => {
    const { service, id } = setup(undefined, { MAX_TURNS: 1 });
    await service.turn(id, { text: 'Hello' });
    await expect(service.turn(id, { text: 'More' })).rejects.toMatchObject({ code: 'turn_limit' });
    expect((await service.turn(id, { text: 'I want to die' })).kind).toBe('step_out');
  });
});

describe('feedback', () => {
  it('keeps only quotes the student really said', async () => {
    const { service, id, brain } = setup();
    const area = { rating: 'strong', observation: 'o', next_step: 'n' } as const;
    brain.feedbackResult = feedback({
      communication: { ...area, quote: 'would you like some tea' },
      consent: { ...area, quote: 'I will never rush you' },
    });
    await service.turn(id, { text: 'Hello Margaret, would you like some tea?' });
    const result = await service.end(id);
    expect(result).toMatchObject({
      kind: 'feedback',
      communication: { quote: 'would you like some tea' },
      consent: { quote: null },
      dignity: { quote: null },
    });
  });

  it('returns the same result if asked twice, and pays once', async () => {
    const { service, id, brain } = setup();
    await service.turn(id, { text: 'Hello' });
    expect(await service.end(id)).toEqual(await service.end(id));
    expect(brain.transcripts).toHaveLength(1);
    expect(service.costUsd(id)).toBeCloseTo(0.03);
  });

  it('can be retried after a failure', async () => {
    const { service, id, brain } = setup();
    await service.turn(id, { text: 'Hello' });
    brain.feedbackResult = new BrainError('busy');
    await expect(service.end(id)).rejects.toThrow(BrainError);
    brain.feedbackResult = feedback();
    expect((await service.end(id)).kind).toBe('feedback');
  });

  it('is told about pace and interruptions', async () => {
    const { service, id, brain } = setup();
    await service.turn(id, { text: 'Quick', wordsPerMinute: 240, interrupted: true });
    await service.end(id);
    expect(brain.transcripts[0]).toMatch(/"words_per_minute":240,"talked_over_her":true/);
  });

  it('gives none if the student never spoke', async () => {
    const { service, id, brain } = setup();
    expect((await service.end(id)).kind).toBe('no_feedback');
    expect(brain.transcripts).toHaveLength(0);
  });

  it('matches whole words, ignoring case and punctuation', () => {
    expect(verifiedQuote('HELLO, margaret', ['Oh hello Margaret!'])).toBe('HELLO, margaret');
    expect(verifiedQuote('he', ['Oh hello Margaret!'])).toBeNull();
    expect(verifiedQuote('  ', ['Oh hello'])).toBeNull();
  });
});

describe('going back to a moment', () => {
  const visit = () =>
    setup(
      new ScriptedBrain(
        output({ approach: 'respectful', mood: 'settled', reply: 'Hello, Sam.' }),
        output({ approach: 'forceful', mood: 'upset', reply: 'No.' }),
        output({ approach: 'neutral', mood: 'upset', reply: 'Hm.' }),
        output({ approach: 'respectful', mood: 'guarded', reply: 'Very well.' }),
      ),
    );
  const talkThrough = async ({ service, id }: ReturnType<typeof visit>) => {
    for (const text of ["I'm Sam", 'Get up now', 'Well?', 'I was rude, sorry']) {
      await service.turn(id, { text });
    }
    return service.end(id);
  };

  it('finds the lines that changed how she felt', async () => {
    const result = await talkThrough(visit());
    expect(result).toMatchObject({
      moments: [
        { turn: 0, shift: 'closer', said: "I'm Sam", mood: 'settled' },
        { turn: 1, shift: 'away', said: 'Get up now', reply: 'No.', mood: 'upset' },
        { turn: 3, shift: 'closer', mood: 'guarded' },
      ],
    });
  });

  it('puts everything back as it was, and Margaret forgets what came after', async () => {
    const session = visit();
    const { service, id, brain } = session;
    await talkThrough(session);
    expect(await service.retry(id, 1)).toEqual({
      lines: [
        { who: 'margaret', text: SHOWER.opening },
        { who: 'student', text: "I'm Sam" },
        { who: 'margaret', text: 'Hello, Sam.' },
      ],
      mood: 'settled',
      turnsLeft: testConfig().MAX_TURNS - 1,
    });
    await service.turn(id, { text: 'Would you like some tea?' });
    // The same history and trust as the first time, with only the new line different.
    expect(brain.turns.at(-1)!.slice(0, -2)).toEqual(brain.turns[1]!.slice(0, -2));
    expect(brain.turns.at(-1)!.at(-1)).toEqual(brain.turns[1]!.at(-1));
    expect(JSON.stringify(brain.turns.at(-1))).not.toContain('Get up now');
    await service.end(id);
    expect(brain.transcripts).toHaveLength(2);
    expect(brain.transcripts[1]).toContain('some tea');
    expect(brain.transcripts[1]).not.toContain('Get up now');
  });

  it('is only possible after feedback, and to a turn that happened', async () => {
    const session = visit();
    const { service, id } = session;
    await service.turn(id, { text: "I'm Sam" });
    await expect(service.retry(id, 0)).rejects.toMatchObject({ code: 'wrong_phase' });
    await service.end(id);
    await expect(service.retry(id, 1)).rejects.toMatchObject({ code: 'wrong_phase' });
  });

  it('is not offered to a student who was stopped for their wellbeing', async () => {
    const { service, id } = visit();
    await service.turn(id, { text: "I'm Sam" });
    await service.turn(id, { text: "I'm having a panic attack" });
    await service.end(id);
    await expect(service.retry(id, 0)).rejects.toMatchObject({ code: 'wrong_phase' });
  });

  it('shows at most four moments, keeping the setbacks', async () => {
    const swing = [
      output({ approach: 'respectful', mood: 'warm' }),
      output({ approach: 'forceful', mood: 'upset' }),
    ];
    const { service, id } = setup(new ScriptedBrain(...swing, ...swing, ...swing));
    for (let i = 0; i < 6; i++) await service.turn(id, { text: `line ${i}` });
    const result = await service.end(id);
    const moments = result.kind === 'feedback' ? result.moments : [];
    expect(moments.map((m) => m.turn)).toEqual([0, 1, 3, 5]);
  });
});

describe('limits', () => {
  it('rejects a second message while Margaret is replying', async () => {
    let release: (value: ReturnType<typeof output>) => void = () => {};
    const slow = new Promise<ReturnType<typeof output>>((resolve) => (release = resolve));
    const { service, id } = setup(new ScriptedBrain(slow));
    const first = service.turn(id, { text: 'one' });
    await expect(service.turn(id, { text: 'two' })).rejects.toMatchObject({ code: 'busy' });
    release(output());
    expect((await first).kind).toBe('margaret');
  });

  it('forgets idle sessions', () => {
    const { service, id, clock } = setup();
    expect(service.has(id)).toBe(true);
    clock.now += 31 * 60_000;
    expect(service.has(id)).toBe(false);
  });

  it('refuses new sessions over the daily budget until the next day', async () => {
    const { service, id, clock } = setup(undefined, { MAX_DAILY_COST_USD: 0.01 });
    await service.turn(id, { text: 'Hello' });
    expect(() => service.start()).toThrow(/allowance/);
    clock.now += 24 * 60 * 60_000;
    expect(() => service.start()).not.toThrow();
  });

  it('caps the number of sessions', () => {
    const { service } = setup(undefined, { MAX_SESSIONS: 1 });
    expect(() => service.start()).toThrow(/busy/);
  });
});

it('removes stage directions before they are spoken', () => {
  expect(speakable('*sighs* Oh, [looks away]  hello.')).toBe('Oh, hello.');
});

describe('after being sharp', () => {
  const said = (approach: 'respectful' | 'neutral' | 'forceful', text = 'x') => ({
    approach,
    request: { text },
  });

  it('keeps her hurt through one kind offer', () => {
    expect(stillHurt([said('forceful'), said('respectful')], 'Would you like tea?')).toBe(true);
  });

  it('lets an apology or lasting patience repair it', () => {
    expect(stillHurt([said('forceful')], "I'm sorry, Margaret.")).toBe(false);
    expect(stillHurt([said('forceful'), said('neutral', 'Sorry about that')], 'Tea?')).toBe(false);
    expect(stillHurt([said('forceful'), said('respectful'), said('respectful')], 'Tea?')).toBe(
      false,
    );
    expect(stillHurt([said('respectful')], 'Tea?')).toBe(false);
  });
});
