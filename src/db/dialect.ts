/**
 * Local SQLite URLs:
 *   file:./data/local.db
 *   file:/abs/path/local.db
 *   sqlite:./data/local.db
 *
 * Everything else (postgres://, postgresql://) is Postgres (prod).
 *
 * Render sets DATABASE_URL. Grok Build cannot bind that reserved name, so the
 * published app also reads KAN_NFL_DATABASE_URL (Render External Database URL).
 */

const LOCAL_SQLITE_URL = "file:./data/local.db";

export function resolveDatabaseUrl(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const primary = env.DATABASE_URL?.trim() ?? "";
  if (primary) return primary;
  const hosted = env.KAN_NFL_DATABASE_URL?.trim() ?? "";
  if (hosted) return hosted;
  // Published hosts set CURSOR_APP_ID. Disk there is ephemeral, so refuse SQLite.
  if ((env.CURSOR_APP_ID?.trim() ?? "") !== "") {
    throw new Error(
      "KAN_NFL_DATABASE_URL is not set: paste the Render External Database URL",
    );
  }
  return LOCAL_SQLITE_URL;
}

export function isSqliteUrl(
  url: string | undefined = resolveDatabaseUrl(),
): boolean {
  if (!url) return false;
  const u = url.trim().toLowerCase();
  return u.startsWith("file:") || u.startsWith("sqlite:");
}

/** Resolve file path for libsql from DATABASE_URL. */
export function sqliteFilePath(url: string = resolveDatabaseUrl()): string {
  let raw = url.trim();
  if (raw.toLowerCase().startsWith("sqlite:")) {
    raw = "file:" + raw.slice("sqlite:".length);
  }
  if (!raw.toLowerCase().startsWith("file:")) {
    throw new Error(`Not a SQLite DATABASE_URL: ${url}`);
  }
  let path = raw.slice("file:".length);
  if (path.startsWith("///")) {
    path = path.slice(2);
  } else if (path.startsWith("//")) {
    path = path.replace(/^\/\/[^/]*/, "") || path.slice(2);
  }
  return path;
}

export function normalizeDatabaseUrl(url: string): string {
  return url.replace(/^postgres:\/\//, "postgresql://");
}

/**
 * Render internal URLs use a hostname with no dots and do not need SSL.
 * External URLs (FQDN, e.g. *.render.com) require SSL. If the URL already
 * sets sslmode/ssl, leave it to postgres.js.
 */
export function postgresSslOption(
  url: string,
): "require" | undefined {
  const normalized = normalizeDatabaseUrl(url.trim());
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return undefined;
  }
  if (parsed.searchParams.has("sslmode") || parsed.searchParams.has("ssl")) {
    return undefined;
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "[::1]" ||
    !host.includes(".")
  ) {
    return undefined;
  }
  return "require";
}

export function postgresClientOptions(
  url: string,
  max: number,
): { max: number; ssl?: "require" } {
  const ssl = postgresSslOption(url);
  return ssl ? { max, ssl } : { max };
}
