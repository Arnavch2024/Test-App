import { GoogleGenAI } from '@google/genai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { History } from '../../src/server/brain.ts';
import { GeminiBrain } from '../../src/server/gemini.ts';
import { feedback, output } from './helpers.ts';

afterEach(() => vi.unstubAllGlobals());

/** Google's real SDK with the network replaced, so the request body is the real one. */
function setup(status: number | number[], ...bodies: unknown[]) {
  const requests: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', async (input: Request | string, init?: RequestInit) => {
    const body = input instanceof Request ? await input.text() : String(init?.body);
    requests.push(JSON.parse(body));
    return new Response(JSON.stringify(bodies.length > 1 ? bodies.shift() : bodies[0]), {
      status: Array.isArray(status) ? (status.shift() ?? 200) : status,
      headers: { 'content-type': 'application/json', 'retry-after': '0' },
    });
  });
  const client = new GoogleGenAI({ apiKey: 'test' });
  return { brain: new GeminiBrain(['main', 'backup'], client), requests };
}

const thought = { type: 'thought', signature: 'signed' };
const interaction = (text: string | null, status = 'completed') => ({
  id: 'i1',
  object: 'interaction',
  status,
  model: 'gemini-helium',
  steps: [
    thought,
    ...(text === null ? [] : [{ type: 'model_output', content: [{ type: 'text', text }] }]),
  ],
  usage: {
    total_input_tokens: 3000,
    total_cached_tokens: 2000,
    total_output_tokens: 60,
    total_thought_tokens: 40,
  },
});
const history: History = [
  { role: 'student', text: 'Hello' },
  { role: 'note', text: 'Trust 4' },
];

describe('GeminiBrain', () => {
  it('asks for structured output and tells Google not to store it', async () => {
    const { brain, requests } = setup(200, interaction(JSON.stringify(output())));
    const result = await brain.turn(history);
    expect(result.data.reply).toBe('Yes, dear?');
    expect(result.costUsd).toBeCloseTo((1000 * 5 + 100 * 25 + 2000 * 0.5) / 1e6);
    expect(requests[0]).toMatchObject({
      model: 'main',
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: { type: 'text', mime_type: 'application/json' },
      input: [
        {
          type: 'user_input',
          content: [
            { type: 'text', text: '[Trust 4]\nThe student says:' },
            { type: 'text', text: 'Hello' },
          ],
        },
      ],
    });
    const { schema } = requests[0]!['response_format'] as { schema: { properties: object } };
    expect(Object.keys(schema.properties)[0]).toBe('student_wellbeing');
  });

  it('sends its earlier steps back unchanged, including signatures', async () => {
    const { brain, requests } = setup(200, interaction(JSON.stringify(output())));
    const first = await brain.turn(history);
    await brain.turn([
      ...history,
      { role: 'margaret', text: first.text, raw: first.raw },
      { role: 'student', text: 'Again' },
    ]);
    const input = requests[1]!['input'] as object[];
    expect(input).toHaveLength(4);
    expect(input[1]).toMatchObject(thought);
    expect(input[2]).toMatchObject({ type: 'model_output' });
  });

  it.each([429, 503])('moves to the backup model on HTTP %i', async (status) => {
    const { brain, requests } = setup([status, 200], interaction(JSON.stringify(output())));
    expect((await brain.turn(history)).model).toBe('backup');
    expect(requests.map((r) => r['model'])).toEqual(['main', 'backup']);
  });

  it('does not try a backup when the key is wrong', async () => {
    const { brain, requests } = setup(400, {});
    await expect(brain.turn(history)).rejects.toMatchObject({ reason: 'misconfigured' });
    expect(requests).toHaveLength(1);
  });

  it('reads feedback', async () => {
    const { brain } = setup(200, interaction(JSON.stringify(feedback())));
    expect((await brain.feedback('[]')).data.summary).toBe('s');
  });

  it.each([
    ['an empty reply', interaction(null), 'declined'],
    ['a cut-off reply', interaction('{"stu', 'incomplete'), 'invalid_output'],
    ['broken JSON', interaction('nope'), 'invalid_output'],
    ['the wrong shape', interaction('{"reply":"hi"}'), 'invalid_output'],
  ])('reports %s', async (_what, body, reason) => {
    const { brain } = setup(200, body);
    const error = await brain.turn(history).catch((e: unknown) => e);
    expect(error).toMatchObject({ reason });
    expect((error as { costUsd: number }).costUsd).toBeGreaterThan(0);
  });

  it.each([
    [400, 'misconfigured'],
    [403, 'misconfigured'],
    [429, 'busy'],
    [503, 'unavailable'],
  ])('turns HTTP %i into %s', async (status, reason) => {
    const { brain } = setup(status, { error: { code: status, message: 'x', status: 'X' } });
    await expect(brain.turn(history)).rejects.toMatchObject({ reason });
  });
});

describe('spare keys', () => {
  const key = (calls: string[], name: string, status?: number) =>
    ({
      interactions: {
        create: ({ model }: { model: string }) => {
          calls.push(`${name}:${model}`);
          return Promise.reject(Object.assign(new Error('x'), { status: status ?? 429 }));
        },
      },
    }) as unknown as GoogleGenAI;

  it('tries every key at its limit, then the next model', async () => {
    const calls: string[] = [];
    const brain = new GeminiBrain(['main', 'backup'], [key(calls, 'a'), key(calls, 'b')]);
    await expect(brain.turn([])).rejects.toMatchObject({ reason: 'busy' });
    expect(calls).toEqual(['a:main', 'b:main', 'a:backup', 'b:backup']);
  });

  it('does not repeat an overloaded model on another key', async () => {
    const calls: string[] = [];
    const brain = new GeminiBrain(['main', 'backup'], [key(calls, 'a', 503), key(calls, 'b', 503)]);
    await expect(brain.turn([])).rejects.toMatchObject({ reason: 'unavailable' });
    expect(calls).toEqual(['a:main', 'a:backup']);
  });
});
