import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, {
  type FastifyInstance,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';
import { ZodError } from 'zod';
import type { ApiError, AppInfo, StartResponse } from '../shared/api.ts';
import { retryRequestSchema, startRequestSchema, turnRequestSchema } from '../shared/schemas.ts';
import { BrainError, type Brain, type BrainFailure } from './brain.ts';
import type { Config } from './config.ts';
import { DailyBudget } from './cost.ts';
import { SessionError, SessionService } from './session.ts';

const SESSION_STATUS: Record<SessionError['code'], number> = {
  not_found: 404,
  busy: 409,
  wrong_phase: 409,
  turn_limit: 409,
  full: 503,
  budget: 503,
};

const BRAIN_MESSAGE: Record<BrainFailure, string> = {
  declined: 'Margaret could not answer that. Please try saying it another way.',
  invalid_output: 'Something went wrong on our side. Please say that again.',
  busy: 'The simulator is busy. Please wait a moment and say that again.',
  misconfigured: 'The simulator is not set up correctly. Please tell your trainer.',
  unavailable: 'We lost the connection to Margaret. Please say that again.',
};

function bearer(request: FastifyRequest): string {
  return /^Bearer ([\w-]{43})$/.exec(request.headers.authorization ?? '')?.[1] ?? '';
}

function sameSecret(a: string, b: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

export interface AppOptions {
  config: Config;
  brain: Brain;
  /** Folder with the built web app. Skipped if it does not exist. */
  webRoot?: string;
  logger?: FastifyServerOptions['logger'];
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const { config, brain } = options;
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 8 * 1024,
    trustProxy: config.TRUST_PROXY,
  });
  const sessions = new SessionService(brain, config, new DailyBudget(config.MAX_DAILY_COST_USD));

  const sweeper = setInterval(() => sessions.sweep(), 60_000);
  sweeper.unref();
  app.addHook('onClose', () => clearInterval(sweeper));

  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        fontSrc: ["'self'"],
        imgSrc: ["'self'"],
        connectSrc: ["'self'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    referrerPolicy: { policy: 'no-referrer' },
  });
  app.addHook('onSend', async (request, reply) => {
    reply.header('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
    if (request.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
  });

  // Keyed by live session where there is one: a whole class can share one IP address.
  await app.register(rateLimit, {
    max: 60,
    timeWindow: '1 minute',
    // Page files and info are cheap, and a class opening the page together would hit the limit.
    allowList: (request) => !request.url.startsWith('/api/session'),
    keyGenerator: (request) => {
      const id = bearer(request);
      return id && sessions.has(id) ? `session:${hashId(id)}` : `ip:${request.ip}`;
    },
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    const send = (status: number, code: string, message: string) =>
      reply.status(status).send({ error: { code, message } } satisfies ApiError);

    if (error instanceof ZodError)
      return send(400, 'invalid_request', 'That request is not valid.');
    if (error instanceof SessionError) {
      return send(SESSION_STATUS[error.code], error.code, error.message);
    }
    if (error instanceof BrainError) {
      // Only the class and status: provider messages can echo what the student said.
      const cause = error.cause as { name?: string; status?: number } | undefined;
      request.log.error(
        { reason: error.reason, cause: cause?.name, upstreamStatus: cause?.status },
        'model call failed',
      );
      return send(503, `model_${error.reason}`, BRAIN_MESSAGE[error.reason]);
    }
    if (error.statusCode === 429) {
      return send(429, 'rate_limited', 'Too many requests. Please wait a minute.');
    }
    if (error.statusCode && error.statusCode < 500) {
      return send(error.statusCode, 'invalid_request', 'That request is not valid.');
    }
    request.log.error({ name: error.name, stack: error.stack }, 'unexpected error');
    return send(500, 'internal', 'Something went wrong. Please try again.');
  });

  // Hosts poll this often, so it must never be refused.
  app.get('/healthz', { config: { rateLimit: false } }, async () => ({ ok: true }));

  app.get('/api/info', async (): Promise<AppInfo> => ({
    mode: brain.mode,
    provider:
      config.AI_PROVIDER === 'openai' && config.OPENAI_BASE_URL ? 'other' : config.AI_PROVIDER,
    accessCodeRequired: config.ACCESS_CODE !== '',
    trainer: { name: config.TRAINER_NAME, contact: config.TRAINER_CONTACT },
  }));

  app.post(
    '/api/session',
    { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } },
    async (request, reply): Promise<StartResponse | ApiError> => {
      const { accessCode = '', scenario } = startRequestSchema.parse(request.body);
      if (config.ACCESS_CODE && !sameSecret(accessCode, config.ACCESS_CODE)) {
        reply.status(401);
        return { error: { code: 'access_code', message: 'That class code is not right.' } };
      }
      return sessions.start(scenario);
    },
  );

  app.post('/api/session/turn', async (request) => {
    const id = bearer(request);
    const body = turnRequestSchema.parse(request.body);
    const started = performance.now();
    const response = await sessions.turn(id, body);
    // Never logged: what was said, or who it concerned.
    request.log.info(
      {
        kind: response.kind,
        ms: Math.round(performance.now() - started),
        sessionCostUsd: Number(sessions.costUsd(id).toFixed(5)),
      },
      'turn completed',
    );
    return response;
  });

  app.post('/api/session/pause', async (request) => sessions.pause(bearer(request)));

  app.post('/api/session/resume', async (request) => {
    await sessions.resume(bearer(request));
    return { ok: true };
  });

  app.post('/api/session/end', async (request) => {
    const id = bearer(request);
    const response = await sessions.end(id);
    request.log.info(
      { kind: response.kind, sessionCostUsd: Number(sessions.costUsd(id).toFixed(5)) },
      'session ended',
    );
    return response;
  });

  app.post('/api/session/retry', async (request) => {
    const { turn } = retryRequestSchema.parse(request.body);
    return sessions.retry(bearer(request), turn);
  });

  if (options.webRoot && existsSync(options.webRoot)) {
    await app.register(fastifyStatic, { root: options.webRoot });
    // Pages the browser draws itself, so that reloading one works.
    for (const page of ['/room', '/feedback']) {
      app.get(page, (_request, reply) => reply.sendFile('index.html'));
    }
  }
  app.setNotFoundHandler((_request, reply) =>
    reply
      .status(404)
      .send({ error: { code: 'not_found', message: 'Not found.' } } satisfies ApiError),
  );

  return app;
}

function hashId(id: string): string {
  return createHash('sha256').update(id).digest('base64url');
}
