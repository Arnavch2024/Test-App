import { z } from 'zod';

const flag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  /** "mock" is a scripted offline stand-in. It is never selected automatically. */
  AI_PROVIDER: z.enum(['gemini', 'claude', 'openai', 'mock']).default('gemini'),
  /** Defaults to the provider's usual model. */
  MODEL: z.string().optional(),
  /** Gemini only: tried in order when MODEL is overloaded or out of quota. */
  BACKUP_MODELS: z
    .string()
    .default('gemini-3.1-flash-lite')
    .transform((v) =>
      v
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean),
    ),
  GEMINI_API_KEY: z.string().optional(),
  /** Optional spares, used when an earlier key has reached its limit. */
  GEMINI_API_KEY_2: z.string().optional(),
  GEMINI_API_KEY_3: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  /** Another service, or a local model runner, that speaks OpenAI's Chat Completions format. */
  OPENAI_BASE_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** Shared class code. Leave empty only on a private machine. */
  ACCESS_CODE: z.string().max(100).default(''),
  TRAINER_NAME: z.string().default('your trainer'),
  TRAINER_CONTACT: z.string().default('Ask at your training desk'),
  EMERGENCY_TEXT: z
    .string()
    .default('If you or anyone else is in immediate danger, call your local emergency number now.'),
  SESSION_TTL_MINUTES: z.coerce.number().positive().default(30),
  MAX_TURNS: z.coerce.number().int().positive().default(40),
  MAX_SESSIONS: z.coerce.number().int().positive().default(500),
  MAX_DAILY_COST_USD: z.coerce.number().positive().default(20),
  /** Set to true only behind a proxy that overwrites X-Forwarded-For. */
  TRUST_PROXY: flag,
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const present = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ''));
  const parsed = envSchema.safeParse(present);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
