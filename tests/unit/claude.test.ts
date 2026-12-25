import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { ClaudeBrain } from '../../src/server/claude.ts';
import { DailyBudget, costOf } from '../../src/server/cost.ts';
import { output } from './helpers.ts';

/** A real SDK client whose network is replaced, so the request body is the real one. */
function setup(status: number, body: unknown) {
  const requests: { body: Record<string, unknown>; headers: Headers }[] = [];
  const client = new Anthropic({
    apiKey: 'test',
    maxRetries: 0,
    fetch: async (_url, init) => {
      requests.push({ body: JSON.parse(String(init?.body)), headers: new Headers(init?.headers) });
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', 'retry-after-ms': '1' },
      });
    },
  });
  return { brain: new ClaudeBrain('claude-opus-5-6', client), requests };
}

const message = (text: string, stop_reason = 'end_turn') => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-6',
  stop_reason,
  content: [{ type: 'text', text }],
  usage: { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 2000 },
});
const history = [{ role: 'student' as const, text: 'Hello' }];

describe('ClaudeBrain', () => {
  it('asks for structured output at low effort, with caching and a refusal fallback', async () => {
    const { brain, requests } = setup(200, message(JSON.stringify(output())));
    const result = await brain.turn(history);
    expect(result.data.reply).toBe('Yes, dear?');
    expect(result.costUsd).toBeCloseTo(0.0064);
    const { body, headers } = requests[0]!;
    expect(body).toMatchObject({
      model: 'claude-opus-5-6',
      fallbacks: 'default',
      cache_control: { type: 'ephemeral' },
      output_config: { effort: 'low', format: { type: 'json_schema' } },
    });
    expect(headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    // Wellbeing has to be judged before the reply is written.
    const format = (body['output_config'] as { format: { schema: { properties: object } } }).format;
    expect(Object.keys(format.schema.properties)[0]).toBe('student_wellbeing');
    expect(Object.keys(format.schema.properties).at(-1)).toBe('reply');
  });

  it('sends its earlier reply back unchanged, and app notes as system messages', async () => {
    const { brain, requests } = setup(200, message(JSON.stringify(output())));
    const first = await brain.turn(history);
    await brain.turn([
      ...history,
      { role: 'margaret', text: first.text, raw: first.raw },
      { role: 'student', text: 'Again' },
      { role: 'note', text: 'Trust 4' },
    ]);
    expect(requests[1]!.body['messages']).toEqual([
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: first.raw },
      { role: 'user', content: 'Again' },
      { role: 'system', content: 'Trust 4' },
    ]);
  });

  it.each([
    ['refusal', '', 'declined'],
    ['max_tokens', '{"student', 'invalid_output'],
    ['schema_enforcement_failed', '{"x":1}', 'invalid_output'],
    ['end_turn', 'not json', 'invalid_output'],
    ['end_turn', '{"reply":"hi"}', 'invalid_output'],
  ])('turns stop reason %s (%s) into %s and still counts the cost', async (stop, text, reason) => {
    const { brain } = setup(200, message(text, stop));
    await expect(brain.turn(history)).rejects.toMatchObject({ reason, costUsd: 0.0064 });
  });

  it.each([
    [401, 'misconfigured'],
    [429, 'busy'],
    [529, 'unavailable'],
  ])('turns HTTP %i into %s', async (status, reason) => {
    const { brain } = setup(status, { type: 'error', error: { type: 'x', message: 'x' } });
    await expect(brain.turn(history)).rejects.toMatchObject({ reason });
  });
});

it('reports missing credentials as a setup problem, not a glitch to retry', async () => {
  const error = new Anthropic.CredentialsError('none found');
  const client = { beta: { messages: { create: () => Promise.reject(error) } } };
  const brain = new ClaudeBrain('claude-opus-5-6', client as unknown as Anthropic);
  await expect(brain.turn(history)).rejects.toMatchObject({ reason: 'misconfigured' });
});

describe('cost', () => {
  const million = {
    input: 1e6,
    output: 1e6,
    cacheRead: 1e6,
    cacheWrite: 1e6,
  };
  it('prices each kind of token', () => {
    expect(costOf('claude-opus-5-6', million)).toBeCloseTo(4 + 20 + 0.2 + 5);
  });
  it('assumes the highest price for an unknown model', () => {
    expect(costOf('mystery', million)).toBeGreaterThan(costOf('claude-opus-5-6', million));
  });
  it('resets the budget at midnight UTC', () => {
    let now = Date.UTC(2026, 0, 1, 23, 59);
    const budget = new DailyBudget(1, () => now);
    budget.add(1);
    expect(budget.exhausted).toBe(true);
    now += 2 * 60_000;
    expect(budget.exhausted).toBe(false);
  });
});
