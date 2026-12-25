import { resolve } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server/app.ts';
import { BrainError } from '../../src/server/brain.ts';
import { loadConfig, type Config } from '../../src/server/config.ts';
import { MockBrain } from '../../src/server/mock.ts';
import { createBrain } from '../../src/server/providers.ts';
import { ScriptedBrain, testConfig } from './helpers.ts';

let app: FastifyInstance;
afterEach(() => app?.close());

async function setup(overrides: Partial<Config> = {}) {
  app = await buildApp({ config: testConfig(overrides), brain: new MockBrain() });
  return app;
}

const post = (url: string, payload?: object, id?: string) =>
  app.inject({
    method: 'POST',
    url,
    ...(payload && { payload }),
    ...(id && { headers: { authorization: `Bearer ${id}` } }),
  });

async function start(): Promise<string> {
  return (await post('/api/session', {})).json().sessionId;
}

describe('API', () => {
  it('runs a whole session', async () => {
    await setup();
    const id = await start();
    await post('/api/session/turn', { text: "Hello, I'm Sam" }, id);
    const recall = await post('/api/session/turn', { text: 'Do you remember me?' }, id);
    expect(recall.json().text).toContain('Sam');
    expect((await post('/api/session/pause', undefined, id)).json().kind).toBe('step_out');
    expect((await post('/api/session/resume', undefined, id)).statusCode).toBe(200);
    expect((await post('/api/session/end', undefined, id)).json().kind).toBe('feedback');
  });

  it('keeps students apart', async () => {
    await setup();
    const [a, b] = [await start(), await start()];
    await post('/api/session/turn', { text: "I'm Sam" }, a);
    const reply = await post('/api/session/turn', { text: 'Do you remember me?' }, b);
    expect(reply.json().text).not.toContain('Sam');
  });

  it.each([
    ['no text', {}],
    ['blank', { text: '   ' }],
    ['too long', { text: 'x'.repeat(2001) }],
    ['impossible pace', { text: 'hi', wordsPerMinute: 9999 }],
    ['unknown field', { text: 'hi', trust: 10 }],
  ])('rejects a bad turn: %s', async (_why, payload) => {
    await setup();
    expect((await post('/api/session/turn', payload, await start())).statusCode).toBe(400);
  });

  it('rejects missing and made-up session ids', async () => {
    await setup();
    expect((await post('/api/session/turn', { text: 'hi' })).statusCode).toBe(404);
    expect((await post('/api/session/turn', { text: 'hi' }, 'A'.repeat(43))).statusCode).toBe(404);
  });

  it('asks for the class code when one is set', async () => {
    await setup({ ACCESS_CODE: 'roses' });
    expect((await post('/api/session', {})).statusCode).toBe(401);
    expect((await post('/api/session', { accessCode: 'nope' })).statusCode).toBe(401);
    expect((await post('/api/session', { accessCode: 'roses' })).statusCode).toBe(200);
  });

  it('limits how fast sessions can be created', async () => {
    await setup();
    const codes = [];
    for (let i = 0; i < 41; i++) codes.push((await post('/api/session', {})).statusCode);
    expect(codes.slice(0, 40).every((c) => c === 200)).toBe(true);
    expect(codes[40]).toBe(429);
  });

  it('gives each student their own rate limit on a shared network', async () => {
    await setup({ MAX_TURNS: 200 });
    const [a, b] = [await start(), await start()];
    let last = 0;
    for (let i = 0; i < 61; i++)
      last = (await post('/api/session/turn', { text: 'hi' }, a)).statusCode;
    expect(last).toBe(429);
    expect((await post('/api/session/turn', { text: 'hi' }, b)).statusCode).toBe(200);
  });

  it("never refuses the host's health checks", async () => {
    await setup();
    const codes = new Set<number>();
    for (let i = 0; i < 100; i++) codes.add((await app.inject('/healthz')).statusCode);
    expect([...codes]).toEqual([200]);
  });

  it('lets a whole class open the page at once', async () => {
    await setup();
    const codes = new Set<number>();
    for (let i = 0; i < 100; i++) codes.add((await app.inject('/api/info')).statusCode);
    expect(codes).toEqual(new Set([200]));
  });

  it('limits guessing at session ids', async () => {
    await setup();
    let last = 0;
    for (let i = 0; i < 61; i++) {
      const guess = String(i).padStart(43, 'A');
      last = (await post('/api/session/turn', { text: 'hi' }, guess)).statusCode;
    }
    expect(last).toBe(429);
  });

  it('serves the web app only from its own folder', async () => {
    app = await buildApp({
      config: testConfig(),
      brain: new MockBrain(),
      webRoot: resolve('public'),
    });
    expect((await app.inject('/favicon.svg')).statusCode).toBe(200);
    expect((await app.inject('/../package.json')).statusCode).toBe(404);
    expect((await app.inject('/%2e%2e/package.json')).statusCode).not.toBe(200);
  });

  it('sends security headers', async () => {
    await setup();
    const { headers } = await app.inject('/api/info');
    expect(headers['content-security-policy']).toContain("default-src 'none'");
    expect(headers['content-security-policy']).not.toContain('unsafe');
    expect(headers['permissions-policy']).toContain('microphone=(self)');
    expect(headers['cache-control']).toBe('no-store');
  });

  it('reports a model failure without leaking details, and logs no speech', async () => {
    const logged: string[] = [];
    const sink = new Writable({
      write(chunk, _encoding, done) {
        logged.push(String(chunk));
        done();
      },
    });
    const cause = new Error('upstream echoed: PRIVATE WORDS');
    const brain = new ScriptedBrain(new BrainError('unavailable', { cause }));
    app = await buildApp({ config: testConfig(), brain, logger: { stream: sink } });
    const response = await post('/api/session/turn', { text: 'PRIVATE WORDS' }, await start());
    expect(response.statusCode).toBe(503);
    expect(response.body).not.toContain('PRIVATE');
    expect(logged.join('')).toContain('model call failed');
    expect(logged.join('')).not.toContain('PRIVATE');
  });
});

describe('config', () => {
  it('uses the live model unless mock is asked for', () => {
    expect(loadConfig({}).AI_PROVIDER).not.toBe('mock');
  });
  it('refuses to start without a Gemini key instead of falling back', () => {
    expect(() => createBrain(loadConfig({}))).toThrow(/GEMINI_API_KEY/);
  });
  it('explains what is wrong', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/PORT/);
  });
  it('treats empty values as unset', () => {
    expect(loadConfig({ TRAINER_NAME: '' }).TRAINER_NAME).toBe('your trainer');
  });
});
