import { describe, expect, it } from "vitest";
import {
  AMERICAN_RULESET, AmericanGame, PRACTICE_CARD_VERSION, restoreAmericanGame, validateAmericanReplay,
  type AmericanAction,
} from "@openmahjong/engine";
import { chooseAmericanAction } from "../src/american-policy.js";

describe("American seeded play and replay", () => {
  it("finishes sessions with wins, wall games, exposures and joker exchanges; replays session exactly", () => {
    let wins = 0, losses = 0, draws = 0, exchanges = 0, claims = 0;
    for (let i = 0; i < 8; i++) {
      const seed = `american-seed-${i}`;
      const game = new AmericanGame(seed);
      const decisions: AmericanAction[] = [];
      let view = game.view();
      while (view.phase.kind !== "finished") {
        expect(decisions.length).toBeLessThan(2000);
        const physical = view.wall + view.discards.length + Number(view.liveDiscard !== null) +
          view.players.reduce((sum, player) => sum + player.count + player.exposures.reduce((count, exposure) => count + exposure.tiles.length, 0), 0);
        expect(physical).toBe(152);
        const action: AmericanAction = view.phase.kind === "hand-end" && view.results.length >= 4
          ? { type: "end-session" }
          : chooseAmericanAction(view);
        if (action.type === "exchange") exchanges++;
        if (action.type === "claim") claims++;
        decisions.push(action);
        game.act(action);
        view = game.view();
      }
      expect(view.results).toHaveLength(4);
      expect(new Set(view.results.map(result => result.dealer)).size).toBe(4);
      for (const result of view.results) {
        expect(result.totals.reduce((sum, points) => sum + points, 0)).toBe(0);
        if (!result.win) draws++;
        else if (result.win.winner === 0) wins++;
        else losses++;
      }
      const record = { v: 4, engineVersion: 1, aiVersion: 1, cardVersion: PRACTICE_CARD_VERSION, variant: "american",
        seed, id: seed, humanSeat: 0, length: "east", ruleset: { id: AMERICAN_RULESET, version: 1 }, decisions };
      if (i === 0) {
        const prefix = decisions.slice(0, 5);
        const restored = restoreAmericanGame(validateAmericanReplay({ ...record, decisions: prefix }));
        expect(restored.view().phase.kind).toBe("pass");
        for (const action of decisions.slice(prefix.length)) restored.act(action);
        expect(restored.view()).toEqual(view);
      }
      expect(restoreAmericanGame(validateAmericanReplay(record)).view()).toEqual(view);
      expect(() => validateAmericanReplay({ ...record, cardVersion: 2 })).toThrow();
    }
    expect(wins).toBeGreaterThan(0);
    expect(losses).toBeGreaterThan(0);
    expect(draws).toBeGreaterThan(0);
    expect(exchanges).toBeGreaterThan(0);
    expect(claims).toBeGreaterThan(0);
  });
});
