/**
 * Panama Mahjong ruleset adapter (#117).
 *
 * 144 tiles (no Jokers), 13 standing tiles (4 sets + pair), 0-minimum casual
 * scoring, plus a deterministic 1-round Charleston helper (Right → Across → Left).
 */

import type { Tile } from "../tiles.js";
import { closedPortion, isOrphans, standardShapes } from "./shapes.js";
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

export type PanamaCharlestonDirection = "right" | "across" | "left";

export const PANAMA_CHARLESTON_STEPS: readonly PanamaCharlestonDirection[] = [
  "right",
  "across",
  "left",
];

/**
 * Simple deterministic heuristic selecting 3 tiles to pass during Panama's
 * 1-round Charleston (sheds isolated honors/terminals and weak minority suit tiles).
 */
export function pickPanamaPass(hand: readonly Tile[]): readonly [Tile, Tile, Tile] {
  if (hand.length < 3) throw new Error("Panama pass requires at least 3 tiles");
  const counts = new Array<number>(34).fill(0);
  for (const t of hand) if (t.type < 34) counts[t.type]!++;
  const suitCounts = [0, 1, 2].map((s) =>
    counts.slice(s * 9, s * 9 + 9).reduce((a, b) => a + b, 0),
  );
  const scored = hand.map((tile) => {
    let keep = 0;
    const t = tile.type;
    if (t >= 34) {
      keep = 100; // Flowers are never passed.
    } else {
      keep += (counts[t]! - 1) * 6;
      if (t < 27) {
        const suit = Math.floor(t / 9);
        const r = t % 9;
        keep += suitCounts[suit]!;
        if (r > 0 && counts[t - 1]! > 0) keep += 4;
        if (r < 8 && counts[t + 1]! > 0) keep += 4;
      } else if (counts[t]! === 1) {
        keep -= 3;
      }
    }
    return { tile, keep };
  });
  scored.sort((a, b) => a.keep - b.keep || a.tile.type - b.tile.type || a.tile.id - b.tile.id);
  return [scored[0]!.tile, scored[1]!.tile, scored[2]!.tile];
}

/**
 * Execute Panama's 1-round Charleston (Right → Across → Left, 3 tiles per pass,
 * no blind passes, no Jokers) across four 13-tile hands.
 */
export function executePanamaCharleston(
  hands: readonly [readonly Tile[], readonly Tile[], readonly Tile[], readonly Tile[]],
  choosePass: (seat: number, hand: readonly Tile[], step: PanamaCharlestonDirection) => readonly [Tile, Tile, Tile] = (
    _seat,
    hand,
  ) => pickPanamaPass(hand),
): [Tile[], Tile[], Tile[], Tile[]] {
  let current = hands.map((hand) => [...hand]) as [Tile[], Tile[], Tile[], Tile[]];
  for (const step of PANAMA_CHARLESTON_STEPS) {
    const selected = current.map((hand, seat) => choosePass(seat, hand, step).map((tile) => tile.id));
    current = exchangePanamaPass(current, selected, step);
  }
  return current;
}

/** Validate every seat's selection against the current rack before transferring it. */
export function exchangePanamaPass(
  hands: readonly (readonly Tile[])[],
  selections: readonly (readonly number[])[],
  direction: PanamaCharlestonDirection,
): [Tile[], Tile[], Tile[], Tile[]] {
  const removals = selections.map((ids, seat) => {
    const unique = new Set(ids);
    const tiles = hands[seat]!.filter((tile) => unique.has(tile.id));
    if (ids.length !== 3 || unique.size !== 3 || tiles.length !== 3 || tiles.some((tile) => tile.type >= 34))
      throw new Error(`Seat ${seat}: invalid Panama pass`);
    return tiles;
  });
  const offset = { right: 1, across: 2, left: 3 }[direction];
  const rack = (seat: number): Tile[] => {
    const sent = new Set(removals[seat]!.map((tile) => tile.id));
    return [...hands[seat]!.filter((tile) => !sent.has(tile.id)), ...removals[(seat + 4 - offset) % 4]!]
      .sort((a, b) => a.type - b.type || a.id - b.id);
  };
  return [rack(0), rack(1), rack(2), rack(3)];
}

export function panamaPayments(
  units: number,
  context: { winner: number; payer: number; selfDraw: boolean; dealer: number },
): { seat: number; amount: number }[] {
  const base = 10 + Math.max(0, units) * 5;
  return [0, 1, 2, 3]
    .filter((seat) => seat !== context.winner && (context.selfDraw || seat === context.payer))
    .map((seat) => {
      const eastMult = context.winner === context.dealer || seat === context.dealer ? 2 : 1;
      return { seat, amount: base * eastMult };
    });
}

export function scorePanama(input: VariantScoreInput): VariantScore {
  const c = closedPortion(input.counts, input.melds, 4);
  if (!c[input.winningTile]) {
    throw new Error("Winning tile must be concealed before the win");
  }
  const shapes = standardShapes(input.counts, input.melds, 4);
  const orphans = !input.melds.length && isOrphans(input.counts);
  const sevenPairs =
    !input.melds.length &&
    input.counts.reduce((pairs, n) => pairs + (n === 2 ? 1 : n === 4 ? 2 : 0), 0) === 7 &&
    input.counts.every((n) => n === 0 || n === 2 || n === 4);

  if (!shapes.length && !orphans && !sevenPairs) {
    return { units: 0, qualifyingUnits: 0, patterns: [], eligible: false };
  }

  if (orphans) {
    return {
      units: 13,
      qualifyingUnits: 13,
      patterns: [{ id: "pa-thirteen-orphans", name: "Thirteen Orphans", units: 13 }],
      eligible: true,
    };
  }

  let best: VariantPattern[] = [];
  if (sevenPairs) {
    best = [{ id: "pa-seven-pairs", name: "Seven Pairs", units: 4 }];
  }

  for (const shape of shapes) {
    const found: VariantPattern[] = [{ id: "pa-mahjong", name: "Mahjong", units: 1 }];
    const add = (id: string, name: string, units: number) =>
      found.push({ id: `pa-${id}`, name, units });
    const triplets = shape.groups.filter((g) => g.kind !== "sequence");
    const suits = new Set(
      input.counts.flatMap((n, t) => (n && t < 27 ? [Math.floor(t / 9)] : [])),
    );
    const honors = input.counts.slice(27).some((n) => n > 0);
    if (input.melds.every((m) => m.kind === "ankan")) add("concealed", "Concealed hand", 1);
    if (input.selfDraw) add("self-draw", "Self-draw", 1);
    if (triplets.length === 4) add("all-pungs", "All pungs", 3);
    else if (triplets.length === 0) add("all-chows", "All chows", 1);
    if (suits.size === 1 && !honors) add("full-flush", "Full flush", 6);
    else if (suits.size === 1) add("half-flush", "One suit with honors", 3);
    for (const g of triplets) {
      if (g.type >= 31) add(`dragon-${g.type}`, "Dragon set", 1);
      if (g.type === input.seatWind) add("seat-wind", "Seat wind", 1);
      if (g.type === input.roundWind) add("round-wind", "Round wind", 1);
    }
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

export const PANAMA: VariantAdapter = {
  variant: "panama",
  profileId: "openmahjong-panama",
  version: 1,
  standingTiles: 13,
  sets: 4,
  startingScore: 1000,
  reserve: 16,
  concealedQuadsFaceDown: false,
  replacementBonus: (kind) => kind === "quad",
  inventory: chineseInventory,
  score: scorePanama,
  payments: (score, context) => panamaPayments(score.units, context),
  progression: (winner, dealer, repeats) => ({
    repeat: winner === dealer,
    repeats: winner === dealer ? repeats + 1 : 0,
  }),
  publicView(state, seat) {
    return chinesePublicView(this, state, seat);
  },
  turnContext: chineseTurnContext,
  callContext(state, seat, from, tile, stage, canWin) {
    const context = chineseCallContext(state, seat, from, tile, stage, canWin);
    return state.players[seat]!.melds.some((meld) => meld.kind === "chi")
      ? { ...context, chiOptions: [] }
      : context;
  },
};
