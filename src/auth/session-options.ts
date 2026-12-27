import type { SessionOptions } from "iron-session";

export type SessionData = {
  isLoggedIn: boolean;
  userId?: string;
  role?: "player" | "commissioner";
  email?: string;
};

/** Dashboard session lifetime (90 days). */
export const SESSION_TTL_SEC = 60 * 60 * 24 * 90;

const globalForSession = globalThis as unknown as {
  kanNflSessionSecret?: string;
};

function sessionPassword(): string {
  const password = process.env.SESSION_SECRET?.trim() ?? "";
  if (password.length >= 32) return password;
  // Published hosts bind SESSION_SECRET. This VM never receives that value, so
  // local preview uses a process-lifetime random secret instead of a fixed one.
  if ((process.env.CURSOR_APP_ID?.trim() ?? "") !== "") {
    throw new Error("SESSION_SECRET must be set and at least 32 characters");
  }
  if (!globalForSession.kanNflSessionSecret) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    globalForSession.kanNflSessionSecret = Array.from(bytes, (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
  }
  return globalForSession.kanNflSessionSecret;
}

export function sessionOptions(): SessionOptions {
  const password = sessionPassword();
  return {
    cookieName: "kan_nfl_session",
    password,
    ttl: SESSION_TTL_SEC,
    cookieOptions: {
      secure: process.env.NODE_ENV === "production",
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SEC,
    },
  };
}
