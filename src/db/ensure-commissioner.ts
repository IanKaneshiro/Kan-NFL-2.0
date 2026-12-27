import { eq } from "drizzle-orm";
import { hashPassword } from "../auth/password";
import { newId } from "../domain/ids";
import { getDb, schemaTables } from "./index";

const LEGACY_COMMISSIONER_EMAIL = "commissioner@example.com";

export function commissionerSeedEmail() {
  return (
    process.env.SEED_COMMISSIONER_EMAIL ?? "iandkaneshiro@gmail.com"
  )
    .trim()
    .toLowerCase();
}

/** Optional bootstrap password. Never fall back to a shipped default. */
export function commissionerSeedPassword(): string | null {
  const password = process.env.SEED_COMMISSIONER_PASSWORD?.trim() ?? "";
  return password.length > 0 ? password : null;
}

async function uniqueDisplayName(
  desired: string,
  email: string,
): Promise<string> {
  const db = getDb();
  const t = schemaTables();
  const rows = await db.select({ name: t.users.displayName }).from(t.users);
  const taken = new Set(rows.map((r) => r.name.toLowerCase()));
  if (!taken.has(desired.toLowerCase())) return desired;
  const fromEmail = email.split("@")[0] || "Commissioner";
  if (!taken.has(fromEmail.toLowerCase())) return fromEmail.slice(0, 32);
  let n = 2;
  while (taken.has(`commish${n}`)) n += 1;
  return `commish${n}`;
}

async function hashSeedPassword(): Promise<string | null> {
  const password = commissionerSeedPassword();
  return password ? hashPassword(password) : null;
}

/** Create the commissioner if missing. Never overwrite an existing password. */
export async function ensureCommissioner() {
  const db = getDb();
  const t = schemaTables();
  const email = commissionerSeedEmail();

  const existing = await db
    .select()
    .from(t.users)
    .where(eq(t.users.email, email));
  const user = existing[0];

  if (!user) {
    const legacy = await db
      .select()
      .from(t.users)
      .where(eq(t.users.email, LEGACY_COMMISSIONER_EMAIL));
    if (legacy[0]) {
      await db
        .update(t.users)
        .set({
          email,
          updatedAt: new Date(),
        })
        .where(eq(t.users.id, legacy[0].id));
      console.log(
        `Moved commissioner ${LEGACY_COMMISSIONER_EMAIL} → ${email}`,
      );
      return;
    }

    await db.insert(t.users).values({
      id: newId(),
      email,
      displayName: await uniqueDisplayName("Commissioner", email),
      role: "commissioner",
      passwordHash: await hashSeedPassword(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    console.log(
      `Created commissioner ${email} (change password at /account)`,
    );
    return;
  }

  if (!user.passwordHash) {
    const passwordHash = await hashSeedPassword();
    if (!passwordHash) return;
    await db
      .update(t.users)
      .set({
        passwordHash,
        updatedAt: new Date(),
      })
      .where(eq(t.users.id, user.id));
    console.log(`Set missing password for ${email}`);
  }
}

let ensured: Promise<void> | undefined;

export function ensureCommissionerOnce() {
  if (!ensured) {
    ensured = ensureCommissioner().catch((e) => {
      ensured = undefined;
      throw e;
    });
  }
  return ensured;
}
