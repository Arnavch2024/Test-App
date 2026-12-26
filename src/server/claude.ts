import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import { BrainError, parseOutput, type Brain, type BrainResult, type History } from './brain.ts';
import { costOf } from './cost.ts';
import {
  feedbackOutputSchema,
  turnSchemaFor,
  type FeedbackOutput,
  type TurnOutput,
} from './persona.ts';
import { SHOWER, type Scenario } from './scenarios/index.ts';

type ClaudeMessage = Anthropic.Beta.BetaMessageParam;

function toClaude(history: History): ClaudeMessage[] {
  return history.map((message): ClaudeMessage => {
    switch (message.role) {
      case 'student':
        return { role: 'user', content: message.text };
      case 'note':
        return { role: 'system', content: message.text };
      case 'margaret':
        return {
          role: 'assistant',
          content: (message.raw as Anthropic.Beta.BetaContentBlockParam[]) ?? message.text,
        };
    }
  });
}

function toBrainError(error: unknown): BrainError {
  if (error instanceof Anthropic.RateLimitError) return new BrainError('busy', { cause: error });
  if (
    // Thrown by the SDK before any request when it finds no key or sign-in.
    error instanceof Anthropic.CredentialsError ||
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError ||
    error instanceof Anthropic.NotFoundError ||
    error instanceof Anthropic.BadRequestError
  ) {
    return new BrainError('misconfigured', { cause: error });
  }
  return new BrainError('unavailable', { cause: error });
}

export class ClaudeBrain implements Brain {
  readonly mode = 'live';
  private readonly model: string;
  private readonly client: Anthropic;

  constructor(model: string, client: Anthropic = new Anthropic()) {
    this.model = model;
    this.client = client;
  }

  turn(
    history: History,
    signal?: AbortSignal,
    scenario: Scenario = SHOWER,
  ): Promise<BrainResult<TurnOutput>> {
    return this.call({
      schema: turnSchemaFor(Object.keys(scenario.worries)),
      system: scenario.system,
      messages: toClaude(history),
      effort: 'low', // A spoken reply has to arrive quickly.
      maxTokens: 4000, // Includes thinking; replies themselves are under 100 tokens.
      timeout: 25_000,
      signal,
    });
  }

  feedback(transcript: string, scenario: Scenario = SHOWER): Promise<BrainResult<FeedbackOutput>> {
    return this.call({
      schema: feedbackOutputSchema,
      system: scenario.feedbackSystem,
      messages: [{ role: 'user', content: transcript }],
      effort: 'medium',
      maxTokens: 8000,
      timeout: 60_000,
    });
  }

  private async call<S extends z.ZodType>(options: {
    schema: S;
    system: string;
    messages: ClaudeMessage[];
    effort: 'low' | 'medium';
    maxTokens: number;
    timeout: number;
    signal?: AbortSignal | undefined;
  }): Promise<BrainResult<z.infer<S>>> {
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await this.client.beta.messages.create(
        {
          model: this.model,
          max_tokens: options.maxTokens,
          system: options.system,
          messages: options.messages,
          cache_control: { type: 'ephemeral' },
          output_config: {
            effort: options.effort,
            format: betaZodOutputFormat(options.schema),
          },
          // If a safety classifier declines, the API retries on its recommended model.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
        },
        { timeout: options.timeout, maxRetries: 1, signal: options.signal },
      );
    } catch (error) {
      throw toBrainError(error);
    }

    const costUsd = costOf(response.model, {
      input: response.usage.input_tokens,
      output: response.usage.output_tokens,
      cacheRead: response.usage.cache_read_input_tokens ?? 0,
      cacheWrite: response.usage.cache_creation_input_tokens ?? 0,
    });
    if (response.stop_reason === 'refusal') throw new BrainError('declined', { costUsd });
    if (response.stop_reason !== 'end_turn') throw new BrainError('invalid_output', { costUsd });

    const text = response.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const data = parseOutput(options.schema, text, costUsd);
    return { data, text, raw: response.content, model: response.model, costUsd };
  }
}
