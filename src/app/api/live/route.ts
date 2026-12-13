import { getSession } from "@/auth/session";
import { Unauthorized } from "@/domain/errors";
import { jsonOk, mapDomainError } from "@/lib/api";
import { getLiveScoreboard } from "@/nfl/live-provider";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getSession();
    if (!session.isLoggedIn || !session.userId) throw new Unauthorized({});
    const { data, fetchedAt, stale } = await getLiveScoreboard();
    return jsonOk({ ...data, fetchedAt, stale });
  } catch (e) {
    return mapDomainError(e);
  }
}
