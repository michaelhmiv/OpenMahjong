/**
 * Declarative American Mahjong card schema, feasibility validator,
 * suit-permutation compiler, real-time rack proximity ranker, and
 * host-toggleable opponent-exposure analyzer (#116).
 *
 * Schema-compatible with packages/web/src/education/practice-card.json
 * and user-imported custom cards.
 */

import {
  AMERICAN_FLOWER_TYPE,
  AMERICAN_JOKER_TYPE,
  AMERICAN_TILE_TYPE_COUNT,
  countAmericanTiles,
  type AmericanTile,
} from "./tiles.js";

export interface AmericanCardGroup {
  readonly count: number;
  readonly kind: "number" | "wind" | "dragon" | "flower";
  readonly rank?: number;
  readonly suit?: number;
  readonly wind?: string;
  readonly dragon?: string;
}

export interface AmericanCardHand {
  readonly id: string;
  readonly section: string;
  readonly notation: string;
  readonly value: number;
  readonly exposure: "X" | "C";
  readonly minJokers: number;
  readonly suitsUsed: number;
  readonly description: string;
  readonly groups: readonly AmericanCardGroup[];
}

export interface AmericanCardSection {
  readonly id: string;
  readonly name: string;
  readonly blurb: string;
}

export interface AmericanCardDefinition {
  readonly label: string;
  readonly sections: readonly AmericanCardSection[];
  readonly hands: readonly AmericanCardHand[];
}

export interface AmericanExposure {
  /** The natural tile type this exposure represents (never Joker). */
  readonly tileType: number;
  /** Physical tiles in the exposure (may include Jokers if count >= 3). */
  readonly tiles: readonly AmericanTile[];
}

export interface CompiledGroupRequirement {
  readonly tileType: number;
  readonly count: number;
  readonly jokerAllowed: boolean;
}

export interface CompiledHandVariant {
  readonly hand: AmericanCardHand;
  readonly suitMap: readonly [number, number, number];
  readonly groups: readonly CompiledGroupRequirement[];
  readonly totalRequired: readonly number[];
}

export interface HandSuggestion {
  readonly hand: AmericanCardHand;
  readonly suitMap: readonly [number, number, number];
  readonly tilesAway: number;
  readonly jokersUsed: number;
  readonly isWin: boolean;
}

const WIND_TO_TYPE: Readonly<Record<string, number>> = {
  E: 27,
  S: 28,
  W: 29,
  N: 30,
};

const DRAGON_TO_TYPE: Readonly<Record<string, number>> = {
  white: 31,
  green: 32,
  red: 33,
};

const SUIT_PERMS: readonly (readonly [number, number, number])[] = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

function groupToTileType(
  group: AmericanCardGroup,
  suitMap: readonly [number, number, number],
): number {
  switch (group.kind) {
    case "flower":
      return AMERICAN_FLOWER_TYPE;
    case "wind": {
      const t = group.wind ? WIND_TO_TYPE[group.wind] : undefined;
      if (t === undefined) throw new Error(`Invalid wind in card group: ${String(group.wind)}`);
      return t;
    }
    case "dragon": {
      const t = group.dragon ? DRAGON_TO_TYPE[group.dragon] : undefined;
      if (t === undefined) throw new Error(`Invalid dragon in card group: ${String(group.dragon)}`);
      return t;
    }
    case "number": {
      if (
        typeof group.rank !== "number" ||
        !Number.isInteger(group.rank) ||
        group.rank < 1 ||
        group.rank > 9 ||
        typeof group.suit !== "number" ||
        !Number.isInteger(group.suit) ||
        group.suit < 0 ||
        group.suit > 2
      ) {
        throw new Error("Invalid number group rank/suit");
      }
      return suitMap[group.suit]! * 9 + (group.rank - 1);
    }
  }
}

/**
 * Validate a custom or built-in American card definition for structural
 * correctness and 152-tile feasibility (respecting max 4 copies per standard
 * tile, 8 flowers, 8 jokers, and no jokers in singles/pairs).
 */
export function validateCardDefinition(input: unknown): {
  readonly valid: boolean;
  readonly errors: readonly string[];
} {
  const errors: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input))
    return { valid: false, errors: ["Card must be an object"] };
  const card = input as AmericanCardDefinition;
  if (typeof card.label !== "string" || card.label.length > 200 || !Array.isArray(card.sections)
      || card.sections.length > 200 || !Array.isArray(card.hands)
      || card.hands.length === 0 || card.hands.length > 200) {
    return { valid: false, errors: ["Card must contain at least one hand"] };
  }
  const seenIds = new Set<string>();
  for (const hand of card.hands) {
    if (!hand || typeof hand.id !== "string" || !hand.id || hand.id.length > 100 || seenIds.has(hand.id)) {
      errors.push("Duplicate or invalid hand id");
      continue;
    }
    seenIds.add(hand.id);
    if (!Array.isArray(hand.groups) || hand.groups.length > 14
        || hand.groups.some((group: unknown) => !group || typeof group !== "object")
        || !Number.isSafeInteger(hand.value) || hand.value < 0 || hand.value > 10000
        || !Number.isInteger(hand.suitsUsed) || hand.suitsUsed < 0 || hand.suitsUsed > 3
        || typeof hand.section !== "string" || typeof hand.notation !== "string"
        || typeof hand.description !== "string") {
      errors.push(`${hand.id}: invalid hand fields`);
      continue;
    }
    const total = hand.groups.reduce((sum: number, g: AmericanCardGroup) => sum + g.count, 0);
    if (total !== 14) {
      errors.push(`${hand.id}: expected 14 tiles, got ${total}`);
    }
    if (hand.exposure !== "X" && hand.exposure !== "C") {
      errors.push(`${hand.id}: exposure must be X or C`);
    }
    const perType = new Map<number, { naturalNeeded: number; jokerSlack: number }>();
    try {
      for (const g of hand.groups) {
        if (!Number.isInteger(g.count) || g.count < 1 || g.count > 6) {
          errors.push(`${hand.id}: invalid group size ${g.count}`);
          continue;
        }
        const t = groupToTileType(g, [0, 1, 2]);
        if (!Number.isInteger(t)) throw new Error("Invalid card group kind");
        const entry = perType.get(t) ?? { naturalNeeded: 0, jokerSlack: 0 };
        if (g.count >= 3) {
          entry.jokerSlack += g.count;
        } else {
          entry.naturalNeeded += g.count;
        }
        perType.set(t, entry);
      }
      let requiredJokers = 0;
      for (const [t, req] of perType.entries()) {
        const maxNatural = t === AMERICAN_FLOWER_TYPE ? 8 : 4;
        if (req.naturalNeeded > maxNatural) {
          errors.push(`${hand.id}: requires ${req.naturalNeeded} natural copies of type ${t} (max ${maxNatural})`);
        }
        const totalNeeded = req.naturalNeeded + req.jokerSlack;
        if (totalNeeded > maxNatural) {
          requiredJokers += totalNeeded - maxNatural;
        }
      }
      if (requiredJokers > 8) {
        errors.push(`${hand.id}: requires ${requiredJokers} jokers (max 8)`);
      }
    } catch (err) {
      errors.push(`${hand.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { valid: errors.length === 0, errors };
}

/** Expand a card definition into concrete suit-assigned templates for fast matching. */
export function compileCard(card: AmericanCardDefinition): CompiledHandVariant[] {
  const validation = validateCardDefinition(card);
  if (!validation.valid) throw new Error(validation.errors.join("; "));
  const compiled: CompiledHandVariant[] = [];
  for (const hand of card.hands) {
    const perms =
      hand.suitsUsed === 0
        ? [SUIT_PERMS[0]!]
        : hand.suitsUsed === 1
          ? [SUIT_PERMS[0]!, SUIT_PERMS[2]!, SUIT_PERMS[4]!]
          : SUIT_PERMS;
    for (const suitMap of perms) {
      const groups: CompiledGroupRequirement[] = hand.groups.map((g) => ({
        tileType: groupToTileType(g, suitMap),
        count: g.count,
        jokerAllowed: g.count >= 3,
      }));
      const totalRequired = new Array<number>(AMERICAN_TILE_TYPE_COUNT).fill(0);
      for (const g of groups) totalRequired[g.tileType]! += g.count;
      compiled.push({ hand, suitMap, groups, totalRequired });
    }
  }
  return compiled;
}

/**
 * Check if a seat's exposed melds are compatible with a compiled hand template,
 * returning the remaining unmatched groups or null if incompatible.
 */
function matchExposuresToGroups(
  exposures: readonly AmericanExposure[],
  groups: readonly CompiledGroupRequirement[],
): CompiledGroupRequirement[] | null {
  if (exposures.length === 0) return [...groups];
  const remaining = [...groups];
  for (const exp of exposures) {
    const idx = remaining.findIndex(
      (g) =>
        g.jokerAllowed &&
        g.tileType === exp.tileType &&
        g.count === exp.tiles.length,
    );
    if (idx < 0) return null;
    remaining.splice(idx, 1);
  }
  return remaining;
}

/**
 * Exact tiles-away distance from a player's concealed rack + exposures to a
 * compiled hand template. Jokers only fill deficits in groups of size >= 3.
 */
export function distanceToCompiledHand(
  rack: readonly AmericanTile[],
  exposures: readonly AmericanExposure[],
  variant: CompiledHandVariant,
): { readonly tilesAway: number; readonly jokersUsed: number } | null {
  if (exposures.length > 0 && variant.hand.exposure === "C") {
    return null;
  }
  const unmatched = matchExposuresToGroups(exposures, variant.groups);
  if (!unmatched) return null;

  const counts = countAmericanTiles(rack);
  const avail = [...counts];
  let jokersAvail = avail[AMERICAN_JOKER_TYPE]!;

  // First satisfy non-joker groups (singles & pairs) strictly with natural tiles.
  let missingNaturalOnly = 0;
  for (const g of unmatched) {
    if (g.jokerAllowed) continue;
    const take = Math.min(avail[g.tileType]!, g.count);
    avail[g.tileType]! -= take;
    missingNaturalOnly += g.count - take;
  }

  // Next satisfy joker-eligible groups (>= 3) with natural tiles first, then jokers.
  let jokerEligibleDeficit = 0;
  for (const g of unmatched) {
    if (!g.jokerAllowed) continue;
    const take = Math.min(avail[g.tileType]!, g.count);
    avail[g.tileType]! -= take;
    jokerEligibleDeficit += g.count - take;
  }

  const jokersUsed = Math.min(jokersAvail, jokerEligibleDeficit);
  const tilesAway = missingNaturalOnly + (jokerEligibleDeficit - jokersUsed);
  return { tilesAway, jokersUsed };
}

/**
 * Real-time in-game card helper (#116): rank card hands by proximity
 * (lowest tilesAway first, deduplicated to the best suit assignment per hand).
 */
export function rankSuggestedHands(
  rack: readonly AmericanTile[],
  exposures: readonly AmericanExposure[],
  compiled: readonly CompiledHandVariant[],
  limit = 8,
): HandSuggestion[] {
  const bestByHand = new Map<string, HandSuggestion>();
  for (const variant of compiled) {
    const res = distanceToCompiledHand(rack, exposures, variant);
    if (!res) continue;
    const candidate: HandSuggestion = {
      hand: variant.hand,
      suitMap: variant.suitMap,
      tilesAway: res.tilesAway,
      jokersUsed: res.jokersUsed,
      isWin: res.tilesAway === 0 && rack.length + exposures.reduce((sum, group) => sum + group.tiles.length, 0) === 14,
    };
    const prev = bestByHand.get(variant.hand.id);
    if (
      !prev ||
      candidate.tilesAway < prev.tilesAway ||
      (candidate.tilesAway === prev.tilesAway && candidate.jokersUsed < prev.jokersUsed)
    ) {
      bestByHand.set(variant.hand.id, candidate);
    }
  }
  return [...bestByHand.values()]
    .sort(
      (a, b) =>
        a.tilesAway - b.tilesAway ||
        b.hand.value - a.hand.value ||
        a.hand.id.localeCompare(b.hand.id),
    )
    .slice(0, limit);
}

/**
 * Optional host-toggleable opponent-exposure analyzer (#116): given an
 * opponent's exposed melds, return all compatible open ("X") card hands.
 */
export function analyzeOpponentExposures(
  exposures: readonly AmericanExposure[],
  compiled: readonly CompiledHandVariant[],
  limit = 10,
): readonly AmericanCardHand[] {
  if (exposures.length === 0) return [];
  const matched = new Map<string, AmericanCardHand>();
  for (const variant of compiled) {
    if (variant.hand.exposure !== "X") continue;
    if (matchExposuresToGroups(exposures, variant.groups) !== null) {
      matched.set(variant.hand.id, variant.hand);
    }
  }
  return [...matched.values()]
    .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id))
    .slice(0, limit);
}
