import OpenAI from 'openai';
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

type ChatMessage = OpenAI.Chat.ChatCompletionMessageParam;

/** Notes go inside the student's message, because not every service allows a later system one. */
function toChat(history: History): ChatMessage[] {
  return history.flatMap((message, index): ChatMessage[] => {
    switch (message.role) {
      case 'student': {
        const next = history[index + 1];
        const note = next?.role === 'note' ? `[${next.text}]\nThe student says:\n` : '';
        return [{ role: 'user', content: note + message.text }];
      }
      case 'note':
        return [];
      case 'margaret':
        return [{ role: 'assistant', content: message.text }];
    }
  });
}

function toBrainError(error: unknown): BrainError {
  if (!(error instanceof OpenAI.APIError)) return new BrainError('unavailable', { cause: error });
  // An account with no credit also answers 429, but waiting will not help.
  if (error.status === 429 && error.code !== 'insufficient_quota') {
    return new BrainError('busy', { cause: error });
  }
  const ours = error.status !== undefined && error.status < 500 && error.status !== 408;
  return new BrainError(ours ? 'misconfigured' : 'unavailable', { cause: error });
}

interface CallOptions<S extends z.ZodType> {
  name: string;
  schema: S;
  system: string;
  messages: ChatMessage[];
  effort: 'low' | 'medium';
  maxTokens: number;
  timeout: number;
  signal?: AbortSignal | undefined;
}

/** OpenAI, and the many services and local model runners that copy its Chat Completions API. */
export class OpenAIBrain implements Brain {
  readonly mode = 'live';
  private readonly model: string;
  private readonly client: OpenAI;
  private readonly sendEffort: boolean;

  /** `sendEffort` is for OpenAI itself: elsewhere, many models reject the setting. */
  constructor(model: string, client: OpenAI, sendEffort: boolean) {
    this.model = model;
    this.client = client;
    this.sendEffort = sendEffort;
  }

  turn(
    history: History,
    signal?: AbortSignal,
    scenario: Scenario = SHOWER,
  ): Promise<BrainResult<TurnOutput>> {
    return this.call({
      name: 'margaret_reply',
      schema: turnSchemaFor(Object.keys(scenario.worries)),
      system: scenario.system,
      messages: toChat(history),
      effort: 'low', // A spoken reply has to arrive quickly.
      maxTokens: 4000, // Includes thinking.
      timeout: 20_000,
      signal,
    });
  }

  feedback(transcript: string, scenario: Scenario = SHOWER): Promise<BrainResult<FeedbackOutput>> {
    return this.call({
      name: 'feedback',
      schema: feedbackOutputSchema,
      system: scenario.feedbackSystem,
      messages: [{ role: 'user', content: transcript }],
      effort: 'medium',
      maxTokens: 8000,
      timeout: 60_000,
    });
  }

  private async call<S extends z.ZodType>(
    options: CallOptions<S>,
  ): Promise<BrainResult<z.infer<S>>> {
    let response: OpenAI.Chat.ChatCompletion;
    try {
      response = await this.client.chat.completions.create(
        {
          model: this.model,
          messages: [{ role: 'system', content: options.system }, ...options.messages],
          max_completion_tokens: options.maxTokens,
          ...(this.sendEffort && { reasoning_effort: options.effort }),
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: options.name,
              strict: true,
              schema: z.toJSONSchema(options.schema),
            },
          },
        },
        { timeout: options.timeout, maxRetries: 1, signal: options.signal },
      );
    } catch (error) {
      throw toBrainError(error);
    }

    const cached = response.usage?.prompt_tokens_details?.cached_tokens ?? 0;
    const costUsd = costOf(this.model, {
      input: Math.max(0, (response.usage?.prompt_tokens ?? 0) - cached),
      output: response.usage?.completion_tokens ?? 0,
      cacheRead: cached,
      cacheWrite: 0,
    });
    const choice = response.choices?.[0];
    const text = choice?.message.content;
    if (choice?.finish_reason === 'length') throw new BrainError('invalid_output', { costUsd });
    if (!text || choice.message.refusal || choice.finish_reason === 'content_filter') {
      throw new BrainError('declined', { costUsd });
    }
    const data = parseOutput(options.schema, text, costUsd);
    return { data, text, model: this.model, costUsd };
  }
}
