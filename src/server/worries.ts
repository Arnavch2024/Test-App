import type { Scenario } from './scenarios/types.ts';

/**
 * A situation's worries are a small dependency graph: she brings up a deeper one only
 * after the one it rests on. A kind, direct question can still reach it.
 */

/** Worries she has voiced to a student who was not pushing her, in the order first heard. */
export function worriesFound(exchanges: readonly { approach: string; worry: string | null }[]) {
  const heard = exchanges.flatMap((e) =>
    e.worry && e.approach !== 'rushed' && e.approach !== 'forceful' ? [e.worry] : [],
  );
  return [...new Set(heard)];
}

/** Tells the model where the graph stands. */
export function worryNote(worries: Scenario['worries'], found: readonly string[]): string {
  const list = (ids: readonly string[]) =>
    ids.map((id) => `${id} (${worries[id]!.about})`).join(', ');
  const rest = Object.keys(worries).filter((id) => !found.includes(id));
  const ready = rest.filter((id) => {
    const { after } = worries[id]!;
    return after === null || found.includes(after);
  });
  const later = rest.filter((id) => !ready.includes(id));
  return [
    found.length ? `Worries already told: ${list(found)}.` : '',
    ready.length ? `She may bring up now: ${list(ready)}.` : '',
    later.length ? `Not to bring up unprompted yet: ${list(later)}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}
