import { describe, expect, it } from "vitest";
import {
  BRITISH_LIMIT_POINTS,
  VariantGame,
  britishPayments,
  executePanamaCharleston,
  filipinoPayments,
  isBritishKnitting,
  panamaPayments,
  scoreBritish,
  scoreFilipino,
  scorePanama,
  variantAdapter,
  type Tile,
} from "../src/index.js";

function countsFrom(types: readonly number[]): number[] {
  const c = new Array<number>(34).fill(0);
  for (const t of types) c[t]!++;
  return c;
}

function greedyVariantPolicy(game: VariantGame) {
  const it = game.play();
  let next = it.next();
  while (!next.done) {
    const req = next.value;
    if (req.kind === "turn") {
      if (req.context.canTsumo) {
        next = it.next({ type: "tsumo" });
      } else {
        const tileId = req.view.legalDiscardIds[0]!;
        next = it.next({ type: "discard", tileId });
      }
    } else {
      if (req.context.canRon) next = it.next({ type: "ron" });
      else next = it.next({ type: "pass" });
    }
  }
  return next.value;
}

describe("regional ruleset adapters (#117)", () => {
  it("resolves british, panama, and filipino through variantAdapter", () => {
    expect(variantAdapter("british").profileId).toBe("openmahjong-british-classical");
    expect(variantAdapter("panama").profileId).toBe("openmahjong-panama");
    expect(variantAdapter("filipino").profileId).toBe("openmahjong-filipino-16");
    expect(variantAdapter("filipino").standingTiles).toBe(16);
    expect(variantAdapter("filipino").sets).toBe(5);
  });

  it("scores British Western Classical hands including Knitting and 1,000-point limit", () => {
    // Knitting: 7 matching-rank pairs across Man (0..6) and Pin (9..15)
    const knittingCounts = countsFrom([0, 1, 2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 14, 15]);
    expect(isBritishKnitting(knittingCounts, 0)).toBe(true);
    const knScore = scoreBritish({
      counts: knittingCounts,
      melds: [],
      winningTile: 15,
      selfDraw: true,
      seatWind: 27,
      roundWind: 27,
      flowers: [],
      replacement: false,
      robbingQuad: false,
      lastWall: false,
      initial: false,
      lastCopy: false,
    });
    expect(knScore.eligible).toBe(true);
    expect(knScore.units).toBe(500);

    // East doubles on payments, capped at BRITISH_LIMIT_POINTS
    const pays = britishPayments(1500, { winner: 0, payer: 1, selfDraw: true, dealer: 0 });
    expect(pays.every((p) => p.amount === BRITISH_LIMIT_POINTS * 2)).toBe(true);
  });

  it("executes Panama's 1-round Charleston conserving all 52 dealt tiles", () => {
    const inv = variantAdapter("panama").inventory().slice(0, 52);
    const dealt: [Tile[], Tile[], Tile[], Tile[]] = [
      inv.slice(0, 13),
      inv.slice(13, 26),
      inv.slice(26, 39),
      inv.slice(39, 52),
    ];
    const after1 = executePanamaCharleston(dealt);
    const after2 = executePanamaCharleston(dealt);
    expect(after1.map((h) => h.map((t) => t.id))).toEqual(
      after2.map((h) => h.map((t) => t.id)),
    );
    expect(after1.every((h) => h.length === 13)).toBe(true);
    const allIds = after1.flat().map((t) => t.id).sort((a, b) => a - b);
    expect(allIds).toEqual(inv.map((t) => t.id).sort((a, b) => a - b));

    const score = scorePanama({
      counts: countsFrom([0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 31, 31]),
      melds: [],
      winningTile: 31,
      selfDraw: true,
      seatWind: 27,
      roundWind: 27,
      flowers: [34],
      replacement: false,
      robbingQuad: false,
      lastWall: false,
      initial: false,
      lastCopy: false,
    });
    expect(score.eligible).toBe(true);
    expect(panamaPayments(score.units, { winner: 0, payer: 1, selfDraw: true, dealer: 0 }).length).toBe(3);
  });

  it("scores Filipino 16-tile (5-meld + pair) hands and computes payouts", () => {
    const counts = countsFrom([
      0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 18, 19, 20, 22, 22,
    ]);
    const score = scoreFilipino({
      counts,
      melds: [],
      winningTile: 22,
      selfDraw: true,
      seatWind: 27,
      roundWind: 27,
      flowers: [34, 38],
      replacement: false,
      robbingQuad: false,
      lastWall: false,
      initial: false,
      lastCopy: false,
    });
    expect(score.eligible).toBe(true);
    expect(score.units).toBeGreaterThanOrEqual(5);
    const pays = filipinoPayments(score.units, { winner: 1, payer: 2, selfDraw: false, dealer: 0 });
    expect(pays).toEqual([{ seat: 2, amount: 10 + score.units * 10 }]);
  });

  it("completes legal zero-sum East matches for british, panama, and filipino", () => {
    for (const variant of ["british", "panama", "filipino"] as const) {
      const adapter = variantAdapter(variant);
      const game = new VariantGame({
        seed: `regional-soak-${variant}`,
        variant,
        length: "east",
      });
      const result = greedyVariantPolicy(game);
      expect(result.scores.reduce((a, b) => a + b, 0)).toBe(adapter.startingScore * 4);
      expect(result.handsPlayed).toBeGreaterThan(0);
    }
  });
});
