/**
 * Deterministic, PlayerView-only American Mahjong bot policy (#116).
 *
 * Operates strictly on public table state (`AmericanPlayerView`) — no wall
 * access, no opponent racks, no unseeded randomness — so `hidden-state.test.ts`
 * guarantees hold across all variants.
 */

import {
  AMERICAN_FLOWER_TYPE,
  AMERICAN_JOKER_TYPE,
  AMERICAN_TILE_TYPE_COUNT,
  countAmericanTiles,
  distanceToCompiledHand,
  isAmericanJoker,
  type AmericanCardHand,
  type AmericanExposure,
  type AmericanTile,
  type CompiledHandVariant,
  type JokerSwapOption,
} from "@openmahjong/engine";

export type AmericanBotDifficulty = "beginner" | "medium" | "strong" | "expert";

export interface AmericanPublicSeatView {
  readonly seat: number;
  readonly exposures: readonly AmericanExposure[];
  readonly discards: readonly AmericanTile[];
  readonly rackCount: number;
}

export interface AmericanPlayerView {
  readonly seat: number;
  readonly rack: readonly AmericanTile[];
  readonly exposures: readonly AmericanExposure[];
  readonly players: readonly AmericanPublicSeatView[];
  readonly wallRemaining: number;
  readonly compiledCard: readonly CompiledHandVariant[];
  readonly legalJokerSwaps?: readonly JokerSwapOption[];
}

export type AmericanTurnDecision =
  | { readonly type: "mahjong"; readonly hand: AmericanCardHand }
  | { readonly type: "joker-swap"; readonly swap: JokerSwapOption }
  | { readonly type: "discard"; readonly tileId: number; readonly targetHandId: string | null };

export type AmericanClaimDecision =
  | { readonly type: "mahjong"; readonly hand: AmericanCardHand }
  | { readonly type: "claim"; readonly tileIds: readonly number[]; readonly targetHandId: string }
  | { readonly type: "pass" };

export interface AmericanCharlestonDecision {
  readonly tileIds: readonly number[];
  readonly blindCount: number;
  readonly targetHandId: string | null;
}

export interface AmericanPolicyOptions {
  readonly difficulty?: AmericanBotDifficulty;
}

export interface AmericanBotPolicy {
  readonly difficulty: AmericanBotDifficulty;
  chooseCharlestonPass(
    view: AmericanPlayerView,
    count?: number,
    allowBlind?: boolean,
  ): AmericanCharlestonDecision;
  shouldStopSecondCharleston(view: AmericanPlayerView): boolean;
  chooseCourtesyPassCount(view: AmericanPlayerView): number;
  chooseTurnAction(view: AmericanPlayerView): AmericanTurnDecision;
  chooseClaimAction(
    view: AmericanPlayerView,
    discard: AmericanTile,
    fromSeat: number,
  ): AmericanClaimDecision;
}

interface ScoredVariant {
  readonly variant: CompiledHandVariant;
  readonly tilesAway: number;
  readonly jokersUsed: number;
  readonly score: number;
  readonly feasible: boolean;
}

function visibleAmericanCounts(view: AmericanPlayerView): number[] {
  const counts = new Array<number>(AMERICAN_TILE_TYPE_COUNT).fill(0);
  for (const t of view.rack) counts[t.type]! += 1;
  for (const p of view.players) {
    for (const d of p.discards) counts[d.type]! += 1;
    for (const exp of p.exposures) {
      for (const t of exp.tiles) counts[t.type]! += 1;
    }
  }
  return counts;
}

function maxCopiesOfType(tileType: number): number {
  if (tileType === AMERICAN_FLOWER_TYPE || tileType === AMERICAN_JOKER_TYPE) return 8;
  return 4;
}

function scoreVariant(
  rack: readonly AmericanTile[],
  exposures: readonly AmericanExposure[],
  variant: CompiledHandVariant,
  visible: readonly number[],
  difficulty: AmericanBotDifficulty,
): ScoredVariant | null {
  const dist = distanceToCompiledHand(rack, exposures, variant);
  if (!dist) return null;

  const rackCounts = countAmericanTiles(rack);
  const exposedCounts = new Array<number>(AMERICAN_TILE_TYPE_COUNT).fill(0);
  for (const exp of exposures) {
    for (const t of exp.tiles) {
      if (!isAmericanJoker(t)) exposedCounts[t.type]! += 1;
    }
  }

  // Check whether required non-joker tiles (singles/pairs) are still live in the unseen pool.
  let deadShortfall = 0;
  for (const g of variant.groups) {
    if (g.jokerAllowed) continue;
    const held = rackCounts[g.tileType]! + exposedCounts[g.tileType]!;
    if (held >= g.count) continue;
    const needed = g.count - held;
    const remainingUnseen = Math.max(0, maxCopiesOfType(g.tileType) - visible[g.tileType]!);
    if (needed > remainingUnseen) {
      deadShortfall += needed - remainingUnseen;
    }
  }

  const feasible = deadShortfall === 0;
  const deadPenalty =
    difficulty === "beginner"
      ? deadShortfall * 4
      : difficulty === "medium"
        ? deadShortfall * 14
        : deadShortfall * 30;

  const valueWeight =
    difficulty === "beginner" ? 0.02 : difficulty === "medium" ? 0.06 : 0.1;
  const openBonus = variant.hand.exposure === "X" && dist.tilesAway >= 3 ? 0.4 : 0;
  const jokerPenalty = dist.jokersUsed * 0.15;

  const score =
    (14 - dist.tilesAway) * 10 +
    variant.hand.value * valueWeight +
    openBonus -
    jokerPenalty -
    deadPenalty;

  return {
    variant,
    tilesAway: dist.tilesAway,
    jokersUsed: dist.jokersUsed,
    score,
    feasible,
  };
}

function rankTargets(
  rack: readonly AmericanTile[],
  exposures: readonly AmericanExposure[],
  view: AmericanPlayerView,
  visible: readonly number[],
  difficulty: AmericanBotDifficulty,
  limit: number,
): ScoredVariant[] {
  const bestByHand = new Map<string, ScoredVariant>();
  for (const variant of view.compiledCard) {
    const scored = scoreVariant(rack, exposures, variant, visible, difficulty);
    if (!scored) continue;
    const prev = bestByHand.get(variant.hand.id);
    if (!prev || scored.score > prev.score) {
      bestByHand.set(variant.hand.id, scored);
    }
  }
  return [...bestByHand.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.tilesAway - b.tilesAway ||
        a.variant.hand.id.localeCompare(b.variant.hand.id),
    )
    .slice(0, limit);
}

function tileUtilityForTargets(
  tile: AmericanTile,
  rackCounts: readonly number[],
  targets: readonly ScoredVariant[],
): number {
  if (isAmericanJoker(tile)) return 10_000;
  let utility = 0;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]!;
    const weight = i === 0 ? 1.0 : i === 1 ? 0.45 : 0.25;
    const req = t.variant.totalRequired[tile.type] ?? 0;
    if (req > 0) {
      const held = rackCounts[tile.type] ?? 0;
      // Extra copies beyond what the hand needs have minimal value.
      utility += held <= req ? weight * 10 : weight * 1.5;
    }
  }
  return utility;
}

function discardSafetyScore(tile: AmericanTile, view: AmericanPlayerView): number {
  let seen = 0;
  for (const p of view.players) {
    for (const d of p.discards) {
      if (d.type === tile.type) seen++;
    }
  }
  // Tiles already discarded multiple times are safer against opponent claims.
  return seen * 0.35;
}

/** Create a deterministic, PlayerView-only American Mahjong bot policy. */
export function createAmericanAiPolicy(
  options: AmericanPolicyOptions = {},
): AmericanBotPolicy {
  const difficulty: AmericanBotDifficulty = options.difficulty ?? "strong";
  const targetDepth = difficulty === "beginner" ? 1 : difficulty === "medium" ? 2 : 3;

  return {
    difficulty,

    chooseCharlestonPass(
      view: AmericanPlayerView,
      count = 3,
      allowBlind = false,
    ): AmericanCharlestonDecision {
      const visible = visibleAmericanCounts(view);
      const targets = rankTargets(view.rack, view.exposures, view, visible, difficulty, targetDepth);
      const rackCounts = countAmericanTiles(view.rack);
      const passable = view.rack.filter((t) => !isAmericanJoker(t));
      const targetCount = Math.min(count, passable.length);

      // Pick lowest-utility non-Joker tiles while decrementing remaining counts
      // so we don't accidentally pass all copies of a tile needed as a pair/pung.
      const remaining = [...passable];
      const workingCounts = [...rackCounts];
      const chosen: number[] = [];

      for (let step = 0; step < targetCount; step++) {
        let bestIdx = 0;
        let lowestUtility = Infinity;
        for (let i = 0; i < remaining.length; i++) {
          const tile = remaining[i]!;
          const u = tileUtilityForTargets(tile, workingCounts, targets);
          if (
            u < lowestUtility ||
            (u === lowestUtility && tile.id < remaining[bestIdx]!.id)
          ) {
            lowestUtility = u;
            bestIdx = i;
          }
        }
        // If blind pass is permitted and even the worst remaining tile is core to our top line,
        // pass the remaining slots blind instead of breaking the target hand.
        if (allowBlind && lowestUtility >= 8) {
          break;
        }
        const picked = remaining.splice(bestIdx, 1)[0]!;
        workingCounts[picked.type]! -= 1;
        chosen.push(picked.id);
      }

      const blindCount = allowBlind ? Math.max(0, count - chosen.length) : 0;
      return {
        tileIds: chosen,
        blindCount,
        targetHandId: targets[0]?.variant.hand.id ?? null,
      };
    },

    shouldStopSecondCharleston(view: AmericanPlayerView): boolean {
      const visible = visibleAmericanCounts(view);
      const targets = rankTargets(view.rack, view.exposures, view, visible, difficulty, 1);
      const best = targets[0];
      if (!best) return false;
      if (best.tilesAway <= 3) return true;
      const nonJokers = view.rack.filter((t) => !isAmericanJoker(t));
      const rackCounts = countAmericanTiles(view.rack);
      let expendable = 0;
      for (const t of nonJokers) {
        if ((best.variant.totalRequired[t.type] ?? 0) < rackCounts[t.type]!) {
          expendable++;
        }
      }
      return expendable < 3;
    },

    chooseCourtesyPassCount(view: AmericanPlayerView): number {
      const visible = visibleAmericanCounts(view);
      const targets = rankTargets(view.rack, view.exposures, view, visible, difficulty, 1);
      const best = targets[0];
      if (!best) return 3;
      const rackCounts = countAmericanTiles(view.rack);
      let unwanted = 0;
      const seenExtra = new Array<number>(AMERICAN_TILE_TYPE_COUNT).fill(0);
      for (const t of view.rack) {
        if (isAmericanJoker(t)) continue;
        const req = best.variant.totalRequired[t.type] ?? 0;
        const keptSoFar = rackCounts[t.type]! - seenExtra[t.type]!;
        if (keptSoFar > req) {
          unwanted++;
          seenExtra[t.type]! += 1;
        }
      }
      return Math.min(3, unwanted);
    },

    chooseTurnAction(view: AmericanPlayerView): AmericanTurnDecision {
      const visible = visibleAmericanCounts(view);
      const currentTargets = rankTargets(
        view.rack,
        view.exposures,
        view,
        visible,
        difficulty,
        targetDepth,
      );

      // 1. Immediate self-draw Mahjong.
      const winner = currentTargets.find((t) => t.tilesAway === 0);
      if (winner) {
        return { type: "mahjong", hand: winner.variant.hand };
      }

      // 2. On-turn Joker swap: always take a Joker if it does not worsen our best line.
      if (view.legalJokerSwaps && view.legalJokerSwaps.length > 0) {
        const baseScore = currentTargets[0]?.score ?? -Infinity;
        let bestSwap: JokerSwapOption | null = null;
        let bestSwapScore = baseScore - 0.01;

        for (const swap of view.legalJokerSwaps) {
          const nextRack = view.rack.map((t) =>
            t.id === swap.naturalTileId
              ? { id: -1, type: AMERICAN_JOKER_TYPE, label: "Joker" }
              : t,
          );
          const swapTargets = rankTargets(
            nextRack,
            view.exposures,
            view,
            visible,
            difficulty,
            1,
          );
          const swapScore = swapTargets[0]?.score ?? -Infinity;
          if (swapScore >= bestSwapScore) {
            bestSwapScore = swapScore;
            bestSwap = swap;
          }
        }
        if (bestSwap) {
          return { type: "joker-swap", swap: bestSwap };
        }
      }

      // 3. Choose the discard that leaves the strongest remaining rack.
      let bestTileId = view.rack[0]!.id;
      let bestDiscardScore = -Infinity;
      let bestTargetId: string | null = currentTargets[0]?.variant.hand.id ?? null;

      // Deduplicate by tile type so we evaluate each distinct discard once.
      const evaluatedTypes = new Set<number>();
      for (const tile of view.rack) {
        if (evaluatedTypes.has(tile.type)) continue;
        evaluatedTypes.add(tile.type);

        const nextRack = view.rack.filter((t) => t.id !== tile.id);
        const nextTargets = rankTargets(
          nextRack,
          view.exposures,
          view,
          visible,
          difficulty,
          1,
        );
        const nextBest = nextTargets[0];
        const jokerDiscardPenalty = isAmericanJoker(tile) ? 500 : 0;
        const safety = difficulty === "strong" || difficulty === "expert"
          ? discardSafetyScore(tile, view)
          : 0;
        const total = (nextBest?.score ?? -1000) + safety - jokerDiscardPenalty;

        if (
          total > bestDiscardScore ||
          (total === bestDiscardScore && tile.id < bestTileId)
        ) {
          bestDiscardScore = total;
          bestTileId = tile.id;
          bestTargetId = nextBest?.variant.hand.id ?? null;
        }
      }

      return { type: "discard", tileId: bestTileId, targetHandId: bestTargetId };
    },

    chooseClaimAction(
      view: AmericanPlayerView,
      discard: AmericanTile,
      fromSeat: number,
    ): AmericanClaimDecision {
      if (fromSeat === view.seat || isAmericanJoker(discard)) {
        return { type: "pass" };
      }

      const visible = visibleAmericanCounts(view);

      // 1. Check for immediate Mahjong on the discarded tile.
      const rackWithDiscard = [...view.rack, discard];
      const winTargets = rankTargets(
        rackWithDiscard,
        view.exposures,
        view,
        visible,
        difficulty,
        5,
      );
      const winning = winTargets.find((t) => t.tilesAway === 0);
      if (winning) {
        return { type: "mahjong", hand: winning.variant.hand };
      }

      // 2. Consider claiming for an open ("X") exposure (pung/kong/quint/sextet).
      const baseTargets = rankTargets(
        view.rack,
        view.exposures,
        view,
        visible,
        difficulty,
        targetDepth,
      );
      const baseDistance = baseTargets[0]?.tilesAway ?? 14;

      const matchingNaturals = view.rack.filter((t) => t.type === discard.type);
      const jokers = view.rack.filter(isAmericanJoker);
      if (matchingNaturals.length + jokers.length < 2) {
        return { type: "pass" };
      }

      let bestClaim: { tileIds: number[]; targetHandId: string; score: number } | null = null;

      for (const candidate of baseTargets) {
        if (candidate.variant.hand.exposure !== "X") continue;
        // Find a joker-eligible group (>= 3) of `discard.type` required by this hand.
        for (const group of candidate.variant.groups) {
          if (!group.jokerAllowed || group.tileType !== discard.type) continue;
          const neededFromRack = group.count - 1;
          if (neededFromRack < 2) continue;
          if (matchingNaturals.length + jokers.length < neededFromRack) continue;

          // Prefer natural tiles first, then jokers.
          const useNaturals = matchingNaturals.slice(0, neededFromRack);
          const jokersNeeded = neededFromRack - useNaturals.length;
          // Avoid spending Jokers on an early exposure when still far from Mahjong.
          if (jokersNeeded > 0 && baseDistance > 6 && difficulty !== "beginner") continue;
          const usedTiles = [...useNaturals, ...jokers.slice(0, jokersNeeded)];
          const usedIds = new Set(usedTiles.map((t) => t.id));

          const nextRack = view.rack.filter((t) => !usedIds.has(t.id));
          const nextExposures: AmericanExposure[] = [
            ...view.exposures,
            { tileType: discard.type, tiles: [discard, ...usedTiles] },
          ];
          const nextScored = scoreVariant(
            nextRack,
            nextExposures,
            candidate.variant,
            visible,
            difficulty,
          );
          if (!nextScored) continue;

          // Claim only when exposing strictly improves distance to Mahjong.
          if (nextScored.tilesAway < baseDistance) {
            const claimScore = nextScored.score - jokersNeeded * 1.5;
            if (!bestClaim || claimScore > bestClaim.score) {
              bestClaim = {
                tileIds: usedTiles.map((t) => t.id),
                targetHandId: candidate.variant.hand.id,
                score: claimScore,
              };
            }
          }
        }
      }

      if (bestClaim) {
        return {
          type: "claim",
          tileIds: bestClaim.tileIds,
          targetHandId: bestClaim.targetHandId,
        };
      }
      return { type: "pass" };
    },
  };
}
