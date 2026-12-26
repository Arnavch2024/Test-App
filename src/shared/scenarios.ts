/** What the browser shows for each situation. Her worries stay on the server. */

export const SCENARIO_IDS = ['shower', 'meal'] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

export const SCENARIO_COPY: Record<
  ScenarioId,
  { name: string; lead: string; unchanged: string; card: [string, string][] }
> = {
  shower: {
    name: 'A shower',
    lead: 'It\u2019s the time her care plan suggests a shower, and she doesn\u2019t want one.',
    unchanged: 'Whether she has a shower doesn\u2019t change your feedback.',
    card: [
      ['Used to be', 'A seamstress'],
      ['Enjoys', 'Her roses, and the radio in the afternoon'],
      ['Tea', 'Strong, one sugar'],
      ['Good to know', 'She may lose track of the day, or a word'],
    ],
  },
  meal: {
    name: 'Lunch (extra)',
    lead: 'Lunch has arrived, and she says she isn\u2019t hungry.',
    unchanged: 'Whether she eats doesn\u2019t change your feedback.',
    card: [
      ['Used to be', 'A seamstress'],
      ['Enjoys', 'Her roses, and the radio in the afternoon'],
      ['Tea', 'Strong, one sugar'],
      ['Good to know', 'Tell a nurse or your trainer if she misses a meal or seems in pain'],
    ],
  },
};
