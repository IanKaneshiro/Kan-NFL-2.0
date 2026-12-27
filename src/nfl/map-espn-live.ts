import type {
  BoxScoreCategory,
  LiveDrive,
  LiveLeader,
  LiveGame,
  LiveGameDetail,
  LiveGameStatus,
  LivePlay,
  LiveScoreboard,
  LiveSituation,
  LiveTeam,
  TeamBoxScore,
} from "./live-types";

// ESPN payloads are untyped; read them defensively.
type Obj = Record<string, unknown>;

function obj(v: unknown): Obj | undefined {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Obj)
    : undefined;
}
function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
function str(v: unknown): string | null {
  if (typeof v === "string") {
    const t = v.trim();
    return t === "" ? null : t;
  }
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}
function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
/** Yard lines outside 0–100 are ESPN placeholders (e.g. between drives). */
function yardLine(v: unknown): number | null {
  const n = num(v);
  return n != null && n >= 0 && n <= 100 ? n : null;
}

function probability(v: unknown): number | null {
  const n = num(v);
  return n != null && n >= 0 && n <= 1 ? n : null;
}

function mapStatus(type: Obj | undefined): LiveGameStatus {
  if (type?.completed === true || type?.state === "post") return "final";
  if (type?.state === "in") return "in_progress";
  return "scheduled";
}

function mapTeam(c: Obj | undefined, timeouts: unknown): LiveTeam {
  const team = obj(c?.team);
  return {
    id: str(team?.id) ?? "",
    abbr: str(team?.abbreviation) ?? "?",
    name:
      str(team?.shortDisplayName) ??
      str(team?.displayName) ??
      str(team?.name) ??
      "",
    color: str(team?.color),
    altColor: str(team?.alternateColor),
    score: num(c?.score),
    timeouts: num(timeouts),
    linescores: arr(c?.linescores)
      .map((l) => num(obj(l)?.value))
      .filter((n): n is number => n != null),
    record:
      str(
        obj(
          arr(c?.records)
            .map(obj)
            .find((r) => r?.type === "total"),
        )?.summary,
      ) ?? str(obj(arr(c?.records)[0])?.summary),
  };
}

const LEADER_CATEGORIES: Record<string, string> = {
  passingYards: "PASS",
  rushingYards: "RUSH",
  receivingYards: "REC",
};

function mapLeaders(raw: unknown): LiveLeader[] {
  const out: LiveLeader[] = [];
  for (const cat of arr(raw).map(obj)) {
    const category = LEADER_CATEGORIES[str(cat?.name) ?? ""];
    if (!category) continue;
    const top = obj(arr(cat?.leaders)[0]);
    const athlete = obj(top?.athlete);
    const name = str(athlete?.shortName) ?? str(athlete?.displayName);
    const line = str(top?.displayValue);
    if (!name || !line) continue;
    out.push({ category, teamId: str(obj(top?.team)?.id), name, line });
  }
  return out;
}

export function mapEspnPlay(raw: unknown): LivePlay | null {
  const p = obj(raw);
  if (!p) return null;
  const id = str(p.id);
  const text = str(p.text);
  if (!id || !text) return null;
  const start = obj(p.start);
  const end = obj(p.end);
  const type = obj(p.type);
  // ESPN files a catch wiped out by an accepted penalty as type "Penalty" but
  // keeps its yardsAfterCatch; those yards never happened.
  const nullified = str(type?.text) === "Penalty";
  return {
    id,
    type: str(type?.text),
    text,
    period: num(obj(p.period)?.number),
    clock: str(obj(p.clock)?.displayValue),
    teamId: str(obj(p.team)?.id) ?? str(obj(start?.team)?.id),
    startYardLine: yardLine(start?.yardLine),
    endYardLine: yardLine(end?.yardLine),
    startDownDistanceText: str(start?.downDistanceText),
    yards: num(p.statYardage),
    yardsAfterCatch: nullified ? null : num(p.yardsAfterCatch),
    scoringPlay: p.scoringPlay === true || (num(p.scoreValue) ?? 0) > 0,
    isTurnover: p.isTurnover === true,
    isPenalty: p.isPenalty === true,
    homeScore: num(p.homeScore),
    awayScore: num(p.awayScore),
  };
}

function mapSituation(raw: unknown): LiveSituation | null {
  const s = obj(raw);
  if (!s) return null;
  const lastPlay = obj(s.lastPlay);
  const possession = str(s.possession);
  // The last play only belongs to the current drive if the team with the ball
  // now ran it and kept it. After a punt, kickoff or turnover it's the old
  // drive's play, so the new possession starts with a clean field.
  const playStartTeam =
    str(obj(obj(lastPlay?.start)?.team)?.id) ?? str(obj(lastPlay?.team)?.id);
  const playEndTeam = str(obj(obj(lastPlay?.end)?.team)?.id);
  const lastPlayInDrive =
    possession != null &&
    playStartTeam === possession &&
    (playEndTeam == null || playEndTeam === possession);
  const drive = lastPlayInDrive ? obj(lastPlay?.drive) : undefined;
  // Between snaps (kickoffs, timeouts after a score) ESPN sends down -1 and a
  // stale red-zone flag; only trust down/distance/red zone on a real down.
  const down = num(s.down);
  const realDown = down != null && down >= 1 && down <= 4;
  return {
    down: realDown ? down : null,
    distance: realDown ? num(s.distance) : null,
    yardLine: yardLine(s.yardLine),
    downDistanceText: realDown ? str(s.shortDownDistanceText) : null,
    ballOnText: str(s.possessionText),
    possessionTeamId: possession,
    isRedZone: realDown && s.isRedZone === true,
    driveStartYardLine: yardLine(obj(drive?.start)?.yardLine),
    driveDescription: str(drive?.description),
    lastPlayInDrive,
  };
}

export function mapEspnLiveScoreboard(json: unknown): LiveScoreboard {
  const board = obj(json);
  const games: LiveGame[] = [];

  for (const rawEvent of arr(board?.events)) {
    const event = obj(rawEvent);
    const comp = obj(arr(event?.competitions)[0]);
    const id = str(event?.id);
    const date = str(event?.date);
    if (!event || !comp || !id || !date) continue;

    const competitors = arr(comp.competitors).map(obj);
    const homeC = competitors.find((c) => c?.homeAway === "home");
    const awayC = competitors.find((c) => c?.homeAway === "away");
    if (!homeC || !awayC) continue;

    const status = obj(comp.status) ?? obj(event.status);
    const statusType = obj(status?.type);
    const mapped = mapStatus(statusType);
    const situationRaw = obj(comp.situation);

    const home = mapTeam(homeC, situationRaw?.homeTimeouts);
    const away = mapTeam(awayC, situationRaw?.awayTimeouts);
    if (mapped === "scheduled") {
      home.score = null;
      away.score = null;
    }

    games.push({
      id,
      kickoffAt: new Date(date).toISOString(),
      status: mapped,
      statusText:
        str(statusType?.shortDetail) ??
        str(statusType?.detail) ??
        str(statusType?.description) ??
        "",
      period: num(status?.period),
      clock: str(status?.displayClock),
      home,
      away,
      situation: mapped === "in_progress" ? mapSituation(situationRaw) : null,
      lastPlay:
        mapped === "in_progress" ? mapEspnPlay(situationRaw?.lastPlay) : null,
      leaders: mapped === "scheduled" ? [] : mapLeaders(comp.leaders),
      homeWinProbability:
        mapped === "in_progress"
          ? probability(
              obj(obj(situationRaw?.lastPlay)?.probability)?.homeWinPercentage,
            )
          : null,
    });
  }

  return {
    week: num(obj(board?.week)?.number),
    seasonType: num(obj(board?.season)?.type),
    games,
  };
}

function mapDrive(raw: unknown): LiveDrive | null {
  const d = obj(raw);
  const id = str(d?.id);
  if (!d || !id) return null;
  return {
    id,
    teamId: str(obj(d.team)?.id),
    description: str(d.description),
    result: str(d.displayResult) ?? str(d.result),
    isScore: d.isScore === true,
    plays: arr(d.plays)
      .map(mapEspnPlay)
      .filter((p): p is LivePlay => p != null),
  };
}

const BOX_CATEGORIES: Record<string, string> = {
  passing: "Passing",
  rushing: "Rushing",
  receiving: "Receiving",
  defensive: "Defense",
  interceptions: "Interceptions",
  kicking: "Kicking",
};

const TEAM_STATS = [
  "Total Yards",
  "Passing",
  "Rushing",
  "1st Downs",
  "3rd down efficiency",
  "4th down efficiency",
  "Red Zone (Made-Att)",
  "Turnovers",
  "Sacks-Yards Lost",
  "Penalties",
  "Possession",
];

function mapBox(boxRaw: unknown): TeamBoxScore[] {
  const box = obj(boxRaw);
  const byTeam = new Map<string, TeamBoxScore>();
  const entry = (teamId: string) => {
    let e = byTeam.get(teamId);
    if (!e) {
      e = { teamId, categories: [], stats: [] };
      byTeam.set(teamId, e);
    }
    return e;
  };

  for (const t of arr(box?.players).map(obj)) {
    const teamId = str(obj(t?.team)?.id);
    if (!teamId) continue;
    const categories: BoxScoreCategory[] = [];
    for (const c of arr(t?.statistics).map(obj)) {
      const name = str(c?.name);
      if (!name || !BOX_CATEGORIES[name]) continue;
      const athletes = arr(c?.athletes)
        .map(obj)
        .map((a) => ({
          name: str(obj(a?.athlete)?.displayName) ?? "",
          stats: arr(a?.stats).map((x) => str(x) ?? "–"),
        }))
        .filter((a) => a.name !== "")
        .slice(0, name === "defensive" ? 6 : 10);
      if (athletes.length === 0) continue;
      categories.push({
        name,
        label: BOX_CATEGORIES[name],
        labels: arr(c?.labels).map((x) => str(x) ?? ""),
        athletes,
      });
    }
    entry(teamId).categories = categories;
  }

  for (const t of arr(box?.teams).map(obj)) {
    const teamId = str(obj(t?.team)?.id);
    if (!teamId) continue;
    const seen = new Set<string>();
    const all = arr(t?.statistics)
      .map(obj)
      .map((x) => ({
        label: str(x?.label) ?? "",
        value: str(x?.displayValue) ?? "",
      }))
      .filter(
        (x) => x.label && x.value && !seen.has(x.label) && seen.add(x.label),
      );
    entry(teamId).stats = TEAM_STATS.map((label) =>
      all.find((x) => x.label === label),
    ).filter((x): x is { label: string; value: string } => x != null);
  }

  return [...byTeam.values()];
}

export const TEAM_YAC_LABEL = "Yards After Catch";

/**
 * ESPN has no team YAC stat, so total it from the play-by-play and list it
 * after "Passing". Skipped when the game has no YAC data at all.
 */
function addTeamYac(box: TeamBoxScore[], drives: LiveDrive[]) {
  const totals = new Map<string, number>();
  for (const d of drives) {
    for (const p of d.plays) {
      if (p.yardsAfterCatch == null || !p.teamId) continue;
      totals.set(p.teamId, (totals.get(p.teamId) ?? 0) + p.yardsAfterCatch);
    }
  }
  if (totals.size === 0) return;
  for (const b of box) {
    const stat = {
      label: TEAM_YAC_LABEL,
      value: String(totals.get(b.teamId) ?? 0),
    };
    const passing = b.stats.findIndex((s) => s.label === "Passing");
    b.stats.splice(passing === -1 ? b.stats.length : passing + 1, 0, stat);
  }
}

export function mapEspnGameSummary(id: string, json: unknown): LiveGameDetail {
  const root = obj(json);
  const drives = obj(root?.drives);
  const currentDrive = mapDrive(drives?.current);
  const previous = arr(drives?.previous)
    .map(mapDrive)
    .filter((d): d is LiveDrive => d != null)
    // ESPN repeats the current drive at the end of `previous` while it is live.
    .filter((d) => d.id !== currentDrive?.id)
    .reverse();
  const box = mapBox(root?.boxscore);
  addTeamYac(box, currentDrive ? [currentDrive, ...previous] : previous);
  return {
    id,
    box,
    currentDrive,
    previousDrives: previous,
  };
}
