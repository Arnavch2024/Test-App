import type { ScenarioId } from '../../shared/scenarios.ts';

export interface Worry {
  /** The worry that has to come first, if any. */
  after: string | null;
  /** How the app note names it to the model. */
  about: string;
  /** Never given to a student who is rushing or forcing her. */
  deep: boolean;
  /** How the feedback tells the student. */
  told: string;
}

/** One situation to practise. Add a file like this, and its copy in shared/scenarios.ts. */
export interface Scenario {
  id: ScenarioId;
  opening: string;
  system: string;
  feedbackSystem: string;
  worries: Readonly<Record<string, Worry>>;
  /** What a memory slip must not interrupt. */
  topic: string;
}
