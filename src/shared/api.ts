import type { z } from 'zod';
import type { moodSchema, ratingSchema, turnRequestSchema } from './schemas.ts';

/** Contracts shared by the browser and the server. */

export const MAX_TEXT_LENGTH = 2000;

export type Mood = z.infer<typeof moodSchema>;
export type TurnRequest = z.infer<typeof turnRequestSchema>;
export type Rating = z.infer<typeof ratingSchema>;

export interface AppInfo {
  mode: 'live' | 'mock';
  /** "other" is any other service that speaks OpenAI's format. */
  provider: 'gemini' | 'claude' | 'openai' | 'other' | 'mock';
  accessCodeRequired: boolean;
  trainer: { name: string; contact: string };
}

export interface MargaretReply {
  kind: 'margaret';
  text: string;
  mood: Mood;
  turnsLeft: number;
}

export type StepOutLevel = 'check_in' | 'distressed' | 'crisis';

export interface StepOut {
  kind: 'step_out';
  level: StepOutLevel;
  text: string;
  canResume: boolean;
}

export type TurnResponse = MargaretReply | StepOut;

export interface StartResponse {
  sessionId: string;
  opening: MargaretReply;
}

export interface FeedbackArea {
  rating: Rating;
  observation: string;
  /** Verbatim student words, checked against the transcript. Null if none. */
  quote: string | null;
  nextStep: string;
}

export interface Line {
  who: 'student' | 'margaret';
  text: string;
}

/** A point in the visit where what the student said changed how Margaret felt. */
export interface Moment {
  /** Which of the student's turns it was, from 0. */
  turn: number;
  shift: 'closer' | 'away';
  said: string;
  reply: string;
  /** How she felt afterwards. */
  mood: Mood;
}

/** Back at an earlier moment: the conversation as it stood just before it. */
export interface RetryResponse {
  lines: Line[];
  mood: Mood;
  turnsLeft: number;
}

/** One of the reasons Margaret does not want a shower. */
export type Worry = 'told' | 'cold' | 'fall' | 'undressed';

export const FEEDBACK_AREAS = ['communication', 'consent', 'dignity'] as const;
export type FeedbackAreaName = (typeof FEEDBACK_AREAS)[number];

export type EndResponse =
  | ({
      kind: 'feedback';
      summary: string;
      trySaying: string;
      moments: Moment[];
      worries: Worry[];
    } & Record<FeedbackAreaName, FeedbackArea>)
  | { kind: 'no_feedback'; message: string };

export interface ApiError {
  error: { code: string; message: string };
}
