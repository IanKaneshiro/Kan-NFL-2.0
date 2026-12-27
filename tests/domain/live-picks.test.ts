import { describe, expect, it } from "vitest";
import { buildLiveGamePicks } from "@/domain/live-picks";

describe("buildLiveGamePicks", () => {
  const kickoff = new Date("2026-09-10T20:20:00Z");
  const games = [
    {
      id: "g1",
      externalId: "401671700",
      homeTeam: "KC",
      awayTeam: "BAL",
      kickoffAt: kickoff,
    },
  ];
  const users = [
    { id: "u1", displayName: "Zoe", avatarId: "nfl-kc" },
    { id: "u2", displayName: "Alex", avatarId: null },
    { id: "u3", displayName: "Ben", avatarId: "fun-football" },
  ];
  const picks = [
    { gameId: "g1", userId: "u1", pickedTeam: "KC" },
    { gameId: "g1", userId: "u2", pickedTeam: "KC" },
    { gameId: "g1", userId: "u3", pickedTeam: "BAL" },
  ];

  it("hides picker identities before kickoff while keeping counts", () => {
    const before = new Date("2026-09-10T20:19:59Z");
    const map = buildLiveGamePicks(games, picks, users, before);
    const result = map.get("401671700");

    expect(result).toEqual({
      revealed: false,
      awayCount: 1,
      homeCount: 2,
      away: [],
      home: [],
    });
  });

  it("reveals sorted pickers with resolved avatars at and after kickoff", () => {
    const atKickoff = new Date("2026-09-10T20:20:00Z");
    const map = buildLiveGamePicks(games, picks, users, atKickoff);
    const result = map.get("401671700");

    expect(result).toEqual({
      revealed: true,
      awayCount: 1,
      homeCount: 2,
      away: [
        { userId: "u3", displayName: "Ben", avatarId: "fun-football" },
      ],
      home: [
        { userId: "u2", displayName: "Alex", avatarId: "fun-football" },
        { userId: "u1", displayName: "Zoe", avatarId: "nfl-kc" },
      ],
    });
  });

  it("handles games with zero picks", () => {
    const map = buildLiveGamePicks(games, [], users, new Date("2026-09-11T00:00:00Z"));
    expect(map.get("401671700")).toEqual({
      revealed: true,
      awayCount: 0,
      homeCount: 0,
      away: [],
      home: [],
    });
  });
});
