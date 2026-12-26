import type { ScenarioId } from '../../shared/scenarios.ts';
import { MEAL } from './meal.ts';
import { SHOWER } from './shower.ts';
import type { Scenario } from './types.ts';

export const SCENARIOS: Record<ScenarioId, Scenario> = { shower: SHOWER, meal: MEAL };
export { MEAL, SHOWER, type Scenario };
