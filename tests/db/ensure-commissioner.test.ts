import { beforeAll, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { unlinkSync } from "node:fs";
import { eq } from "drizzle-orm";
import { getDb, resetDbCache, schemaTables } from "@/db";
import { ensureCommissioner } from "@/db/ensure-commissioner";
import { newId } from "@/domain/ids";
import { verifyPassword } from "@/auth/password";

const DB = "file:./data/test-ensure-commissioner.db";
const SEED_PASSWORD = "local-seed-password-for-tests";

describe("ensureCommissioner", () => {
  beforeAll(() => {
    process.env.DATABASE_URL = DB;
    process.env.SESSION_SECRET =
      "test-session-secret-at-least-32-characters";
    delete process.env.SEED_COMMISSIONER_EMAIL;
    delete process.env.SEED_RESET_COMMISSIONER_PASSWORD;
    process.env.SEED_COMMISSIONER_PASSWORD = SEED_PASSWORD;
    try {
      unlinkSync("./data/test-ensure-commissioner.db");
    } catch {
      /* ok */
    }
    resetDbCache();
    execSync("npx tsx scripts/apply-schema.ts", {
      env: { ...process.env, DATABASE_URL: DB },
      stdio: "inherit",
    });
    resetDbCache();
  });

  it("creates the seed commissioner when missing", async () => {
    await ensureCommissioner();
    const db = getDb();
    const t = schemaTables();
    const rows = await db
      .select()
      .from(t.users)
      .where(eq(t.users.email, "iandkaneshiro@gmail.com"));
    expect(rows[0]?.role).toBe("commissioner");
    expect(await verifyPassword(SEED_PASSWORD, rows[0]!.passwordHash!)).toBe(
      true,
    );
  });

  it("moves commissioner@example.com to the seed email without resetting the password", async () => {
    const { hashPassword } = await import("@/auth/password");
    const db = getDb();
    const t = schemaTables();
    await db.delete(t.syncRuns);
    await db.delete(t.users);
    const existingHash = await hashPassword("kept-legacy-password");
    await db.insert(t.users).values({
      id: newId(),
      email: "commissioner@example.com",
      displayName: "Commissioner",
      role: "commissioner",
      passwordHash: existingHash,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await ensureCommissioner();
    const old = await db
      .select()
      .from(t.users)
      .where(eq(t.users.email, "commissioner@example.com"));
    expect(old).toHaveLength(0);
    const moved = await db
      .select()
      .from(t.users)
      .where(eq(t.users.email, "iandkaneshiro@gmail.com"));
    expect(moved).toHaveLength(1);
    expect(
      await verifyPassword("kept-legacy-password", moved[0]!.passwordHash!),
    ).toBe(true);
  });

  it("does not overwrite an existing password hash", async () => {
    const { hashPassword } = await import("@/auth/password");
    const db = getDb();
    const t = schemaTables();
    await ensureCommissioner();
    const hashed = await hashPassword("my-real-password");
    await db
      .update(t.users)
      .set({ passwordHash: hashed })
      .where(eq(t.users.email, "iandkaneshiro@gmail.com"));
    process.env.SEED_RESET_COMMISSIONER_PASSWORD = "true";
    await ensureCommissioner();
    const rows = await db
      .select()
      .from(t.users)
      .where(eq(t.users.email, "iandkaneshiro@gmail.com"));
    expect(await verifyPassword("my-real-password", rows[0]!.passwordHash!)).toBe(
      true,
    );
    delete process.env.SEED_RESET_COMMISSIONER_PASSWORD;
  });

  it("does not invent a password when SEED_COMMISSIONER_PASSWORD is unset", async () => {
    const db = getDb();
    const t = schemaTables();
    await db.delete(t.users);
    delete process.env.SEED_COMMISSIONER_PASSWORD;
    await ensureCommissioner();
    const rows = await db
      .select()
      .from(t.users)
      .where(eq(t.users.email, "iandkaneshiro@gmail.com"));
    expect(rows[0]?.role).toBe("commissioner");
    expect(rows[0]?.passwordHash).toBeNull();
    process.env.SEED_COMMISSIONER_PASSWORD = SEED_PASSWORD;
  });
});
