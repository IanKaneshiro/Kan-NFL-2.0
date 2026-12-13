import { NflApiError } from "@/domain/errors";
import { mapEspnGameSummary, mapEspnLiveScoreboard } from "./map-espn-live";
import type { LiveGameDetail, LiveScoreboard } from "./live-types";

/**
 * Server-side cache in front of ESPN. Every viewer shares one upstream request
 * per key per TTL, so ESPN traffic scales with live games, not with users.
 * In-memory is fine: we run as one long-lived Node server on Render.
 */

const ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
const LIVE_TTL_MS = 10_000;
const IDLE_TTL_MS = 5 * 60_000;
const ERROR_BACKOFF_MS = 30_000;
const MAX_ENTRIES = 64;

type Entry<T> = {
  data: T | null;
  fetchedAt: number;
  ttlMs: number;
  failedAt: number | null;
  inflight: Promise<T> | null;
};

const cache = new Map<string, Entry<unknown>>();

export type Cached<T> = { data: T; fetchedAt: number; stale: boolean };

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new NflApiError({ message: `ESPN HTTP ${res.status}` });
  return res.json();
}

function evictIfFull() {
  if (cache.size < MAX_ENTRIES) return;
  let oldestKey: string | null = null;
  let oldest = Infinity;
  for (const [k, e] of cache) {
    if (!e.inflight && e.fetchedAt < oldest) {
      oldest = e.fetchedAt;
      oldestKey = k;
    }
  }
  if (oldestKey) cache.delete(oldestKey);
}

async function cached<T>(
  key: string,
  load: () => Promise<T>,
  ttlFor: (data: T) => number,
): Promise<Cached<T>> {
  const now = Date.now();
  let entry = cache.get(key) as Entry<T> | undefined;

  if (entry?.data != null && now - entry.fetchedAt < entry.ttlMs) {
    return { data: entry.data, fetchedAt: entry.fetchedAt, stale: false };
  }
  // ESPN failed recently: serve what we have rather than hammering it.
  if (entry?.failedAt != null && now - entry.failedAt < ERROR_BACKOFF_MS) {
    if (entry.data != null)
      return { data: entry.data, fetchedAt: entry.fetchedAt, stale: true };
    throw new NflApiError({ message: "Live data temporarily unavailable" });
  }

  if (!entry) {
    evictIfFull();
    entry = {
      data: null,
      fetchedAt: 0,
      ttlMs: 0,
      failedAt: null,
      inflight: null,
    };
    cache.set(key, entry as Entry<unknown>);
  }
  const e = entry;

  if (!e.inflight) {
    e.inflight = load()
      .then((data) => {
        e.data = data;
        e.fetchedAt = Date.now();
        e.ttlMs = ttlFor(data);
        e.failedAt = null;
        return data;
      })
      .catch((err) => {
        e.failedAt = Date.now();
        throw err;
      })
      .finally(() => {
        e.inflight = null;
      });
  }

  try {
    const data = await e.inflight;
    return { data, fetchedAt: e.fetchedAt, stale: false };
  } catch (err) {
    if (e.data != null)
      return { data: e.data, fetchedAt: e.fetchedAt, stale: true };
    throw err instanceof NflApiError
      ? err
      : new NflApiError({ message: String(err) });
  }
}

/** Current NFL week as ESPN sees it (regular season or playoffs). */
export function getLiveScoreboard(): Promise<Cached<LiveScoreboard>> {
  return cached(
    "scoreboard",
    async () =>
      mapEspnLiveScoreboard(await fetchJson(`${ESPN_BASE}/scoreboard`)),
    (board) => {
      const soon = Date.now() + 15 * 60_000;
      const active = board.games.some(
        (g) =>
          g.status === "in_progress" ||
          (g.status === "scheduled" && new Date(g.kickoffAt).getTime() <= soon),
      );
      return active ? LIVE_TTL_MS : IDLE_TTL_MS;
    },
  );
}

export function isEspnEventId(id: string): boolean {
  return /^\d{1,15}$/.test(id);
}

/** Play-by-play for one game. Finished games are cached much longer. */
export function getLiveGameDetail(
  eventId: string,
  final: boolean,
): Promise<Cached<LiveGameDetail>> {
  return cached(
    `summary:${eventId}`,
    async () =>
      mapEspnGameSummary(
        eventId,
        await fetchJson(
          `${ESPN_BASE}/summary?event=${encodeURIComponent(eventId)}`,
        ),
      ),
    () => (final ? IDLE_TTL_MS * 2 : LIVE_TTL_MS),
  );
}

/** Test hook. */
export function clearLiveCache() {
  cache.clear();
}
