/**
 * British (Western Classical) Mahjong ruleset adapter (#117).
 *
 * 144 tiles (136 standard + 8 flowers/seasons), 13 standing tiles (4 sets + pair),
 * classical base-point + doubling scoring capped at the 1,000-point British limit,
 * plus Western special hands (Knitting, Thirteen Unique Wonders, Gates of Heaven).
 */

import { isTerminalOrHonor } from "../tiles.js";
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
  VariantSeatState,
} from "./types.js";

export const BRITISH_LIMIT_POINTS = 1000;

/**
 * Knitting (British special hand): 7 matching-rank pairs across two suits,
 * all concealed (e.g., 1m1p, 2m2p, ..., or repeated rank pairs across two suits).
 */
export function isBritishKnitting(
  counts: readonly number[],
  meldCount: number,
): boolean {
  if (meldCount > 0) return false;
  // No honors allowed.
  for (let t = 27; t < 34; t++) if (counts[t]! > 0) return false;
  const suitTotals = [0, 1, 2].map((s) =>
    counts.slice(s * 9, s * 9 + 9).reduce((a, b) => a + b, 0),
  );
  const usedSuits = [0, 1, 2].filter((s) => suitTotals[s]! > 0);
  if (usedSuits.length !== 2) return false;
  const [s1, s2] = usedSuits as [number, number];
  let pairs = 0;
  for (let r = 0; r < 9; r++) {
    const c1 = counts[s1 * 9 + r]!;
    const c2 = counts[s2 * 9 + r]!;
    if (c1 !== c2) return false;
    pairs += c1;
  }
  return pairs === 7;
}

export function isBritishTripleKnitting(counts: readonly number[]): boolean {
  if (counts.slice(27).some(Boolean)) return false;
  for (let rank = 0; rank < 9; rank++) {
    for (let missingSuit = 0; missingSuit < 3; missingSuit++) {
      const remaining = counts.slice();
      for (let suit = 0; suit < 3; suit++) if (suit !== missingSuit) remaining[suit * 9 + rank]!--;
      let groups = 0;
      for (let r = 0; r < 9; r++) {
        const n = remaining[r]!;
        if (n < 0 || remaining[9 + r] !== n || remaining[18 + r] !== n) break;
        groups += n;
        if (r === 8 && groups === 4) return true;
      }
    }
  }
  return false;
}

function britishLoserScore(seat: VariantSeatState, seatWind: number, roundWind: number): number {
  let base = seat.flowers.length * 4;
  let doubles = seat.flowers.filter((tile) => (tile.type - 34) % 4 === seatWind - 27).length;
  for (const start of [34, 38]) {
    if ([0, 1, 2, 3].every((n) => seat.flowers.some((t) => t.type === start + n))) doubles += 3;
  }
  const addSet = (type: number, size: number, concealed: boolean) => {
    base += 2 * (isTerminalOrHonor(type) ? 2 : 1) * (size === 4 ? 4 : 1) * (concealed ? 2 : 1);
    if (type >= 31) doubles++;
    if (type === seatWind) doubles++;
    if (type === roundWind) doubles++;
  };
  for (const meld of seat.melds) {
    if (meld.kind !== "chi") addSet(meld.tiles[0]!.type, meld.tiles.length, meld.kind === "ankan");
  }
  const counts = new Array<number>(34).fill(0);
  for (const tile of seat.tiles) counts[tile.type]!++;
  counts.forEach((n, type) => {
    if (n >= 3) addSet(type, n, true);
    else if (n === 2 && (type >= 31 || type === seatWind || type === roundWind)) base += 2;
  });
  return Math.min(BRITISH_LIMIT_POINTS, base * 2 ** doubles);
}

export function britishPayments(
  points: number,
  context: {
    winner: number;
    payer: number;
    selfDraw: boolean;
    dealer: number;
  },
): { seat: number; amount: number }[] {
  const capped = Math.min(Math.max(0, Math.round(points)), BRITISH_LIMIT_POINTS);
  return [0, 1, 2, 3]
    .filter((seat) => seat !== context.winner)
    .map((seat) => {
      const eastMultiplier =
        context.winner === context.dealer || seat === context.dealer ? 2 : 1;
      return { seat, amount: capped * eastMultiplier };
    });
}

export function scoreBritish(input: VariantScoreInput): VariantScore {
  const c = closedPortion(input.counts, input.melds, 4);
  if (!c[input.winningTile]) {
    throw new Error("Winning tile must be concealed before the win");
  }
  const shapes = input.melds.filter((meld) => meld.kind === "chi").length > 1
    ? [] : standardShapes(input.counts, input.melds, 4);
  const orphans = !input.melds.length && isOrphans(input.counts);
  const tripleKnitting = !input.melds.length && isBritishTripleKnitting(input.counts);
  const knitting = isBritishKnitting(input.counts, input.melds.length) || tripleKnitting;

  if (!shapes.length && !orphans && !knitting) {
    return { units: 0, qualifyingUnits: 0, patterns: [], eligible: false };
  }

  if (orphans) {
    const patterns: VariantPattern[] = [
      { id: "br-thirteen-wonders", name: "Thirteen Unique Wonders", units: BRITISH_LIMIT_POINTS },
    ];
    return {
      units: BRITISH_LIMIT_POINTS,
      qualifyingUnits: BRITISH_LIMIT_POINTS,
      patterns,
      eligible: true,
    };
  }

  if (knitting && !shapes.length) {
    const halfLimit = 500;
    const patterns: VariantPattern[] = [
      { id: tripleKnitting ? "br-triple-knitting" : "br-knitting", name: tripleKnitting ? "Triple Knitting" : "Knitting", units: halfLimit },
    ];
    return {
      units: halfLimit,
      qualifyingUnits: halfLimit,
      patterns,
      eligible: true,
    };
  }

  let bestTotal = 0;
  let bestPatterns: VariantPattern[] = [];

  for (const shape of shapes) {
    let base = 20; // Going Mahjong
    let doubles = 0;
    const patterns: VariantPattern[] = [
      { id: "br-mahjong", name: "Mahjong", units: 20 },
    ];

    if (input.selfDraw) {
      base += 2;
      patterns.push({ id: "br-self-draw", name: "Self-draw", units: 2 });
    }

    const groups = shape.groups;
    const triplets = groups.filter((g) => g.kind !== "sequence");
    for (const g of triplets) {
      const major = isTerminalOrHonor(g.type);
      const isQuad = g.kind === "quad";
      const pts = isQuad
        ? (g.closed ? (major ? 32 : 16) : (major ? 16 : 8))
        : (g.closed ? (major ? 8 : 4) : (major ? 4 : 2));
      base += pts;
      if (g.type >= 31) {
        doubles++;
        patterns.push({ id: `br-dragon-${g.type}`, name: "Dragon set", units: 1 });
      }
      if (g.type === input.seatWind) {
        doubles++;
        patterns.push({ id: "br-seat-wind", name: "Own wind set", units: 1 });
      }
      if (g.type === input.roundWind) {
        doubles++;
        patterns.push({ id: "br-round-wind", name: "Prevailing wind set", units: 1 });
      }
    }

    if (
      shape.pair >= 31 ||
      shape.pair === input.seatWind ||
      shape.pair === input.roundWind
    ) {
      base += 2;
    }

    // Flowers / seasons: +4 base each, +1 double for own seat, +3 doubles for bouquet.
    const seat = input.seatWind - 27;
    if (input.flowers.length > 0) {
      base += input.flowers.length * 4;
      for (const f of input.flowers) {
        if ((f - 34) % 4 === seat) doubles++;
      }
      for (const b of [34, 38]) {
        if ([0, 1, 2, 3].every((n) => input.flowers.includes(b + n))) {
          doubles += 3;
          patterns.push({ id: `br-bouquet-${b}`, name: "Flower/Season bouquet", units: 3 });
        }
      }
    }

    const suits = new Set(
      input.counts.flatMap((n, t) => (n && t < 27 ? [Math.floor(t / 9)] : [])),
    );
    const honors = input.counts.slice(27).some((n) => n > 0);
    if (triplets.length === 4) {
      doubles++;
      patterns.push({ id: "br-all-pungs", name: "All pungs", units: 1 });
    }
    if (suits.size === 0) {
      doubles += 6;
      patterns.push({ id: "br-all-honors", name: "All Honors", units: BRITISH_LIMIT_POINTS });
    } else if (suits.size === 1 && !honors) {
      const suit = [...suits][0]!;
      const gates =
        !input.melds.length &&
        [0, 1, 2, 3, 4, 5, 6, 7, 8].every(
          (r) => input.counts[9 * suit + r]! >= (r === 0 || r === 8 ? 3 : 1),
        );
      if (gates) {
        doubles += 8;
        patterns.push({ id: "br-gates-of-heaven", name: "Gates of Heaven", units: BRITISH_LIMIT_POINTS });
      } else {
        doubles += 3;
        patterns.push({ id: "br-clean-hand", name: "Pure one suit", units: 3 });
      }
    } else if (suits.size === 1) {
      doubles += 1;
      patterns.push({ id: "br-one-suit-honors", name: "One suit and honors", units: 1 });
    }

    if (input.replacement || input.robbingQuad || input.lastWall) {
      doubles += 1;
      patterns.push({ id: "br-bonus-win", name: "Circumstance double", units: 1 });
    }

    const total = Math.min(BRITISH_LIMIT_POINTS, base * 2 ** Math.min(doubles, 10));
    if (total > bestTotal) {
      bestTotal = total;
      bestPatterns = patterns;
    }
  }

  return {
    units: bestTotal,
    qualifyingUnits: bestTotal,
    patterns: bestPatterns,
    eligible: bestTotal > 0,
  };
}

export const BRITISH: VariantAdapter = {
  variant: "british",
  profileId: "openmahjong-british-classical",
  version: 1,
  standingTiles: 13,
  sets: 4,
  startingScore: 2000,
  reserve: 16,
  concealedQuadsFaceDown: false,
  replacementBonus: (kind) => kind === "quad",
  inventory: chineseInventory,
  score: scoreBritish,
  payments: (score, context) => britishPayments(score.units, context),
  progression: (winner, dealer, repeats) => ({
    repeat: winner === dealer,
    repeats: winner === dealer ? repeats + 1 : 0,
  }),
  publicView(state, seat) {
    return chinesePublicView(this, state, seat);
  },
  turnContext: chineseTurnContext,
  loserScore: britishLoserScore,
  callContext(state, seat, from, tile, stage, canWin) {
    const context = chineseCallContext(state, seat, from, tile, stage, canWin);
    return state.players[seat]!.melds.some((meld) => meld.kind === "chi")
      ? { ...context, chiOptions: [] }
      : context;
  },
};
