"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AvatarMark } from "@/components/avatar-mark";
import { LiveField, teamColor } from "@/components/live-field";
import { TeamLogo } from "@/components/team-logo";
import {
  EMPTY_LAYOUT,
  LAYOUT_STORAGE_KEY,
  arrangeGames,
  fitScale,
  moveGame,
  parseLayout,
  pruneLayout,
  toggleIn,
  type LiveLayout,
} from "@/lib/live-layout";
import type {
  BoxScoreCategory,
  LiveDrive,
  LiveGame,
  LiveGameDetail,
  LivePlay,
  LiveScoreboard,
  LiveTeam,
} from "@/nfl/live-types";

type Fetched<T> = T & { fetchedAt: number; stale: boolean };

const LIVE_POLL_MS = 15_000;
const PREGAME_POLL_MS = 30_000;
const MAX_IDLE_POLL_MS = 30 * 60_000;

/** When to fetch the scoreboard next, or null to stop polling. */
function nextPollDelay(games: LiveGame[]): number | null {
  if (games.some((g) => g.status === "in_progress")) return LIVE_POLL_MS;
  const now = Date.now();
  const upcoming = games
    .filter((g) => g.status === "scheduled")
    .map((g) => new Date(g.kickoffAt).getTime())
    .sort((a, b) => a - b)[0];
  if (upcoming == null) return null;
  const untilSoon = upcoming - now - 10 * 60_000;
  if (untilSoon <= 0) return PREGAME_POLL_MS;
  return Math.min(untilSoon, MAX_IDLE_POLL_MS);
}

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === "visible");
    on();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

function useLiveLayout() {
  const [layout, setLayout] = useState<LiveLayout>(EMPTY_LAYOUT);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setLayout(parseLayout(window.localStorage.getItem(LAYOUT_STORAGE_KEY)));
    setLoaded(true);
  }, []);
  const update = useCallback((fn: (l: LiveLayout) => LiveLayout) => {
    setLayout((prev) => {
      const next = fn(prev);
      if (next !== prev) {
        try {
          window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Storage full or disabled: the layout just won't persist.
        }
      }
      return next;
    });
  }, []);
  return { layout, loaded, update };
}

type ViewMode = "list" | "grid";
const VIEW_STORAGE_KEY = "kan-nfl:live-view:v1";

function useViewMode() {
  const [view, setView] = useState<ViewMode>("list");
  useEffect(() => {
    if (window.localStorage.getItem(VIEW_STORAGE_KEY) === "grid")
      setView("grid");
  }, []);
  const change = useCallback((v: ViewMode) => {
    setView(v);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, v);
    } catch {
      // ignore
    }
  }, []);
  return [view, change] as const;
}

const SCALE_STORAGE_KEY = "kan-nfl:live-grid-scale:v1";
const SCALE_MIN = 0.6;
const SCALE_MAX = 2;
/** Card width at 100%; cards are laid out at this width, then zoomed. */
const BASE_CARD_PX = 340;

type ScalePref = number | "fit";

/** Grid card size: a zoom of 0.6×–2×, or "fit" to fill the screen. Remembered per browser. */
function useGridScale() {
  const [pref, setPref] = useState<ScalePref>(1);
  useEffect(() => {
    const raw = window.localStorage.getItem(SCALE_STORAGE_KEY);
    if (raw === "fit") return setPref("fit");
    const v = Number(raw);
    if (raw && Number.isFinite(v) && v >= SCALE_MIN && v <= SCALE_MAX)
      setPref(v);
  }, []);
  const change = useCallback((v: ScalePref) => {
    setPref(v);
    try {
      window.localStorage.setItem(SCALE_STORAGE_KEY, String(v));
    } catch {
      // ignore
    }
  }, []);
  return [pref, change] as const;
}

const GRID_GAP_PX = 12;

/** Space under the grid: the bottom tab bar on small screens, else a margin. */
function bottomReserve(): number {
  return window.innerWidth < 768 ? 80 : 16;
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function agoText(fetchedAt: number, now: number): string {
  const s = Math.max(0, Math.round((now - fetchedAt) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  return `${m}m ago`;
}

function formatKickoff(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function periodLabel(period: number | null): string {
  if (period == null) return "";
  if (period <= 4) return ["1st", "2nd", "3rd", "4th"][period - 1];
  return period === 5 ? "OT" : `${period - 4}OT`;
}

export function LiveBoard() {
  const [board, setBoard] = useState<Fetched<LiveScoreboard> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const { layout, loaded, update } = useLiveLayout();
  const [view, setView] = useViewMode();
  const [openId, setOpenId] = useState<string | null>(null);
  const grid = view === "grid";
  const [scalePref, setScalePref] = useGridScale();
  const fit = scalePref === "fit";
  const [fittedScale, setFittedScale] = useState(1);
  const scale = fit ? fittedScale : (scalePref as number);
  const listRef = useRef<HTMLUListElement>(null);
  const [viewportTick, setViewportTick] = useState(0);
  const visible = usePageVisible();
  const now = useNow(5_000);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/live", { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? "Couldn't load live games");
        return null;
      }
      setBoard(body);
      setError(null);
      return body as Fetched<LiveScoreboard>;
    } catch {
      setError("Network error");
      return null;
    }
  }, []);

  // Poll while games are live (or about to start) and the tab is visible.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const tick = async () => {
      const b = await load();
      if (cancelled) return;
      const delay = b ? nextPollDelay(b.games) : LIVE_POLL_MS * 2;
      if (delay != null) timer.current = setTimeout(tick, delay);
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [visible, load]);

  // Forget ids from past weeks once we know this week's games.
  useEffect(() => {
    if (!board || !loaded) return;
    const ids = board.games.map((g) => g.id);
    update((l) => {
      const p = pruneLayout(l, ids);
      const same =
        p.order.length === l.order.length &&
        p.hidden.length === l.hidden.length &&
        p.expanded.length === l.expanded.length;
      return same ? l : p;
    });
  }, [board, loaded, update]);

  const arranged = useMemo(
    () => arrangeGames(board?.games ?? [], layout),
    [board, layout],
  );
  // The grid is a live wall: only games in progress.
  const shown = useMemo(() => {
    if (!grid) return arranged;
    const live = (g: LiveGame) => g.status === "in_progress";
    return {
      visible: arranged.visible.filter(live),
      hidden: arranged.hidden.filter(live),
    };
  }, [arranged, grid]);
  const notLiveCount = grid
    ? (board?.games.filter((g) => g.status !== "in_progress").length ?? 0)
    : 0;
  const nextKickoff = board?.games
    .filter((g) => g.status === "scheduled")
    .map((g) => g.kickoffAt)
    .sort()[0];
  const visibleIds = shown.visible.map((g) => g.id);

  const move = (id: string, to: number) =>
    update((l) => moveGame(l, visibleIds, id, to));
  const setHidden = (id: string, hide: boolean) =>
    update((l) => ({ ...l, hidden: toggleIn(l.hidden, id, hide) }));
  const setExpanded = (id: string, open: boolean) =>
    update((l) => ({ ...l, expanded: toggleIn(l.expanded, id, open) }));

  // Fit mode: recompute on resize / full screen…
  useEffect(() => {
    if (!fit || !grid) return;
    const bump = () => setViewportTick((t) => t + 1);
    window.addEventListener("resize", bump);
    document.addEventListener("fullscreenchange", bump);
    return () => {
      window.removeEventListener("resize", bump);
      document.removeEventListener("fullscreenchange", bump);
    };
  }, [fit, grid]);

  const fitCount = shown.visible.length;
  // …and when the games change. Measure the cards at the current zoom to get
  // their height at zoom 1, then pick the zoom that fits them all.
  useEffect(() => {
    if (!fit || !grid) return;
    const raf = requestAnimationFrame(() => {
      const ul = listRef.current;
      if (!ul || ul.children.length === 0) return;
      const cards = Array.from(ul.children) as HTMLElement[];
      const tallest = Math.max(
        ...cards.map((c) => c.getBoundingClientRect().height),
      );
      const top = ul.getBoundingClientRect().top + window.scrollY;
      setFittedScale((current) =>
        fitScale({
          count: cards.length,
          width: ul.clientWidth,
          height: window.innerHeight - top - bottomReserve(),
          gap: GRID_GAP_PX,
          baseW: BASE_CARD_PX,
          baseH: tallest / current,
          min: SCALE_MIN,
          max: SCALE_MAX,
        }),
      );
    });
    return () => cancelAnimationFrame(raf);
  }, [fit, grid, fitCount, viewportTick, board?.fetchedAt]);

  // Text wraps differently at the new size; nudge down until nothing scrolls.
  useEffect(() => {
    if (!fit || !grid) return;
    const raf = requestAnimationFrame(() => {
      const ul = listRef.current;
      if (!ul) return;
      const bottom = ul.getBoundingClientRect().bottom + window.scrollY;
      if (bottom > window.innerHeight - bottomReserve() + 1) {
        setFittedScale((s) =>
          s > SCALE_MIN ? Math.max(SCALE_MIN, Math.round(s * 96) / 100) : s,
        );
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [fit, grid, fittedScale]);

  const liveCount =
    board?.games.filter((g) => g.status === "in_progress").length ?? 0;
  const openGame = board?.games.find((g) => g.id === openId) ?? null;

  useEffect(() => {
    if (!openId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId]);

  return (
    <div
      className={`mx-auto flex w-full flex-col ${grid ? "" : "max-w-2xl"}`}
      data-wide-page={grid ? "" : undefined}
    >
      <header
        className={`flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between ${grid ? "mb-3" : "mb-5"}`}
      >
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.2em] text-emerald-400 uppercase">
            {liveCount > 0 && (
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
              </span>
            )}
            {board?.week
              ? `${board.seasonType === 3 ? "Playoffs · " : ""}Week ${board.week}`
              : "This week"}
          </p>
          <h1
            className={`mt-1 font-bold tracking-tight text-white ${grid ? "text-2xl" : "text-2xl sm:text-4xl"}`}
          >
            Live
          </h1>
          <p className="mt-1 text-sm text-gray-400">
            {liveCount > 0
              ? `${liveCount} game${liveCount === 1 ? "" : "s"} in progress`
              : "No games in progress right now."}
            {board && (
              <span
                className={board.stale ? "text-amber-300" : "text-gray-500"}
              >
                {" "}
                · updated {agoText(board.fetchedAt, now)}
                {board.stale ? " (ESPN is slow, retrying)" : ""}
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {grid && (
            <label className="flex items-center gap-2 rounded-lg border border-gray-600 bg-gray-800 px-3 py-1.5 text-sm text-gray-300">
              <span className="text-xs">Size</span>
              <input
                type="range"
                min={SCALE_MIN}
                max={SCALE_MAX}
                step={0.05}
                value={scale}
                onChange={(e) => setScalePref(Number(e.target.value))}
                className="w-28 accent-emerald-500"
                aria-label="Card size"
              />
              <span className="w-9 text-right text-xs tabular-nums">
                {Math.round(scale * 100)}%
              </span>
            </label>
          )}
          {grid && (
            <button
              type="button"
              aria-pressed={fit}
              onClick={() => setScalePref(fit ? fittedScale : "fit")}
              title="Size cards so every live game fits on screen"
              className={`rounded-lg px-3 py-2 text-sm font-medium ${
                fit
                  ? "bg-emerald-700 text-white"
                  : "border border-gray-600 bg-gray-800 text-gray-200 hover:bg-gray-700"
              }`}
            >
              Fit screen
            </button>
          )}
          <div
            className="flex rounded-lg border border-gray-600 bg-gray-800 p-0.5"
            role="group"
            aria-label="View"
          >
            {(["list", "grid"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium capitalize ${
                  view === v
                    ? "bg-emerald-700 text-white"
                    : "text-gray-300 hover:text-white"
                }`}
              >
                {v}
              </button>
            ))}
          </div>
          {grid && (
            <button
              type="button"
              onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen();
                else void document.documentElement.requestFullscreen?.();
              }}
              className="hidden rounded-lg border border-gray-600 bg-gray-800 px-3 py-2 text-sm font-medium text-gray-200 hover:bg-gray-700 lg:block"
              title="Full screen"
            >
              ⛶
            </button>
          )}
          <button
            type="button"
            onClick={() => setEditing((e) => !e)}
            className={`rounded-lg px-3 py-2 text-sm font-medium ${
              editing
                ? "bg-emerald-700 text-white"
                : "border border-gray-600 bg-gray-800 text-gray-200 hover:bg-gray-700"
            }`}
          >
            {editing ? "Done" : "Customize"}
          </button>
        </div>
      </header>

      {error && <p className="mb-4 text-sm text-red-400">{error}</p>}

      {editing && (
        <p className="mb-3 text-xs text-gray-400">
          Drag cards (or use the arrows) to reorder. Hide the ones you
          don&apos;t care about.
        </p>
      )}

      {grid && notLiveCount > 0 && (
        <p className="mb-3 text-xs text-gray-500">
          Grid shows games in progress only. Upcoming and finished games are in
          List.
        </p>
      )}

      {shown.hidden.length > 0 && (
        <div className="mb-4 rounded-2xl border border-gray-700/80 bg-gray-800/50 p-3">
          <p className="mb-2 text-xs font-semibold tracking-wider text-gray-400 uppercase">
            Hidden · tap to add back
          </p>
          <ul className="flex flex-wrap gap-2">
            {shown.hidden.map((g) => (
              <li key={g.id}>
                <button
                  type="button"
                  onClick={() => setHidden(g.id, false)}
                  className="flex items-center gap-1.5 rounded-full bg-gray-900/80 py-1 pr-3 pl-1 text-sm text-gray-200 ring-1 ring-gray-700 hover:bg-gray-700"
                >
                  <TeamLogo abbr={g.away.abbr} size="sm" />
                  <TeamLogo abbr={g.home.abbr} size="sm" />
                  <span className="ml-1">
                    {g.away.abbr} @ {g.home.abbr}
                  </span>
                  <span className="text-emerald-400">+</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!board && !error ? (
        <p className="text-gray-400">Loading…</p>
      ) : board && board.games.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-700 bg-gray-800/40 py-16 text-center">
          <p className="text-lg text-gray-300">No games on the board.</p>
        </div>
      ) : grid && shown.visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-700 bg-gray-800/40 py-16 text-center">
          <p className="text-lg text-gray-300">
            {shown.hidden.length > 0
              ? "Every live game is hidden."
              : "No games in progress."}
          </p>
          {nextKickoff && (
            <p className="mt-1 text-sm text-gray-500">
              Next kickoff {formatKickoff(nextKickoff)}
            </p>
          )}
        </div>
      ) : (
        <ul
          ref={listRef}
          className={grid ? "grid gap-3" : "space-y-4"}
          style={
            grid
              ? {
                  gridTemplateColumns: `repeat(auto-fill, minmax(min(${Math.round(BASE_CARD_PX * scale)}px, 100%), 1fr))`,
                }
              : undefined
          }
        >
          {shown.visible.map((g, i) => (
            <li
              key={g.id}
              draggable={editing}
              onDragStart={(e) => {
                setDragId(g.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                if (!dragId || dragId === g.id) return;
                e.preventDefault();
                move(dragId, i);
              }}
              onDragEnd={() => setDragId(null)}
              className={dragId === g.id ? "opacity-50" : undefined}
              // Zoom scales text, logos and the field together with the slider.
              style={grid ? { zoom: scale } : undefined}
            >
              {grid ? (
                <CompactGameCard
                  game={g}
                  editing={editing}
                  onOpen={() => setOpenId(g.id)}
                  onHide={() => setHidden(g.id, true)}
                  onMoveUp={i > 0 ? () => move(g.id, i - 1) : undefined}
                  onMoveDown={
                    i < shown.visible.length - 1
                      ? () => move(g.id, i + 1)
                      : undefined
                  }
                />
              ) : (
                <GameCard
                  game={g}
                  editing={editing}
                  expanded={layout.expanded.includes(g.id)}
                  pollDetail={visible}
                  onToggleExpanded={(open) => setExpanded(g.id, open)}
                  onHide={() => setHidden(g.id, true)}
                  onMoveUp={i > 0 ? () => move(g.id, i - 1) : undefined}
                  onMoveDown={
                    i < shown.visible.length - 1
                      ? () => move(g.id, i + 1)
                      : undefined
                  }
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {openGame && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-3 backdrop-blur-sm sm:p-8"
          onClick={() => setOpenId(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`${openGame.away.abbr} at ${openGame.home.abbr}`}
        >
          <div
            className="w-full max-w-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <GameCard
              game={openGame}
              editing={false}
              expanded
              pollDetail={visible}
              onClose={() => setOpenId(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function CompactGameCard({
  game,
  editing,
  onOpen,
  onHide,
  onMoveUp,
  onMoveDown,
}: {
  game: LiveGame;
  editing: boolean;
  onOpen: () => void;
  onHide: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const { home, away, situation: s, status } = game;
  const live = status === "in_progress";
  const showScore = status !== "scheduled";
  const possession = s?.possessionTeamId ?? null;
  const highlight = live ? playHighlight(game.lastPlay) : null;

  const team = (t: LiveTeam, other: LiveTeam, align: "left" | "right") => (
    <div
      className={`flex min-w-0 items-center gap-2 ${align === "right" ? "flex-row-reverse" : ""}`}
    >
      <TeamLogo abbr={t.abbr} size="sm" />
      <span className="flex items-center gap-1 text-sm font-bold text-white">
        {align === "right" && possession === t.id && <BallIcon />}
        {t.abbr}
        {align === "left" && possession === t.id && <BallIcon />}
      </span>
      {showScore && (
        <span
          className={`text-2xl font-black tabular-nums ${
            (t.score ?? 0) > (other.score ?? 0) ? "text-white" : "text-gray-400"
          }`}
        >
          {t.score ?? 0}
        </span>
      )}
    </div>
  );

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={editing ? undefined : onOpen}
      onKeyDown={(e) => {
        if (!editing && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onOpen();
        }
      }}
      aria-label={`${away.abbr} at ${home.abbr}, open play-by-play`}
      className={`flex h-full flex-col overflow-hidden rounded-xl border bg-gray-800/90 shadow-lg shadow-black/20 transition-shadow ${
        editing
          ? "cursor-grab border-emerald-700/60"
          : "cursor-pointer border-gray-700/80 hover:border-gray-500"
      } ${highlight?.glow ?? (s?.isRedZone ? "ring-1 ring-red-500/50" : "")}`}
    >
      <AccentBar game={game} />
      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              live
                ? "bg-red-500/15 text-red-300 ring-1 ring-red-500/30"
                : status === "final"
                  ? "bg-gray-700/80 text-gray-300 ring-1 ring-gray-600"
                  : "bg-sky-500/15 text-sky-200 ring-1 ring-sky-500/30"
            }`}
          >
            {live && <span className="h-1.5 w-1.5 rounded-full bg-red-400" />}
            {status === "scheduled"
              ? formatKickoff(game.kickoffAt)
              : game.statusText}
          </span>
          {highlight && <HighlightBadge h={highlight} />}
          <div
            className="-my-1 flex items-center"
            onClick={(e) => e.stopPropagation()}
          >
            {editing && (
              <>
                <IconButton label="Move earlier" onClick={onMoveUp}>
                  ←
                </IconButton>
                <IconButton label="Move later" onClick={onMoveDown}>
                  →
                </IconButton>
              </>
            )}
            <IconButton
              label={`Hide ${away.abbr} at ${home.abbr}`}
              onClick={onHide}
            >
              ✕
            </IconButton>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          {team(away, home, "left")}
          {team(home, away, "right")}
        </div>

        {live && s && (
          <>
            <LiveField
              compact
              home={home}
              away={away}
              yardLine={s.yardLine}
              distance={s.distance}
              possessionTeamId={s.possessionTeamId}
              isRedZone={s.isRedZone}
              driveStartYardLine={s.driveStartYardLine}
              lastPlay={s.lastPlayInDrive ? game.lastPlay : null}
            />
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-white">
                {s.downDistanceText ?? "—"}
                {s.ballOnText && (
                  <span className="font-normal text-gray-400">
                    {" "}
                    · {s.ballOnText}
                  </span>
                )}
              </span>
              {s.isRedZone && (
                <span className="text-[10px] font-bold tracking-widest text-red-300 uppercase">
                  Red zone
                </span>
              )}
            </div>
            {game.lastPlay && (
              <p
                className="line-clamp-2 text-xs leading-snug text-gray-300"
                title={game.lastPlay.text}
              >
                {game.lastPlay.text}
              </p>
            )}
          </>
        )}
        {status === "scheduled" && (home.record || away.record) && (
          <p className="text-[11px] text-gray-500">
            {away.abbr} {away.record ?? ""} · {home.abbr} {home.record ?? ""}
          </p>
        )}
        <CompactGamePicks game={game} />
      </div>
      {live && <WinProbability game={game} thin />}
    </article>
  );
}

function CompactGamePicks({ game }: { game: LiveGame }) {
  const picks = game.picks;
  if (!picks || !picks.revealed) return null;
  if (picks.away.length === 0 && picks.home.length === 0) return null;

  const awayNames = picks.away.map((p) => p.displayName).join(", ");
  const homeNames = picks.home.map((p) => p.displayName).join(", ");

  return (
    <div className="mt-auto grid grid-cols-2 gap-2 border-t border-gray-700/60 pt-2 text-[11px] leading-snug">
      <div className="min-w-0" title={awayNames || undefined}>
        <span className="font-semibold text-gray-400">
          {game.away.abbr} ({picks.awayCount}):{" "}
        </span>
        <span className="line-clamp-2 text-gray-200">
          {awayNames || "—"}
        </span>
      </div>
      <div
        className="min-w-0 border-l border-gray-700/60 pl-2"
        title={homeNames || undefined}
      >
        <span className="font-semibold text-gray-400">
          {game.home.abbr} ({picks.homeCount}):{" "}
        </span>
        <span className="line-clamp-2 text-gray-200">
          {homeNames || "—"}
        </span>
      </div>
    </div>
  );
}

function GamePicks({ game }: { game: LiveGame }) {
  const picks = game.picks;
  if (!picks || (picks.awayCount === 0 && picks.homeCount === 0)) return null;

  if (!picks.revealed) {
    return (
      <div className="px-4 pb-3">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-gray-900/60 px-3 py-2 text-xs ring-1 ring-gray-700/60">
          <span className="font-semibold text-gray-300 tabular-nums">
            {game.away.abbr} · {picks.awayCount}
          </span>
          <span className="text-[11px] text-amber-200/80">
            🔒 Picks revealed at kickoff
          </span>
          <span className="font-semibold text-gray-300 tabular-nums">
            {picks.homeCount} · {game.home.abbr}
          </span>
        </div>
      </div>
    );
  }

  const side = (
    team: LiveTeam,
    list: typeof picks.away,
    count: number,
    fallbackColor: string,
    divider: boolean,
  ) => (
    <div className={divider ? "border-l border-gray-700/60 pl-3" : ""}>
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-gray-300">
        <span
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ background: teamColor(team, fallbackColor, true) }}
        />
        <span>{team.abbr}</span>
        <span className="text-gray-500 tabular-nums">({count})</span>
      </div>
      {list.length === 0 ? (
        <p className="text-xs text-gray-500">—</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {list.map((p) => (
            <li
              key={p.userId}
              className="inline-flex items-center gap-1.5 rounded-full bg-gray-800 py-0.5 pr-2 pl-0.5 text-xs text-gray-100 ring-1 ring-gray-700/80"
            >
              <AvatarMark avatarId={p.avatarId} size="xs" />
              <span className="max-w-[9rem] truncate">{p.displayName}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="px-4 pb-3">
      <div className="rounded-xl bg-gray-900/60 px-3 py-2.5 ring-1 ring-gray-700/60">
        <p className="mb-2 text-[10px] font-semibold tracking-wider text-gray-500 uppercase">
          League picks
        </p>
        <div className="grid grid-cols-2 gap-3">
          {side(game.away, picks.away, picks.awayCount, "#0369a1", false)}
          {side(game.home, picks.home, picks.homeCount, "#047857", true)}
        </div>
      </div>
    </div>
  );
}

function Timeouts({ team }: { team: LiveTeam }) {
  if (team.timeouts == null) return null;
  return (
    <span className="flex gap-0.5" title={`${team.timeouts} timeouts left`}>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={`h-1 w-3 rounded-full ${i < (team.timeouts ?? 0) ? "bg-amber-300" : "bg-gray-600"}`}
        />
      ))}
    </span>
  );
}

/** Team-colour stripe across the top of a card: away colour → home colour. */
function AccentBar({ game }: { game: LiveGame }) {
  return (
    <div
      className="h-1 w-full"
      style={{
        background: `linear-gradient(90deg, ${teamColor(game.away, "#0369a1", true)}, ${teamColor(game.home, "#047857", true)})`,
      }}
    />
  );
}

type Highlight = { label: string; className: string; glow: string };

/** A loud label when the last play scored or changed possession. */
function playHighlight(play: LivePlay | null): Highlight | null {
  if (!play) return null;
  const t = `${play.type ?? ""} ${play.text}`.toLowerCase();
  if (play.scoringPlay) {
    const label = t.includes("touchdown")
      ? "Touchdown"
      : t.includes("field goal")
        ? "Field goal"
        : t.includes("safety")
          ? "Safety"
          : t.includes("extra point") || t.includes("two-point")
            ? "Conversion"
            : "Score";
    return {
      label,
      className: "bg-emerald-500 text-white",
      glow: "shadow-[0_0_0_2px_rgba(16,185,129,0.7),0_0_24px_rgba(16,185,129,0.35)]",
    };
  }
  if (play.isTurnover) {
    return {
      label: t.includes("interception")
        ? "Interception"
        : t.includes("fumble")
          ? "Fumble"
          : "Turnover",
      className: "bg-red-500 text-white",
      glow: "shadow-[0_0_0_2px_rgba(239,68,68,0.7),0_0_24px_rgba(239,68,68,0.35)]",
    };
  }
  return null;
}

function HighlightBadge({ h }: { h: Highlight }) {
  return (
    <span
      className={`animate-pulse rounded-full px-2 py-0.5 text-[10px] font-black tracking-widest uppercase ${h.className}`}
    >
      {h.label}
    </span>
  );
}

function WinProbability({
  game,
  thin = false,
}: {
  game: LiveGame;
  thin?: boolean;
}) {
  const p = game.homeWinProbability;
  if (p == null) return null;
  const home = Math.round(p * 100);
  const away = 100 - home;
  return (
    <div>
      {!thin && (
        <div className="mb-1 flex justify-between text-[10px] font-semibold text-gray-400 uppercase">
          <span>
            {game.away.abbr} {away}%
          </span>
          <span className="tracking-wider text-gray-500">Win probability</span>
          <span>
            {home}% {game.home.abbr}
          </span>
        </div>
      )}
      <div
        className={`flex overflow-hidden rounded-full bg-gray-900 ring-1 ring-gray-700 ${thin ? "h-1" : "h-2"}`}
        title={`Win probability: ${game.away.abbr} ${away}%, ${game.home.abbr} ${home}%`}
      >
        <div
          style={{
            width: `${away}%`,
            background: teamColor(game.away, "#0369a1", true),
          }}
        />
        <div
          style={{
            width: `${home}%`,
            background: teamColor(game.home, "#047857", true),
          }}
        />
      </div>
    </div>
  );
}

function Leaders({ game }: { game: LiveGame }) {
  if (game.leaders.length === 0) return null;
  const abbr = (id: string | null) =>
    id === game.home.id
      ? game.home.abbr
      : id === game.away.id
        ? game.away.abbr
        : "";
  return (
    <ul className="space-y-1.5">
      {game.leaders.map((l) => (
        <li key={l.category} className="flex items-baseline gap-2 text-sm">
          <span className="w-10 shrink-0 rounded px-1 text-center text-[9px] font-bold tracking-wider text-gray-300 ring-1 ring-gray-600">
            {l.category}
          </span>
          <span className="shrink-0 font-semibold text-white">
            {l.name}
            {abbr(l.teamId) && (
              <span className="ml-1 text-[10px] font-normal text-gray-500">
                {abbr(l.teamId)}
              </span>
            )}
          </span>
          <span className="min-w-0 truncate text-gray-400">{l.line}</span>
        </li>
      ))}
    </ul>
  );
}

/** Quarter-by-quarter score table. */
function Linescore({ game }: { game: LiveGame }) {
  const periods = Math.max(
    4,
    game.home.linescores.length,
    game.away.linescores.length,
  );
  if (game.home.linescores.length === 0 && game.away.linescores.length === 0)
    return null;
  const head = Array.from({ length: periods }, (_, i) =>
    i < 4 ? String(i + 1) : i === 4 ? "OT" : `${i - 3}OT`,
  );
  const row = (t: LiveTeam) => (
    <tr key={t.id}>
      <td className="py-0.5 pr-3 text-left font-bold text-white">{t.abbr}</td>
      {head.map((_, i) => (
        <td key={i} className="px-2 text-gray-300 tabular-nums">
          {t.linescores[i] ?? "–"}
        </td>
      ))}
      <td className="pl-3 font-black text-white tabular-nums">
        {t.score ?? 0}
      </td>
    </tr>
  );
  return (
    <table className="w-full text-center text-xs">
      <thead>
        <tr className="text-[10px] text-gray-500 uppercase">
          <th />
          {head.map((h) => (
            <th key={h} className="px-2 font-semibold">
              {h}
            </th>
          ))}
          <th className="pl-3 font-semibold">T</th>
        </tr>
      </thead>
      <tbody>
        {row(game.away)}
        {row(game.home)}
      </tbody>
    </table>
  );
}

function TeamSide({
  team,
  hasBall,
  leading,
  showScore,
  align,
}: {
  team: LiveTeam;
  hasBall: boolean;
  leading: boolean;
  showScore: boolean;
  align: "left" | "right";
}) {
  return (
    <div
      className={`flex items-center gap-3 ${align === "right" ? "flex-row-reverse text-right" : ""}`}
    >
      <TeamLogo abbr={team.abbr} size="md" />
      <div
        className={`flex flex-col ${align === "right" ? "items-end" : "items-start"}`}
      >
        <span className="flex items-center gap-1.5 text-sm font-bold text-white">
          {align === "right" && hasBall && <BallIcon />}
          {team.abbr}
          {align === "left" && hasBall && <BallIcon />}
        </span>
        {team.record && (
          <span className="text-[10px] text-gray-500">{team.record}</span>
        )}
        <Timeouts team={team} />
      </div>
      {showScore && (
        <span
          className={`text-3xl font-black tabular-nums ${leading ? "text-white" : "text-gray-400"}`}
        >
          {team.score ?? 0}
        </span>
      )}
    </div>
  );
}

function BallIcon() {
  return (
    <span
      className="text-[10px] text-amber-300"
      title="Has the ball"
      aria-label="Has the ball"
    >
      ●
    </span>
  );
}

function GameCard({
  game,
  editing,
  expanded,
  pollDetail,
  onToggleExpanded,
  onHide,
  onClose,
  onMoveUp,
  onMoveDown,
}: {
  game: LiveGame;
  editing: boolean;
  expanded: boolean;
  pollDetail: boolean;
  /** Absent in the popup, where play-by-play is always open. */
  onToggleExpanded?: (open: boolean) => void;
  onHide?: () => void;
  /** Set in the popup: the ✕ closes it instead of hiding the game. */
  onClose?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const { home, away, situation: s, status } = game;
  const live = status === "in_progress";
  const showScore = status !== "scheduled";
  const possession = s?.possessionTeamId ?? null;
  const homeLead = (home.score ?? 0) > (away.score ?? 0);
  const awayLead = (away.score ?? 0) > (home.score ?? 0);
  const highlight = live ? playHighlight(game.lastPlay) : null;
  const [detail, setDetail] = useState<LiveGameDetail | null>(null);
  const lastPlay = withYardsAfterCatch(game.lastPlay, detail);

  return (
    <article
      className={`overflow-hidden rounded-2xl border bg-gray-800/90 shadow-lg shadow-black/20 transition-shadow ${
        editing ? "border-emerald-700/60 cursor-grab" : "border-gray-700/80"
      } ${highlight?.glow ?? ""}`}
    >
      <AccentBar game={game} />
      <div className="flex items-center justify-between gap-2 px-4 pt-3">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
            live
              ? "bg-red-500/15 text-red-300 ring-1 ring-red-500/30"
              : status === "final"
                ? "bg-gray-700/80 text-gray-300 ring-1 ring-gray-600"
                : "bg-sky-500/15 text-sky-200 ring-1 ring-sky-500/30"
          }`}
        >
          {live && <span className="h-1.5 w-1.5 rounded-full bg-red-400" />}
          {status === "scheduled"
            ? formatKickoff(game.kickoffAt)
            : game.statusText}
        </span>
        <div className="flex items-center gap-1">
          {editing && (
            <>
              <IconButton label="Move up" onClick={onMoveUp}>
                ↑
              </IconButton>
              <IconButton label="Move down" onClick={onMoveDown}>
                ↓
              </IconButton>
            </>
          )}
          {onClose ? (
            <IconButton label="Close" onClick={onClose}>
              ✕
            </IconButton>
          ) : (
            <IconButton
              label={`Hide ${away.abbr} at ${home.abbr}`}
              onClick={onHide}
            >
              ✕
            </IconButton>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <TeamSide
          team={away}
          hasBall={possession === away.id}
          leading={awayLead}
          showScore={showScore}
          align="left"
        />
        <span className="text-xs font-semibold text-gray-500">@</span>
        <TeamSide
          team={home}
          hasBall={possession === home.id}
          leading={homeLead}
          showScore={showScore}
          align="right"
        />
      </div>

      {showScore && (
        <div className="px-4 pb-3">
          <div className="rounded-xl bg-gray-900/60 px-3 py-2 ring-1 ring-gray-700/60">
            <Linescore game={game} />
          </div>
        </div>
      )}

      {live && s && (
        <div className="px-4 pb-3">
          <div className="mb-3 flex items-stretch justify-center divide-x divide-gray-700 rounded-xl bg-gray-900/60 py-2 ring-1 ring-gray-700/60">
            <Stat label="Down" value={s.downDistanceText ?? "—"} />
            <Stat label="Ball on" value={s.ballOnText ?? "—"} />
            <Stat
              label="Quarter"
              value={
                `${periodLabel(game.period)} ${game.clock ?? ""}`.trim() || "—"
              }
            />
          </div>
          {(s.isRedZone || s.driveDescription) && (
            <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
              <span className="text-gray-400">
                {s.driveDescription ? `Drive: ${s.driveDescription}` : ""}
              </span>
              {s.isRedZone && (
                <span className="font-bold tracking-widest text-red-300 uppercase">
                  Red zone
                </span>
              )}
            </div>
          )}
          <LiveField
            home={home}
            away={away}
            yardLine={s.yardLine}
            distance={s.distance}
            possessionTeamId={s.possessionTeamId}
            isRedZone={s.isRedZone}
            driveStartYardLine={s.driveStartYardLine}
            lastPlay={s.lastPlayInDrive ? lastPlay : null}
          />
          {lastPlay && (
            <div className="mt-3 rounded-xl bg-gray-900/60 px-3 py-2 ring-1 ring-gray-700/60">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-semibold tracking-wider text-gray-500 uppercase">
                  Last play
                  {lastPlay.type ? ` · ${lastPlay.type}` : ""}
                </p>
                {highlight && <HighlightBadge h={highlight} />}
              </div>
              <p className="mt-0.5 text-sm text-gray-200">{lastPlay.text}</p>
              {(lastPlay.yardsAfterCatch ?? 0) > 0 && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <YardsChips play={lastPlay} />
                </div>
              )}
            </div>
          )}
          {game.homeWinProbability != null && (
            <div className="mt-3">
              <WinProbability game={game} />
            </div>
          )}
        </div>
      )}

      {game.leaders.length > 0 && (
        <div className="px-4 pb-3">
          <Leaders game={game} />
        </div>
      )}

      <GamePicks game={game} />

      {status !== "scheduled" && onToggleExpanded && (
        <button
          type="button"
          onClick={() => onToggleExpanded(!expanded)}
          aria-expanded={expanded}
          className="flex w-full items-center justify-center gap-1 border-t border-gray-700/80 py-2 text-xs font-semibold text-emerald-300 hover:bg-gray-700/40"
        >
          {expanded ? "Hide plays & stats ▲" : "Plays & box score ▼"}
        </button>
      )}

      {expanded && status !== "scheduled" && (
        <GameDetail
          game={game}
          poll={pollDetail && live}
          onDetail={setDetail}
        />
      )}
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-1 flex-col items-center px-2">
      <span className="text-[10px] text-gray-500 uppercase">{label}</span>
      <span className="text-sm font-bold text-white">{value}</span>
    </div>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={!onClick}
      onClick={onClick}
      className="flex h-7 w-7 items-center justify-center rounded-lg text-sm text-gray-400 hover:bg-gray-700 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

/** The scoreboard's last play has no YAC; take it from loaded play-by-play. */
function withYardsAfterCatch(
  play: LivePlay | null,
  detail: LiveGameDetail | null,
): LivePlay | null {
  if (!play || play.yardsAfterCatch != null || !detail) return play;
  const drives = detail.currentDrive
    ? [detail.currentDrive, ...detail.previousDrives]
    : detail.previousDrives;
  for (const d of drives) {
    const match = d.plays.find((p) => p.id === play.id);
    if (match) return { ...play, yardsAfterCatch: match.yardsAfterCatch };
  }
  return play;
}

function GameDetail({
  game,
  poll,
  onDetail,
}: {
  game: LiveGame;
  poll: boolean;
  /** Must be stable: it's an effect dependency. */
  onDetail?: (detail: LiveGameDetail) => void;
}) {
  const [detail, setDetail] = useState<Fetched<LiveGameDetail> | null>(null);
  const [tab, setTab] = useState<"plays" | "box" | "team">("plays");
  const [boxTeamId, setBoxTeamId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Refetch when the board shows a new last play, not only on the timer.
  const lastPlayId = game.lastPlay?.id ?? null;

  useEffect(() => {
    let cancelled = false;
    let t: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      try {
        const res = await fetch(`/api/live/${game.id}`, { cache: "no-store" });
        const body = await res.json();
        if (cancelled) return;
        if (!res.ok) setError(body.error ?? "Couldn't load plays");
        else {
          setDetail(body);
          onDetail?.(body);
          setError(null);
        }
      } catch {
        if (!cancelled) setError("Network error");
      }
      if (!cancelled && poll) t = setTimeout(tick, LIVE_POLL_MS);
    };
    void tick();
    return () => {
      cancelled = true;
      if (t) clearTimeout(t);
    };
  }, [game.id, poll, lastPlayId, onDetail]);

  const teamFor = (id: string | null) =>
    id === game.home.id ? game.home : id === game.away.id ? game.away : null;

  if (!detail) {
    return (
      <p className="px-4 py-4 text-sm text-gray-400">
        {error ?? "Loading plays…"}
      </p>
    );
  }

  const drives = [
    ...(detail.currentDrive
      ? [{ drive: detail.currentDrive, current: true }]
      : []),
    ...detail.previousDrives.map((d) => ({ drive: d, current: false })),
  ];
  // Away team first, matching the scoreboard.
  const box = [game.away, game.home]
    .map((t) => ({ team: t, box: detail.box.find((b) => b.teamId === t.id) }))
    .filter((x) => x.box != null);
  const selectedBox = box.find((x) => x.team.id === boxTeamId) ?? box[0] ?? null;

  return (
    <div className="border-t border-gray-700/80 bg-gray-900/40 px-3 py-3 sm:px-4">
      {error && (
        <p className="mb-2 text-xs text-amber-300">
          {error}, showing last update
        </p>
      )}
      <div
        className="mb-3 flex rounded-lg bg-gray-800 p-0.5 ring-1 ring-gray-700"
        role="tablist"
      >
        {(
          [
            ["plays", "Plays"],
            ["box", "Box score"],
            ["team", "Team stats"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`flex-1 rounded-md py-1.5 text-xs font-semibold ${
              tab === key
                ? "bg-emerald-700 text-white"
                : "text-gray-400 hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "plays" &&
        (drives.length === 0 ? (
          <p className="py-2 text-sm text-gray-400">No plays yet.</p>
        ) : (
          <ul className="space-y-2">
            {drives.map(({ drive, current }, i) => (
              <DriveBlock
                key={drive.id}
                drive={drive}
                team={teamFor(drive.teamId)}
                current={current}
                defaultOpen={i === 0}
                game={game}
              />
            ))}
          </ul>
        ))}

      {tab === "box" &&
        (!selectedBox ? (
          <p className="py-2 text-sm text-gray-400">No box score yet.</p>
        ) : (
          <div>
            {box.length > 1 && (
              <div
                className="mb-3 flex rounded-lg bg-gray-800/90 p-0.5 ring-1 ring-gray-700"
                role="tablist"
                aria-label="Box score team"
              >
                {box.map(({ team }) => {
                  const active = team.id === selectedBox.team.id;
                  return (
                    <button
                      key={team.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setBoxTeamId(team.id)}
                      style={
                        active
                          ? {
                              boxShadow: `inset 0 -2px 0 ${teamColor(team, "#10b981", true)}`,
                            }
                          : undefined
                      }
                      className={`flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                        active
                          ? "bg-gray-700/90 text-white"
                          : "text-gray-400 hover:text-white"
                      }`}
                    >
                      <TeamLogo abbr={team.abbr} size="sm" />
                      <span className="truncate">{team.name || team.abbr}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {selectedBox.box!.categories.length === 0 ? (
              <p className="py-2 text-sm text-gray-400">
                No player stats for {selectedBox.team.name || selectedBox.team.abbr} yet.
              </p>
            ) : (
              <div className="space-y-3">
                {selectedBox.box!.categories.map((c) => (
                  <BoxTable
                    key={c.name}
                    category={c}
                    color={teamColor(selectedBox.team, "#374151", true)}
                  />
                ))}
              </div>
            )}
          </div>
        ))}

      {tab === "team" &&
        (box.length < 2 || box.every((x) => x.box!.stats.length === 0) ? (
          <p className="py-2 text-sm text-gray-400">No team stats yet.</p>
        ) : (
          <TeamStats
            game={game}
            away={box[0].box!.stats}
            home={box[1].box!.stats}
          />
        ))}
    </div>
  );
}

function BoxTable({
  category,
  color,
}: {
  category: BoxScoreCategory;
  color: string;
}) {
  return (
    <div className="overflow-x-auto rounded-lg ring-1 ring-gray-700/70">
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-gray-800 text-[10px] text-gray-400 uppercase">
            <th
              className="py-1.5 pr-2 pl-2 text-left font-semibold"
              style={{ borderLeft: `3px solid ${color}` }}
            >
              {category.label}
            </th>
            {category.labels.map((l) => (
              <th
                key={l}
                className="px-1.5 text-right font-semibold whitespace-nowrap"
              >
                {l}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-800">
          {category.athletes.map((a) => (
            <tr key={a.name} className="bg-gray-900/40">
              <td className="py-1.5 pr-2 pl-3 font-medium whitespace-nowrap text-white">
                {a.name}
              </td>
              {a.stats.map((v, i) => (
                <td
                  key={i}
                  className="px-1.5 text-right text-gray-300 tabular-nums"
                >
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** First number in a stat like "302", "8-11", "22:22", for the comparison bars. */
function leadingNumber(v: string): number | null {
  const m = /^(\d+)(?::(\d+))?/.exec(v.trim());
  if (!m) return null;
  return m[2] != null ? Number(m[1]) * 60 + Number(m[2]) : Number(m[1]);
}

function TeamStats({
  game,
  away,
  home,
}: {
  game: LiveGame;
  away: Array<{ label: string; value: string }>;
  home: Array<{ label: string; value: string }>;
}) {
  const labels = away
    .map((s) => s.label)
    .filter((l) => home.some((h) => h.label === l));
  return (
    <div>
      <div className="mb-2 flex justify-between text-xs font-bold text-white">
        <span className="flex items-center gap-1.5">
          <TeamLogo abbr={game.away.abbr} size="sm" /> {game.away.abbr}
        </span>
        <span className="flex items-center gap-1.5">
          {game.home.abbr} <TeamLogo abbr={game.home.abbr} size="sm" />
        </span>
      </div>
      <ul className="space-y-2.5">
        {labels.map((label) => {
          const a = away.find((s) => s.label === label)!.value;
          const h = home.find((s) => s.label === label)!.value;
          const an = leadingNumber(a);
          const hn = leadingNumber(h);
          const total = (an ?? 0) + (hn ?? 0);
          const awayPct =
            an != null && hn != null && total > 0 ? (an / total) * 100 : 50;
          return (
            <li key={label}>
              <div className="flex justify-between text-xs">
                <span className="font-bold text-white tabular-nums">{a}</span>
                <span className="text-gray-400">{label}</span>
                <span className="font-bold text-white tabular-nums">{h}</span>
              </div>
              <div className="mt-1 flex h-1.5 gap-0.5 overflow-hidden rounded-full">
                <div
                  style={{
                    width: `${awayPct}%`,
                    background: teamColor(game.away, "#0369a1", true),
                  }}
                />
                <div
                  style={{
                    width: `${100 - awayPct}%`,
                    background: teamColor(game.home, "#047857", true),
                  }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function DriveBlock({
  drive,
  team,
  current,
  defaultOpen,
  game,
}: {
  drive: LiveDrive;
  team: LiveTeam | null;
  current: boolean;
  defaultOpen: boolean;
  game: LiveGame;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const plays = [...drive.plays].reverse();
  const resultClass = drive.isScore
    ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30"
    : /interception|fumble|downs/i.test(drive.result ?? "")
      ? "bg-red-500/15 text-red-300 ring-red-500/30"
      : "bg-gray-700/80 text-gray-300 ring-gray-600";

  return (
    <li className="overflow-hidden rounded-xl bg-gray-800/80 ring-1 ring-gray-700/70">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-gray-700/40"
      >
        {team && <TeamLogo abbr={team.abbr} size="sm" />}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold tracking-wide text-white uppercase">
            {current ? "Current drive" : (team?.abbr ?? "Drive")}
          </p>
          {drive.description && (
            <p className="truncate text-[11px] text-gray-400">
              {drive.description}
            </p>
          )}
        </div>
        {!current && drive.result && (
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${resultClass}`}
          >
            {drive.result}
          </span>
        )}
        <span className="text-[10px] text-gray-500">{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <ol className="divide-y divide-gray-700/60 border-t border-gray-700/60">
          {plays.map((p) => (
            <PlayRow key={p.id} play={p} game={game} />
          ))}
        </ol>
      )}
    </li>
  );
}

function PlayRow({ play, game }: { play: LivePlay; game: LiveGame }) {
  return (
    <li className="px-3 py-2">
      <div className="flex items-center justify-between gap-2 text-[11px] text-gray-400">
        <span className="font-semibold text-gray-300">
          {play.startDownDistanceText ?? play.type ?? ""}
        </span>
        <span className="tabular-nums">
          {periodLabel(play.period)} {play.clock}
        </span>
      </div>
      <p className="mt-0.5 text-sm text-gray-200">{play.text}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {play.scoringPlay && (
          <Chip className="bg-emerald-500/15 text-emerald-300 ring-emerald-500/30">
            Score · {game.away.abbr} {play.awayScore ?? "–"}, {game.home.abbr}{" "}
            {play.homeScore ?? "–"}
          </Chip>
        )}
        {play.isTurnover && (
          <Chip className="bg-red-500/15 text-red-300 ring-red-500/30">
            Turnover
          </Chip>
        )}
        {play.isPenalty && (
          <Chip className="bg-amber-500/15 text-amber-200 ring-amber-500/30">
            Penalty
          </Chip>
        )}
        <YardsChips play={play} />
      </div>
    </li>
  );
}

function YardsChips({ play }: { play: LivePlay }) {
  const yac = play.yardsAfterCatch ?? 0;
  return (
    <>
      {play.yards != null && play.yards !== 0 && !play.isPenalty && (
        <Chip className="bg-gray-700/80 text-gray-300 ring-gray-600">
          {play.yards > 0 ? "+" : ""}
          {play.yards} yds
        </Chip>
      )}
      {yac > 0 && (
        <Chip className="bg-emerald-400/15 text-emerald-300 ring-emerald-400/30">
          <span title="Yards after catch">{yac} YAC</span>
        </Chip>
      )}
    </>
  );
}

function Chip({
  className,
  children,
}: {
  className: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${className}`}
    >
      {children}
    </span>
  );
}
