import { getSession } from "@/auth/session";
import { Unauthorized } from "@/domain/errors";
import { getLivePicksByExternalIds } from "@/domain/live-picks";
import { jsonOk, mapDomainError } from "@/lib/api";
import { getLiveScoreboard } from "@/nfl/live-provider";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getSession();
    if (!session.isLoggedIn || !session.userId) throw new Unauthorized({});
    const { data, fetchedAt, stale } = await getLiveScoreboard();
    const picksByExternalId = await getLivePicksByExternalIds(
      data.games.map((g) => g.id),
    );
    const games = data.games.map((g) => ({
      ...g,
      picks: picksByExternalId.get(g.id) ?? null,
    }));
    return jsonOk({ ...data, games, fetchedAt, stale });
  } catch (e) {
    return mapDomainError(e);
  }
}
