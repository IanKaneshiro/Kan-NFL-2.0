import { inArray } from "drizzle-orm";
import { getDb, schemaTables } from "@/db";
import { resolveAvatarId } from "@/domain/avatars";
import { canRevealPicks } from "@/domain/reveal";
import type { LiveGamePicks, LivePicker } from "@/nfl/live-types";

function asDate(value: Date | number | string): Date {
  return value instanceof Date ? value : new Date(value as unknown as number);
}

export function buildLiveGamePicks(
  games: {
    id: string;
    externalId: string;
    homeTeam: string;
    awayTeam: string;
    kickoffAt: Date;
  }[],
  picks: { gameId: string; userId: string; pickedTeam: string }[],
  users: { id: string; displayName: string; avatarId: string | null }[],
  now: Date = new Date(),
): Map<string, LiveGamePicks> {
  const userById = new Map(users.map((u) => [u.id, u]));
  const picksByGameId = new Map<
    string,
    { gameId: string; userId: string; pickedTeam: string }[]
  >();
  for (const p of picks) {
    let list = picksByGameId.get(p.gameId);
    if (!list) {
      list = [];
      picksByGameId.set(p.gameId, list);
    }
    list.push(p);
  }

  const byExternalId = new Map<string, LiveGamePicks>();

  for (const g of games) {
    const revealed = canRevealPicks(asDate(g.kickoffAt), now);
    const gamePicks = picksByGameId.get(g.id) ?? [];

    let awayCount = 0;
    let homeCount = 0;
    const away: LivePicker[] = [];
    const home: LivePicker[] = [];

    for (const p of gamePicks) {
      const isAway = p.pickedTeam === g.awayTeam;
      const isHome = p.pickedTeam === g.homeTeam;
      if (!isAway && !isHome) continue;

      if (isAway) awayCount++;
      else homeCount++;

      if (!revealed) continue;
      const u = userById.get(p.userId);
      if (!u) continue;

      const picker: LivePicker = {
        userId: u.id,
        displayName: u.displayName,
        avatarId: resolveAvatarId(u.avatarId),
      };
      if (isAway) away.push(picker);
      else home.push(picker);
    }

    away.sort((a, b) => a.displayName.localeCompare(b.displayName));
    home.sort((a, b) => a.displayName.localeCompare(b.displayName));

    byExternalId.set(g.externalId, {
      revealed,
      awayCount,
      homeCount,
      away,
      home,
    });
  }

  return byExternalId;
}

export async function getLivePicksByExternalIds(
  externalIds: string[],
  now: Date = new Date(),
): Promise<Map<string, LiveGamePicks>> {
  if (externalIds.length === 0) return new Map();

  const db = getDb();
  const t = schemaTables();

  const gameRows = await db
    .select({
      id: t.games.id,
      externalId: t.games.externalId,
      homeTeam: t.games.homeTeam,
      awayTeam: t.games.awayTeam,
      kickoffAt: t.games.kickoffAt,
    })
    .from(t.games)
    .where(inArray(t.games.externalId, externalIds));

  if (gameRows.length === 0) return new Map();

  const gameIds = gameRows.map((g) => g.id);
  const pickRows = await db
    .select({
      gameId: t.picks.gameId,
      userId: t.picks.userId,
      pickedTeam: t.picks.pickedTeam,
    })
    .from(t.picks)
    .where(inArray(t.picks.gameId, gameIds));

  const userIds = [...new Set(pickRows.map((p) => p.userId))];
  const userRows =
    userIds.length === 0
      ? []
      : await db
          .select({
            id: t.users.id,
            displayName: t.users.displayName,
            avatarId: t.users.avatarId,
          })
          .from(t.users)
          .where(inArray(t.users.id, userIds));

  return buildLiveGamePicks(
    gameRows.map((g) => ({
      id: g.id,
      externalId: g.externalId,
      homeTeam: g.homeTeam,
      awayTeam: g.awayTeam,
      kickoffAt: asDate(g.kickoffAt),
    })),
    pickRows,
    userRows,
    now,
  );
}
