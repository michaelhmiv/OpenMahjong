import { describe, expect, it } from "vitest";
import { AmericanOnlineMatch, newAmericanJournal } from "../src/online/american-match.js";

describe("online American table", () => {
  it("restores a pending Charleston without exposing any other racks or the game seed", () => {
    const journal = newAmericanJournal();
    const game = new AmericanOnlineMatch(journal);
    game.advance(new Set([1, 2, 3]), 0, 25000);
    const view = game.view(0, true);
    expect(view.canAct).toBe(true);
    expect(view.players.every((player) => !("rack" in player))).toBe(true);
    expect(JSON.stringify(view)).not.toContain(journal.seed);
    const restored = new AmericanOnlineMatch(JSON.parse(JSON.stringify(journal)));
    const ids = restored.view(0, true).rack.filter((tile) => tile.type !== 35).slice(0, 3).map((tile) => tile.id);
    expect(restored.accept(0, { type: "tiles", ids })).toBe(true);
    restored.advance(new Set([1, 2, 3]), 1, 25000);
    expect(restored.view(0, true).charleston).toBe("first-across");
    const replay = new AmericanOnlineMatch(restored.journal);
    expect(replay.view(0, true)).toEqual(restored.view(0, true));
  });

  it("finishes a complete bot table and reconstructs all public results", () => {
    const journal = newAmericanJournal();
    const match = new AmericanOnlineMatch(journal);
    match.advance(new Set([0, 1, 2, 3]), 0, null);
    expect(match.game.phase).toBe("finished");
    expect(journal.steps.length).toBeGreaterThan(20);
    expect(new AmericanOnlineMatch(journal).view(3, true)).toEqual(match.view(3, true));
  });
});
