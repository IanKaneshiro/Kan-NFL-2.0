import { getSession } from "@/auth/session";
import { Unauthorized, ValidationError } from "@/domain/errors";
import { jsonOk, mapDomainError } from "@/lib/api";
import { getLiveGameDetail, getLiveScoreboard, isEspnEventId } from "@/nfl/live-provider";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  try {
    const session = await getSession();
    if (!session.isLoggedIn || !session.userId) throw new Unauthorized({});
    const { eventId } = await params;
    if (!isEspnEventId(eventId)) {
      throw new ValidationError({ message: "invalid game id" });
    }
    // Only serve games on the current scoreboard, so this can't be used to
    // drive arbitrary ESPN lookups. Finished games get a long cache.
    const board = await getLiveScoreboard();
    const game = board.data.games.find((g) => g.id === eventId);
    if (!game) throw new ValidationError({ message: "game is not on the current scoreboard" });
    if (game.status === "scheduled") {
      return jsonOk({ id: eventId, box: [], currentDrive: null, previousDrives: [], fetchedAt: Date.now(), stale: false });
    }
    const { data, fetchedAt, stale } = await getLiveGameDetail(eventId, game.status === "final");
    return jsonOk({ ...data, fetchedAt, stale });
  } catch (e) {
    return mapDomainError(e);
  }
}
