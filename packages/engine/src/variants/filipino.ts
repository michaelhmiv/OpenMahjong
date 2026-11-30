/**
 * Filipino (16-tile) Mahjong ruleset adapter (#117).
 *
 * Manila profile (108 suited tiles and 36 bonus tiles), 16 standing tiles (5 sets + pair),
 * initial flower replacement passes, 0-minimum eligibility, and Filipino bonus
 * hand scoring (Pong-Pong / All-Pungs, Escalera / All-Chows, Concealed, Bunot,
 * Flush, and per-flower bonuses).
 */

import { closedPortion, standardShapes } from "./shapes.js";
import {
  chineseCallContext,
  chineseInventory,
  chinesePublicView,
  chineseTurnContext,
} from "./primitives.js";
import type {
  VariantAdapter,
  VariantPattern,
  VariantScore,
  VariantScoreInput,
} from "./types.js";

export function filipinoPayments(
  units: number,
  context: { winner: number; payer: number; selfDraw: boolean; dealer: number },
): { seat: number; amount: number }[] {
  const base = 10 + Math.max(0, units) * 10;
  return [0, 1, 2, 3]
    .filter((seat) => seat !== context.winner && (context.selfDraw || seat === context.payer))
    .map((seat) => ({
      seat,
      amount: context.selfDraw ? base * 2 : base,
    }));
}

export function scoreFilipino(input: VariantScoreInput): VariantScore {
  const concealed = closedPortion(input.counts, input.melds, 5);
  if (input.counts.slice(27).some(Boolean))
    return { units: 0, qualifyingUnits: 0, patterns: [], eligible: false };
  if (!concealed[input.winningTile]) {
    throw new Error("Winning tile must be in the standing hand");
  }
  const shapes = standardShapes(input.counts, input.melds, 5);
  const sevenPairs = !input.melds.length && concealed.some((n, type) => {
    for (const group of [n >= 3 ? [type, type, type] : [],
      type % 9 <= 6 ? [type, type + 1, type + 2] : []]) {
      if (!group.length) continue;
      const rest = [...concealed];
      group.forEach((tile) => rest[tile]!--);
      if (rest.every((copies) => copies >= 0 && copies % 2 === 0)
          && rest.reduce((sum, copies) => sum + copies, 0) === 14) return true;
    }
    return false;
  });
  if (!shapes.length && !sevenPairs) {
    return { units: 0, qualifyingUnits: 0, patterns: [], eligible: false };
  }

  let best: VariantPattern[] = sevenPairs ? [
    { id: "ph-win", name: "Mahjong (16-tile)", units: 1 },
    { id: "ph-seven-pairs", name: "Siete pares", units: 3 },
    { id: "ph-concealed", name: "Concealed hand", units: 2 },
    ...input.flowers.map(() => ({ id: "ph-flower", name: "Bonus tile", units: 1 })),
  ] : [];
  for (const shape of shapes) {
    const found: VariantPattern[] = [{ id: "ph-win", name: "Mahjong (16-tile)", units: 1 }];
    const add = (id: string, name: string, units: number) =>
      found.push({ id: `ph-${id}`, name, units });

    const pungs = shape.groups.filter((g) => g.kind !== "sequence");
    const suits = new Set(
      input.counts.flatMap((n, t) => (n && t < 27 ? [Math.floor(t / 9)] : [])),
    );

    if (input.selfDraw) add("bunot", "Self-draw (Bunot)", 1);
    if (input.melds.every((m) => m.kind === "ankan")) add("concealed", "Concealed hand", 2);
    if (pungs.length === 5) add("all-pungs", "All pungs", 3);
    else if (pungs.length === 0) add("all-chows", "All sequences", 2);

    if (suits.size === 1) add("full-flush", "Full flush", 6);

    if (input.replacement) add("replacement", "Replacement tile win", 1);
    if (input.robbingQuad) add("robbing-quad", "Robbing a kong", 1);
    if (input.lastWall) add("last-tile", "Last tile win", 1);
    if (input.flowers.length > 0) {
      add("flowers", "Flowers & Seasons", input.flowers.length);
    }

    if (
      found.reduce((s, p) => s + p.units, 0) >
      best.reduce((s, p) => s + p.units, 0)
    ) {
      best = found;
    }
  }

  const units = best.reduce((s, p) => s + p.units, 0);
  return {
    units,
    qualifyingUnits: units,
    patterns: best,
    eligible: true,
  };
}

export const FILIPINO: VariantAdapter = {
  variant: "filipino",
  profileId: "openmahjong-filipino-16",
  version: 1,
  standingTiles: 16,
  sets: 5,
  startingScore: 1000,
  reserve: 16,
  concealedQuadsFaceDown: false,
  initialFlowerPasses: true,
  isBonusTile: (type) => type >= 27,
  replacementBonus: (kind) => kind === "quad" || kind === "flower",
  inventory: chineseInventory,
  score: scoreFilipino,
  payments: (score, context) => filipinoPayments(score.units, context),
  progression: (winner, dealer, repeats) => ({
    repeat: winner === dealer,
    repeats: winner === dealer ? repeats + 1 : 0,
  }),
  publicView(state, seat) {
    return chinesePublicView(this, state, seat);
  },
  turnContext: chineseTurnContext,
  callContext: chineseCallContext,
};
