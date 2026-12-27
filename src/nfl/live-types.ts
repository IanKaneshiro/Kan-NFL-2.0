/**
 * Field positions use ESPN's coordinate: yards from the HOME team's goal line
 * (0 = home end zone, 100 = away end zone). On screen the away end zone is on
 * the left and the home end zone on the right, so x% = 100 - yardLine.
 */

export type LiveTeam = {
  id: string;
  abbr: string;
  name: string;
  /** Hex without '#', e.g. "0085ca". */
  color: string | null;
  /** ESPN's alternate colour, used when the main one is too dark to see. */
  altColor: string | null;
  score: number | null;
  timeouts: number | null;
  /** Points per quarter (OT periods included). */
  linescores: number[];
  /** "8-4" */
  record: string | null;
};

/** One of the game's passing / rushing / receiving leaders. */
export type LiveLeader = {
  /** "PASS" | "RUSH" | "REC" */
  category: string;
  teamId: string | null;
  name: string;
  /** "17/29, 222 YDS, 2 TD, 1 INT" */
  line: string;
};

export type LiveSituation = {
  down: number | null;
  distance: number | null;
  yardLine: number | null;
  /** "2nd & Goal" */
  downDistanceText: string | null;
  /** "CAR 5" */
  ballOnText: string | null;
  possessionTeamId: string | null;
  isRedZone: boolean;
  /** Where the current drive began, for the drive-progress shading. */
  driveStartYardLine: number | null;
  /** "6 plays, 54 yards, 2:08" */
  driveDescription: string | null;
  /** False after a change of possession: the last play was the other team's. */
  lastPlayInDrive: boolean;
};

export type LivePlay = {
  id: string;
  type: string | null;
  text: string;
  period: number | null;
  clock: string | null;
  teamId: string | null;
  startYardLine: number | null;
  endYardLine: number | null;
  startDownDistanceText: string | null;
  yards: number | null;
  /**
   * Receptions only. ESPN sends it in the game summary's play-by-play, not on
   * the scoreboard's last play.
   */
  yardsAfterCatch: number | null;
  scoringPlay: boolean;
  isTurnover: boolean;
  isPenalty: boolean;
  homeScore: number | null;
  awayScore: number | null;
};

export type LiveGameStatus = "scheduled" | "in_progress" | "final";

export type LivePicker = {
  userId: string;
  displayName: string;
  avatarId: string;
};

export type LiveGamePicks = {
  /** False before kickoff: counts are shown, picker names stay hidden. */
  revealed: boolean;
  awayCount: number;
  homeCount: number;
  away: LivePicker[];
  home: LivePicker[];
};

export type LiveGame = {
  id: string;
  kickoffAt: string;
  status: LiveGameStatus;
  /** "12:38 - 4th", "Halftime", "Final", "Sun 1:00 PM" */
  statusText: string;
  period: number | null;
  clock: string | null;
  home: LiveTeam;
  away: LiveTeam;
  situation: LiveSituation | null;
  lastPlay: LivePlay | null;
  leaders: LiveLeader[];
  /** Home team's chance to win, 0–1, when ESPN provides it. */
  homeWinProbability: number | null;
  /** League picks for this game when matched in the local database. */
  picks?: LiveGamePicks | null;
};

export type LiveDrive = {
  id: string;
  teamId: string | null;
  description: string | null;
  result: string | null;
  isScore: boolean;
  plays: LivePlay[];
};

export type BoxScoreCategory = {
  /** "passing", "rushing", … */
  name: string;
  /** "Passing" */
  label: string;
  labels: string[];
  athletes: Array<{ name: string; stats: string[] }>;
};

export type TeamBoxScore = {
  teamId: string;
  categories: BoxScoreCategory[];
  /** Selected team stats, e.g. { label: "Total Yards", value: "302" }. */
  stats: Array<{ label: string; value: string }>;
};

export type LiveGameDetail = {
  id: string;
  /** One entry per team; match on teamId. */
  box: TeamBoxScore[];
  currentDrive: LiveDrive | null;
  /** Newest first. */
  previousDrives: LiveDrive[];
};

export type LiveScoreboard = {
  week: number | null;
  seasonType: number | null;
  games: LiveGame[];
};
