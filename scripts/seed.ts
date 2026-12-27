import "dotenv/config";
import { eq } from "drizzle-orm";
import { createSetupToken } from "../src/auth/setup-token";
import { getDb, resetDbCache, schemaTables } from "../src/db";
import { ensureCommissioner } from "../src/db/ensure-commissioner";
import { newId } from "../src/domain/ids";
import { resolveDatabaseUrl } from "../src/db/dialect";

async function main() {
  if (!process.env.DATABASE_URL && !process.env.KAN_NFL_DATABASE_URL) {
    process.env.DATABASE_URL = "file:./data/local.db";
  } else if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = resolveDatabaseUrl();
  }
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    process.env.SESSION_SECRET = Array.from(bytes, (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
  }

  resetDbCache();
  await ensureCommissioner();

  const db = getDb();
  const t = schemaTables();

  const samplePlayers = [
    { email: "brother1@example.com", displayName: "Brother One" },
    { email: "brother2@example.com", displayName: "Brother Two" },
  ];

  for (const p of samplePlayers) {
    const email = p.email.toLowerCase();
    const rows = await db.select().from(t.users).where(eq(t.users.email, email));
    if (rows[0]) {
      console.log(`Player exists: ${email}`);
      continue;
    }
    const id = newId();
    const { rawToken, tokenHash, expiresAt } = createSetupToken();
    await db.insert(t.users).values({
      id,
      email,
      displayName: p.displayName,
      role: "player",
      passwordHash: null,
      setupTokenHash: tokenHash,
      setupTokenExpiresAt: expiresAt,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    console.log(`Player ${p.displayName} (${email}) setup: /setup?token=${rawToken}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
