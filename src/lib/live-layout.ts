/** The user's arrangement of the Live page, kept in localStorage. */
export type LiveLayout = {
  /** Game ids in the user's chosen order. Games not listed go after, in default order. */
  order: string[];
  hidden: string[];
  expanded: string[];
};

export const EMPTY_LAYOUT: LiveLayout = { order: [], hidden: [], expanded: [] };
export const LAYOUT_STORAGE_KEY = "kan-nfl:live-layout:v1";

type SortableGame = { id: string; status: string; kickoffAt: string };

const STATUS_RANK: Record<string, number> = {
  in_progress: 0,
  scheduled: 1,
  final: 2,
};

/** Live games first, then upcoming by kickoff, then finished. */
export function defaultCompare(a: SortableGame, b: SortableGame): number {
  const r = (STATUS_RANK[a.status] ?? 3) - (STATUS_RANK[b.status] ?? 3);
  if (r !== 0) return r;
  return a.kickoffAt.localeCompare(b.kickoffAt);
}

export function arrangeGames<G extends SortableGame>(
  games: G[],
  layout: LiveLayout,
) {
  const pos = new Map(layout.order.map((id, i) => [id, i]));
  const sorted = [...games].sort((a, b) => {
    const pa = pos.get(a.id);
    const pb = pos.get(b.id);
    if (pa != null && pb != null) return pa - pb;
    if (pa != null) return -1;
    if (pb != null) return 1;
    return defaultCompare(a, b);
  });
  const hidden = new Set(layout.hidden);
  return {
    visible: sorted.filter((g) => !hidden.has(g.id)),
    hidden: sorted.filter((g) => hidden.has(g.id)),
  };
}

/** Move `id` so it sits at `toIndex` among the currently visible ids. */
export function moveGame(
  layout: LiveLayout,
  visibleIds: string[],
  id: string,
  toIndex: number,
): LiveLayout {
  const from = visibleIds.indexOf(id);
  if (from < 0) return layout;
  const clamped = Math.max(0, Math.min(visibleIds.length - 1, toIndex));
  if (clamped === from) return layout;
  const next = [...visibleIds];
  next.splice(from, 1);
  next.splice(clamped, 0, id);
  // Hidden games keep their saved ids (after the visible ones) until pruned.
  const rest = layout.order.filter((x) => !next.includes(x));
  return { ...layout, order: [...next, ...rest] };
}

export function toggleIn(list: string[], id: string, on: boolean): string[] {
  const without = list.filter((x) => x !== id);
  return on ? [...without, id] : without;
}

/** Drop ids for games no longer on the scoreboard (e.g. last week's). */
export function pruneLayout(layout: LiveLayout, gameIds: string[]): LiveLayout {
  const keep = new Set(gameIds);
  return {
    order: layout.order.filter((id) => keep.has(id)),
    hidden: layout.hidden.filter((id) => keep.has(id)),
    expanded: layout.expanded.filter((id) => keep.has(id)),
  };
}

export function parseLayout(raw: string | null): LiveLayout {
  if (!raw) return EMPTY_LAYOUT;
  try {
    const v = JSON.parse(raw) as Partial<Record<keyof LiveLayout, unknown>>;
    const ids = (x: unknown) =>
      Array.isArray(x)
        ? x.filter((s): s is string => typeof s === "string").slice(0, 64)
        : [];
    return {
      order: ids(v.order),
      hidden: ids(v.hidden),
      expanded: ids(v.expanded),
    };
  } catch {
    return EMPTY_LAYOUT;
  }
}

/**
 * Largest card zoom at which `count` cards fit in width × height. Tries every
 * column count; cards are `baseW` wide and `baseH` tall at zoom 1.
 */
export function fitScale(opts: {
  count: number;
  width: number;
  height: number;
  gap: number;
  baseW: number;
  baseH: number;
  min: number;
  max: number;
}): number {
  const { count, width, height, gap, baseW, baseH, min, max } = opts;
  if (count <= 0 || width <= 0 || height <= 0 || baseW <= 0 || baseH <= 0)
    return 1;
  let best = 0;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const byWidth = (width - gap * (cols - 1)) / cols / baseW;
    const byHeight = (height - gap * (rows - 1)) / rows / baseH;
    best = Math.max(best, Math.min(byWidth, byHeight));
  }
  return Math.min(max, Math.max(min, Math.floor(best * 100) / 100));
}
