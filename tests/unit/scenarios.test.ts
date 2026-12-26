import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DailyBudget } from '../../src/server/cost.ts';
import { turnSchemaFor } from '../../src/server/persona.ts';
import { MEAL, SHOWER } from '../../src/server/scenarios/index.ts';
import { SessionService } from '../../src/server/session.ts';
import { SCENARIO_IDS } from '../../src/shared/scenarios.ts';
import { ScriptedBrain, output, testConfig } from './helpers.ts';

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/${name}.txt`, import.meta.url), 'utf8').replace(/\r/g, '');

describe('scenarios', () => {
  it('keeps the shower instructions exactly as they were', () => {
    expect(SHOWER.system).toBe(fixture('shower-system'));
    expect(SHOWER.feedbackSystem).toBe(fixture('shower-feedback'));
  });

  it('gives each situation its own worry names', () => {
    const meal = turnSchemaFor(Object.keys(MEAL.worries));
    expect(meal.safeParse(output({ worry_shared: 'teeth' })).success).toBe(true);
    expect(meal.safeParse(output({ worry_shared: 'cold' })).success).toBe(false);
  });

  it('only depends on worries that exist', () => {
    for (const scenario of [SHOWER, MEAL]) {
      for (const { after } of Object.values(scenario.worries)) {
        if (after) expect(scenario.worries).toHaveProperty(after);
      }
    }
    expect(SCENARIO_IDS).toEqual(['shower', 'meal']);
  });

  it('runs a mealtime visit with its own opening, note and feedback', async () => {
    const brain = new ScriptedBrain(output({ worry_shared: 'chewing', approach: 'respectful' }));
    const service = new SessionService(brain, testConfig(), new DailyBudget(5));
    const { sessionId, opening } = service.start('meal');
    expect(opening.text).toBe(MEAL.opening);
    await service.turn(sessionId, { text: 'What is wrong with lunch?' });
    expect(String(brain.turns[0]!.at(-1)!.text)).toMatch(/may bring up now:.*chewing/);
    const result = await service.end(sessionId);
    expect(result).toMatchObject({ worries: [MEAL.worries['chewing']!.told] });
  });
});
