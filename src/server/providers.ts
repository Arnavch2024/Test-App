import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import type { Brain } from './brain.ts';
import { ClaudeBrain } from './claude.ts';
import type { Config } from './config.ts';
import { GeminiBrain } from './gemini.ts';
import { MockBrain } from './mock.ts';
import { OpenAIBrain } from './openai.ts';

export const DEFAULT_MODEL = {
  gemini: 'gemini-3.5-flash-lite',
  claude: 'claude-opus-5-6',
  openai: 'gpt-6-luna',
  mock: 'script',
};

export const modelOf = (config: Config) => config.MODEL ?? DEFAULT_MODEL[config.AI_PROVIDER];

export function createBrain(config: Config): Brain {
  switch (config.AI_PROVIDER) {
    case 'mock':
      return new MockBrain();
    case 'claude':
      return new ClaudeBrain(modelOf(config));
    case 'openai': {
      const { OPENAI_BASE_URL: baseURL, OPENAI_API_KEY: apiKey } = config;
      if (baseURL && !config.MODEL) {
        throw new Error('Set MODEL to a model name from the service at OPENAI_BASE_URL.');
      }
      if (!baseURL && !apiKey) {
        throw new Error('OPENAI_API_KEY is not set. Add it to .env, or set AI_PROVIDER=mock.');
      }
      const client = new OpenAI({
        apiKey: apiKey ?? 'not-needed',
        baseURL: baseURL ?? 'https://api.openai.com/v1',
      });
      return new OpenAIBrain(modelOf(config), client, !baseURL);
    }
    case 'gemini':
      if (!config.GEMINI_API_KEY) {
        throw new Error('GEMINI_API_KEY is not set. Add it to .env, or set AI_PROVIDER=mock.');
      }
      return new GeminiBrain(
        [modelOf(config), ...config.BACKUP_MODELS],
        [config.GEMINI_API_KEY, config.GEMINI_API_KEY_2, config.GEMINI_API_KEY_3]
          .filter((apiKey): apiKey is string => Boolean(apiKey))
          .map((apiKey) => new GoogleGenAI({ apiKey })),
      );
  }
}
