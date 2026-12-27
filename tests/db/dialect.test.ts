import { describe, expect, it } from "vitest";
import {
  isSqliteUrl,
  postgresClientOptions,
  postgresSslOption,
  resolveDatabaseUrl,
  sqliteFilePath,
} from "@/db/dialect";

describe("dialect", () => {
  it("detects sqlite file urls", () => {
    expect(isSqliteUrl("file:./data/local.db")).toBe(true);
    expect(isSqliteUrl("sqlite:./data/local.db")).toBe(true);
    expect(isSqliteUrl("postgresql://localhost/db")).toBe(false);
  });

  it("resolves sqlite path", () => {
    expect(sqliteFilePath("file:./data/local.db")).toBe("./data/local.db");
  });

  it("prefers DATABASE_URL over KAN_NFL_DATABASE_URL", () => {
    expect(
      resolveDatabaseUrl({
        DATABASE_URL: "postgresql://render-internal/db",
        KAN_NFL_DATABASE_URL: "postgresql://external.example/db",
      }),
    ).toBe("postgresql://render-internal/db");
  });

  it("reads KAN_NFL_DATABASE_URL when DATABASE_URL is unset", () => {
    expect(
      resolveDatabaseUrl({
        KAN_NFL_DATABASE_URL:
          "postgresql://kan:pw@dpg-example.oregon-postgres.render.com/kan_nfl",
      }),
    ).toBe(
      "postgresql://kan:pw@dpg-example.oregon-postgres.render.com/kan_nfl",
    );
  });

  it("defaults to local sqlite when unpublished and unset", () => {
    expect(resolveDatabaseUrl({})).toBe("file:./data/local.db");
  });

  it("refuses sqlite fallback on a published host", () => {
    expect(() => resolveDatabaseUrl({ CURSOR_APP_ID: "app_123" })).toThrow(
      /KAN_NFL_DATABASE_URL/,
    );
  });

  it("requires SSL for Render external hostnames", () => {
    expect(
      postgresSslOption(
        "postgresql://kan:pw@dpg-example.oregon-postgres.render.com/kan_nfl",
      ),
    ).toBe("require");
    expect(
      postgresClientOptions(
        "postgres://kan:pw@dpg-example.oregon-postgres.render.com/kan_nfl",
        10,
      ),
    ).toEqual({ max: 10, ssl: "require" });
  });

  it("leaves SSL to the URL when sslmode is already set", () => {
    expect(
      postgresSslOption(
        "postgresql://kan:pw@dpg-example.oregon-postgres.render.com/kan_nfl?sslmode=require",
      ),
    ).toBeUndefined();
  });

  it("does not force SSL for localhost or Render internal hosts", () => {
    expect(postgresSslOption("postgresql://kan:pw@localhost/kan_nfl")).toBeUndefined();
    expect(postgresSslOption("postgresql://kan:pw@dpg-example-a/kan_nfl")).toBeUndefined();
  });
});
