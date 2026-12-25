import OpenAI from 'openai';
import { describe, expect, it } from 'vitest';
import type { History } from '../../src/server/brain.ts';
import { OpenAIBrain } from '../../src/server/openai.ts';
import { createBrain, modelOf } from '../../src/server/providers.ts';
import { feedback, output, testConfig } from './helpers.ts';

/** OpenAI's real SDK with the network replaced, so the request body is the real one. */
function setup(status: number, body: unknown, sendEffort = true) {
  const requests: Record<string, unknown>[] = [];
  const client = new OpenAI({
    apiKey: 'test',
    fetch: async (_url, init) => {
      requests.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', 'retry-after-ms': '1' },
      });
    },
  });
  return { brain: new OpenAIBrain('gpt-6-luna', client, sendEffort), requests };
}

const completion = (content: string | null, choice = {}, message = {}) => ({
  id: 'c1',
  object: 'chat.completion',
  model: 'gpt-6-luna',
  choices: [
    {
      index: 0,
      finish_reason: 'stop',
      message: { role: 'assistant', content, refusal: null, ...message },
      ...choice,
    },
  ],
  usage: {
    prompt_tokens: 3000,
    completion_tokens: 100,
    prompt_tokens_details: { cached_tokens: 2000 },
  },
});
const good = JSON.stringify(output());
const history: History = [
  { role: 'student', text: 'Hello' },
  { role: 'note', text: 'Trust 4' },
  { role: 'margaret', text: '{"reply":"Oh."}' },
  { role: 'student', text: 'Again' },
];

describe('OpenAIBrain', () => {
  it('sends the conversation and asks for strict structured output', async () => {
    const { brain, requests } = setup(200, completion(good));
    const result = await brain.turn(history);
    expect(result.data.reply).toBe('Yes, dear?');
    expect(result.costUsd).toBeCloseTo((1000 * 0.1 + 100 * 0.5 + 2000 * 0.01) / 1e6);
    expect(requests[0]).toMatchObject({
      model: 'gpt-6-luna',
      reasoning_effort: 'low',
      response_format: { type: 'json_schema', json_schema: { strict: true } },
      messages: [
        { role: 'system' },
        { role: 'user', content: '[Trust 4]\nThe student says:\nHello' },
        { role: 'assistant', content: '{"reply":"Oh."}' },
        { role: 'user', content: 'Again' },
      ],
    });
  });

  it('leaves out the effort setting for other services', async () => {
    const { brain, requests } = setup(200, completion(JSON.stringify(feedback())), false);
    expect((await brain.feedback('[]')).data.summary).toBe('s');
    expect(requests[0]).not.toHaveProperty('reasoning_effort');
  });

  it.each([
    ['a refusal', completion(null, {}, { refusal: 'No' }), 'declined'],
    ['a blocked reply', completion('', { finish_reason: 'content_filter' }), 'declined'],
    ['a cut-off reply', completion('{"stu', { finish_reason: 'length' }), 'invalid_output'],
    ['broken JSON', completion('nope'), 'invalid_output'],
    ['no choices', { ...completion(good), choices: [] }, 'declined'],
  ])('reports %s', async (_what, body, reason) => {
    await expect(setup(200, body).brain.turn(history)).rejects.toMatchObject({ reason });
  });

  it.each([
    [400, 'x', 'misconfigured'],
    [401, 'x', 'misconfigured'],
    [429, 'rate_limit_exceeded', 'busy'],
    [429, 'insufficient_quota', 'misconfigured'],
    [503, 'x', 'unavailable'],
  ])('turns HTTP %i (%s) into %s', async (status, code, reason) => {
    const { brain } = setup(status, { error: { message: 'x', code } });
    await expect(brain.turn(history)).rejects.toMatchObject({ reason });
  });
});

describe('choosing OpenAI or a compatible service', () => {
  const custom = { AI_PROVIDER: 'openai', OPENAI_BASE_URL: 'http://localhost:11434/v1' } as const;

  it('needs a key for OpenAI itself, but not for a local model', () => {
    expect(() => createBrain(testConfig({ AI_PROVIDER: 'openai' }))).toThrow(/OPENAI_API_KEY/);
    expect(createBrain(testConfig({ ...custom, MODEL: 'some-model' })).mode).toBe('live');
  });

  it('needs to be told the model for another service', () => {
    expect(() => createBrain(testConfig(custom))).toThrow(/MODEL/);
    expect(modelOf(testConfig({ AI_PROVIDER: 'openai' }))).toBe('gpt-6-luna');
  });
});
