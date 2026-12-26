import { z } from 'zod';
import { MAX_TEXT_LENGTH } from './api.ts';
import { SCENARIO_IDS } from './scenarios.ts';

/** Kept apart from api.ts so the browser bundle does not include the validator. */

export const moodSchema = z.enum(['guarded', 'upset', 'settled', 'warm']);
export const ratingSchema = z.enum(['strong', 'developing', 'needs_work', 'not_enough_evidence']);

export const startRequestSchema = z.strictObject({
  accessCode: z.string().max(100).optional(),
  scenario: z.enum(SCENARIO_IDS).optional(),
});

export const retryRequestSchema = z.strictObject({
  turn: z.number().int().min(0),
});

export const turnRequestSchema = z.strictObject({
  text: z.string().trim().min(1).max(MAX_TEXT_LENGTH),
  /** Words per minute, measured in the browser. Omitted for typed input. */
  wordsPerMinute: z.number().min(20).max(500).optional(),
  /** True if the student started talking while Margaret was still speaking. */
  interrupted: z.boolean().optional(),
});
