import type { z } from 'zod';
import type { FeedbackOutput, TurnOutput } from './persona.ts';
import type { Scenario } from './scenarios/types.ts';

/** One entry in a conversation, in a form no AI provider owns. */
export type Message =
  | { role: 'student'; text: string }
  /** A note from the app that Margaret does not hear. */
  | { role: 'note'; text: string }
  /** `raw` is the provider's own copy of the reply, which it needs back unchanged. */
  | { role: 'margaret'; text: string; raw?: unknown };

export type History = readonly Message[];

export interface BrainResult<T> {
  data: T;
  /** The reply as the model wrote it. */
  text: string;
  raw?: unknown;
  /** The model that answered, which may be a backup. */
  model: string;
  /** At the provider's paid rates, even if the key is on a free plan. */
  costUsd: number;
}

/** The language model behind Margaret. */
export interface Brain {
  readonly mode: 'live' | 'mock';
  turn(
    history: History,
    signal?: AbortSignal,
    scenario?: Scenario,
  ): Promise<BrainResult<TurnOutput>>;
  feedback(transcript: string, scenario?: Scenario): Promise<BrainResult<FeedbackOutput>>;
}

export type BrainFailure = 'declined' | 'invalid_output' | 'busy' | 'misconfigured' | 'unavailable';

export class BrainError extends Error {
  readonly reason: BrainFailure;
  readonly costUsd: number;
  constructor(reason: BrainFailure, options: { cause?: unknown; costUsd?: number } = {}) {
    super(`Model call failed: ${reason}`, { cause: options.cause });
    this.name = 'BrainError';
    this.reason = reason;
    this.costUsd = options.costUsd ?? 0;
  }
}

/** Never trusts a provider's promise that its JSON matches the schema. */
export function parseOutput<S extends z.ZodType>(
  schema: S,
  text: string,
  costUsd: number,
): z.infer<S> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (cause) {
    throw new BrainError('invalid_output', { cause, costUsd });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new BrainError('invalid_output', { cause: parsed.error, costUsd });
  return parsed.data;
}
