import { describe, expect, it } from "vitest";
import {
  DEFAULT_HOUSE_RULES,
  Game,
  hasHouseRuleOverrides,
  normalizeHouseRules,
  type Policy,
} from "../src/index.js";

const greedyChiPolicy: Policy = {
  turn(view, ctx) {
    if (ctx.canTsumo) return { type: "tsumo" };
    return { type: "discard", tileId: (ctx.drawnTile ?? view.hand[0])!.id };
  },
  call(_view, ctx) {
    if (ctx.canRon) return { type: "ron" };
    if (ctx.chiOptions.length > 0) return { type: "chi", tileIds: ctx.chiOptions[0]! };
    return { type: "pass" };
  },
};

describe("house-rule overrides (#119)", () => {
  it("normalizes and detects house-rule overrides safely", () => {
    expect(normalizeHouseRules(undefined)).toEqual(DEFAULT_HOUSE_RULES);
    expect(normalizeHouseRules({ maxChows: -1, tableScoreLimit: 500 })).toEqual(DEFAULT_HOUSE_RULES);
    expect(hasHouseRuleOverrides(DEFAULT_HOUSE_RULES)).toBe(false);
    expect(hasHouseRuleOverrides({ maxChows: 1 })).toBe(true);
    expect(hasHouseRuleOverrides({ tableScoreLimit: 8000 })).toBe(true);
    expect(hasHouseRuleOverrides({ allowFourthTilePickup: false })).toBe(true);
    expect(hasHouseRuleOverrides({ randomizeSeatWinds: true })).toBe(true);
  });

  it("enforces maxChows: 0 and maxChows: 1 per hand", () => {
    const zero = new Game({
      seed: "house-max-chows-0",
      length: "east",
      policies: greedyChiPolicy,
      houseRules: { maxChows: 0 },
    }).run();
    const zeroChis = zero.events.filter((e) => e.type === "call" && e["kind"] === "chi");
    expect(zeroChis.length).toBe(0);

    const one = new Game({
      seed: "house-max-chows-1",
      length: "east",
      policies: greedyChiPolicy,
      houseRules: { maxChows: 1 },
    }).run();
    let perSeatChis = [0, 0, 0, 0];
    for (const ev of one.events) {
      if (ev.type === "hand-start") perSeatChis = [0, 0, 0, 0];
      if (ev.type === "call" && ev["kind"] === "chi") {
        const seat = ev["seat"] as number;
        perSeatChis[seat]!++;
        expect(perSeatChis[seat]!).toBeLessThanOrEqual(1);
      }
    }
  });

  it("caps win payouts with tableScoreLimit while conserving 100,000 points", () => {
    const cap = 2000;
    const result = new Game({
      seed: "house-score-cap",
      length: "east",
      policies: greedyChiPolicy,
      houseRules: { tableScoreLimit: cap },
    }).run();
    expect(result.scores.reduce((a, b) => a + b, 0)).toBe(100_000);
    for (const ev of result.events) {
      if (ev.type === "win") {
        const payments = ev["payments"] as { seat: number; amount: number }[];
        const total = payments.reduce((sum, p) => sum + p.amount, 0);
        expect(total).toBeLessThanOrEqual(cap);
      }
    }
  });

  it("supports allowFourthTilePickup: false and deterministic randomizeSeatWinds", () => {
    const noFourth = new Game({
      seed: "house-no-fourth",
      length: "east",
      policies: greedyChiPolicy,
      houseRules: { allowFourthTilePickup: false },
    }).run();
    expect(noFourth.scores.reduce((a, b) => a + b, 0)).toBe(100_000);

    const rand1 = new Game({
      seed: "house-rand-winds-42",
      length: "east",
      policies: greedyChiPolicy,
      houseRules: { randomizeSeatWinds: true },
    }).run();
    const rand2 = new Game({
      seed: "house-rand-winds-42",
      length: "east",
      policies: greedyChiPolicy,
      houseRules: { randomizeSeatWinds: true },
    }).run();
    expect(rand1.scores).toEqual(rand2.scores);
    const firstHand1 = rand1.events.find((e) => e.type === "hand-start");
    const firstHand2 = rand2.events.find((e) => e.type === "hand-start");
    expect(firstHand1?.["dealer"]).toBe(firstHand2?.["dealer"]);
  });
});
