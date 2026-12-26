import type { FrameEntry, FrameMenu } from './frame-menu';

/** Where an entry stands, and the word and mark of the standard for it. */
export type OfficePlace = Readonly<{ path: string }> & Partial<Pick<FrameEntry, 'title' | 'icon'>>;
type OfficeGroup = Readonly<{ label?: string; places: readonly OfficePlace[] }>;

const pathOf = (href: string) => href.split(/[?#]/)[0];

/**
 * Puts the entries a person is admitted to at their fixed places. It decides no right: what is not
 * in `admitted` is missing and nothing moves up in its place, and what has no place here is listed
 * last under "more" instead of getting lost.
 */
export function arrangeOfficeMenu(
  admitted: readonly FrameEntry[],
  main: readonly OfficePlace[],
  more: readonly OfficeGroup[]
): Pick<FrameMenu, 'main' | 'more'> {
  const placed = new Set<FrameEntry>();
  const take = (places: readonly OfficePlace[]): FrameEntry[] =>
    places.flatMap(({ path, ...look }) => {
      const entry = admitted.find(item => pathOf(item.href) === path);
      if (!entry) return [];
      placed.add(entry);
      return [{ ...entry, ...look }];
    });

  const dock = take(main);
  const groups = more.map(({ label, places }) => ({ label, entries: take(places) }));
  const rest = { entries: admitted.filter(item => !placed.has(item)) };
  return { main: dock, more: [...groups, rest].filter(group => group.entries.length > 0) };
}

/** The lists of members, agents and staff are tabs of one page, under one right: one entry. */
export function mergePeople(admitted: readonly FrameEntry[]): readonly FrameEntry[] {
  const people = admitted.filter(item => pathOf(item.href) === '/admin/users');
  return admitted.flatMap(item => {
    if (!people.includes(item)) return [item];
    if (item !== people[0]) return [];
    return [{ ...item, selected: people.some(list => list.selected) }];
  });
}
