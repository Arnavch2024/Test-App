import { GoogleGenAI, type Interactions } from '@google/genai';
import { z } from 'zod';
import { BrainError, parseOutput, type Brain, type BrainResult, type History } from './brain.ts';
import { costOf } from './cost.ts';
import {
  feedbackOutputSchema,
  turnSchemaFor,
  type FeedbackOutput,
  type TurnOutput,
} from './persona.ts';
import { SHOWER, type Scenario } from './scenarios/index.ts';

type Step = Interactions.Step;

const content = (text: string) => [{ type: 'text' as const, text }];

/**
 * Notes travel in the student's turn, as a labelled part before their words: only some
 * Gemini models accept separate system messages, and backups must read the same history.
 */
function toGemini(history: History): Step[] {
  return history.flatMap((message, index): Step[] => {
    switch (message.role) {
      case 'student': {
        const next = history[index + 1];
        const words = content(message.text);
        return [
          {
            type: 'user_input',
            content:
              next?.role === 'note'
                ? [...content(`[${next.text}]\nThe student says:`), ...words]
                : words,
          },
        ];
      }
      case 'note':
        return [];
      case 'margaret':
        return (
          (message.raw as Step[] | undefined) ?? [
            { type: 'model_output', content: content(message.text) },
          ]
        );
    }
  });
}

function toBrainError(error: unknown): BrainError {
  const status = (error as { status?: unknown }).status;
  if (status === 429) return new BrainError('busy', { cause: error });
  // Google answers 400, not 401, to an invalid key, and 402 when a key's project needs payment.
  if (status === 400 || status === 401 || status === 402 || status === 403 || status === 404) {
    return new BrainError('misconfigured', { cause: error });
  }
  return new BrainError('unavailable', { cause: error });
}

interface CallOptions<S extends z.ZodType> {
  schema: S;
  system: string;
  input: Step[];
  thinking: 'low' | 'medium';
  maxTokens: number;
  /** For each model tried. */
  timeout: number;
  signal?: AbortSignal | undefined;
}

export class GeminiBrain implements Brain {
  readonly mode = 'live';
  private readonly models: readonly string[];
  private readonly clients: readonly GoogleGenAI[];
  /** The key that answered last, so a used-up one is not asked first every time. */
  private current = 0;

  /**
   * Tries each model in turn: free models are often overloaded, seldom all at once.
   * With more than one key, a key at its limit (or rejected) passes the call to the next.
   */
  constructor(models: readonly string[], clients: GoogleGenAI | readonly GoogleGenAI[]) {
    this.models = models;
    this.clients = [clients].flat();
  }

  turn(
    history: History,
    signal?: AbortSignal,
    scenario: Scenario = SHOWER,
  ): Promise<BrainResult<TurnOutput>> {
    return this.call({
      schema: turnSchemaFor(Object.keys(scenario.worries)),
      system: scenario.system,
      input: toGemini(history),
      thinking: 'low', // A spoken reply has to arrive quickly.
      maxTokens: 4000, // Includes thinking.
      timeout: 9_000,
      signal,
    });
  }

  feedback(transcript: string, scenario: Scenario = SHOWER): Promise<BrainResult<FeedbackOutput>> {
    return this.call({
      schema: feedbackOutputSchema,
      system: scenario.feedbackSystem,
      input: [{ type: 'user_input', content: content(transcript) }],
      thinking: 'medium',
      maxTokens: 8000,
      timeout: 30_000,
    });
  }

  private async call<S extends z.ZodType>(
    options: CallOptions<S>,
  ): Promise<BrainResult<z.infer<S>>> {
    let failure = new BrainError('misconfigured');
    for (const model of this.models) {
      const first = this.current;
      for (let tried = 0; tried < this.clients.length; tried++) {
        const key = (first + tried) % this.clients.length;
        try {
          const result = await this.callModel(this.clients[key]!, model, options);
          this.current = key;
          return result;
        } catch (error) {
          if (!(error instanceof BrainError)) throw error;
          failure = error;
          if (options.signal?.aborted) throw failure;
          // An overloaded model is overloaded for every key, so move to the next model.
          if (error.reason !== 'busy' && error.reason !== 'misconfigured') break;
        }
      }
      if (failure.reason !== 'busy' && failure.reason !== 'unavailable') break;
    }
    throw failure;
  }

  private async callModel<S extends z.ZodType>(
    client: GoogleGenAI,
    model: string,
    options: CallOptions<S>,
  ): Promise<BrainResult<z.infer<S>>> {
    let response: Interactions.Interaction;
    try {
      response = await client.interactions.create(
        {
          model,
          // Google keeps conversations by default. The app sends the history itself instead.
          store: false,
          system_instruction: options.system,
          input: options.input,
          generation_config: {
            thinking_level: options.thinking,
            max_output_tokens: options.maxTokens,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: z.toJSONSchema(options.schema),
          },
        },
        { timeout: options.timeout, maxRetries: 0, signal: options.signal },
      );
    } catch (error) {
      throw toBrainError(error);
    }

    const usage = response.usage;
    const cached = usage?.total_cached_tokens ?? 0;
    const costUsd = costOf(model, {
      input: Math.max(0, (usage?.total_input_tokens ?? 0) - cached),
      output: (usage?.total_output_tokens ?? 0) + (usage?.total_thought_tokens ?? 0),
      cacheRead: cached,
      cacheWrite: 0,
    });
    if (response.status !== 'completed') throw new BrainError('invalid_output', { costUsd });

    const steps = response.steps ?? [];
    const text = steps
      .flatMap((step) => (step.type === 'model_output' ? (step.content ?? []) : []))
      .map((part) => (part.type === 'text' ? part.text : ''))
      .join('');
    // Google reports a blocked reply as a finished one with nothing in it.
    if (!text) throw new BrainError('declined', { costUsd });
    const data = parseOutput(options.schema, text, costUsd);
    return { data, text, raw: steps, model, costUsd };
  }
}
