import type { Worry } from '../shared/api.ts';

/**
 * Why Margaret doesn't want a shower, as a small dependency graph: she brings up a
 * deeper worry only after the one it rests on. A kind, direct question can still reach it.
 */
export const WORRIES: Record<Worry, { after: Worry | null; about: string; deep: boolean }> = {
  told: { after: null, about: 'being tired of being told what to do', deep: false },
  cold: { after: null, about: 'the cold bathroom', deep: false },
  fall: { after: 'cold', about: 'slipping in the shower last winter', deep: true },
  undressed: { after: 'fall', about: 'being undressed in front of a stranger', deep: true },
};
export const WORRY_IDS = Object.keys(WORRIES) as Worry[];

/** Worries she has voiced to a student who was not pushing her, in the order first heard. */
export function worriesFound(exchanges: readonly { approach: string; worry: Worry | null }[]) {
  const heard = exchanges.flatMap((e) =>
    e.worry && e.approach !== 'rushed' && e.approach !== 'forceful' ? [e.worry] : [],
  );
  return [...new Set(heard)];
}

/** Tells the model where the graph stands. */
export function worryNote(found: readonly Worry[]): string {
  const list = (ids: readonly Worry[]) =>
    ids.map((id) => `${id} (${WORRIES[id].about})`).join(', ');
  const rest = WORRY_IDS.filter((id) => !found.includes(id));
  const ready = rest.filter((id) => {
    const { after } = WORRIES[id];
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
