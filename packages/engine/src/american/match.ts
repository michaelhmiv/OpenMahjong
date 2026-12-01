import { buildTileSet, type Tile } from "../tiles.js";
import { PRACTICE_CARD, type AmericanGroup, type AmericanHand } from "./card.js";

export const AMERICAN_FLOWER = 34;
export const AMERICAN_JOKER = 35;

export const AMERICAN_TILES: readonly Tile[] = [
  ...buildTileSet().map(tile => ({ ...tile, red: false })),
  ...Array.from({ length: 16 }, (_, index) => ({
    id: index + 136, type: index < 8 ? AMERICAN_FLOWER : AMERICAN_JOKER, red: false,
  })),
];

export interface AmericanExposure {
  readonly face: number;
  readonly tiles: readonly number[];
}

interface Group {
  readonly face: number;
  readonly count: number;
}
interface Pattern {
  readonly hand: AmericanHand;
  readonly groups: readonly Group[];
}
interface Requirement extends Group {
  readonly natural: number;
}

const SUITS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const WINDS = { E: 27, S: 28, W: 29, N: 30 };
const DRAGONS = { white: 31, green: 32, red: 33 };

function faceOf(group: AmericanGroup, suits: readonly number[]): number {
  switch (group.kind) {
    case "number": return suits[group.suit]! * 9 + group.rank - 1;
    case "wind": return WINDS[group.wind];
    case "dragon": return DRAGONS[group.dragon];
    case "flower": return AMERICAN_FLOWER;
  }
}

const PATTERNS = PRACTICE_CARD.hands.flatMap(hand => {
  const seen = new Set<string>();
  return SUITS.flatMap(suits => {
    const groups = hand.groups.map(group => ({ face: faceOf(group, suits), count: group.count }));
    const key = groups.map(({ face, count }) => face * 6 + count).sort((a, b) => a - b).join(",");
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ hand, groups }];
  });
});

function requirements(groups: readonly Group[]): Requirement[] {
  const byFace = new Map<number, Requirement>();
  for (const { face, count } of groups) {
    const prior = byFace.get(face);
    byFace.set(face, {
      face, count: (prior?.count ?? 0) + count,
      natural: (prior?.natural ?? 0) + (count < 3 ? count : 0),
    });
  }
  return [...byFace.values()];
}

const BASE_TARGETS = PATTERNS.map(pattern => ({ hand: pattern.hand, needs: requirements(pattern.groups) }));

export function validAmericanExposure(exposure: AmericanExposure): boolean {
  const { face, tiles } = exposure;
  return Number.isInteger(face) && face >= 0 && face < AMERICAN_JOKER &&
    tiles.length >= 3 && tiles.length <= 5 && new Set(tiles).size === tiles.length &&
    tiles.every(id => AMERICAN_TILES[id]?.type === face || AMERICAN_TILES[id]?.type === AMERICAN_JOKER);
}

function remainingGroups(pattern: Pattern, exposures: readonly AmericanExposure[]): Group[] | null {
  if (exposures.length && pattern.hand.exposure === "C") return null;
  const remaining = [...pattern.groups];
  for (const exposure of exposures) {
    const index = remaining.findIndex(group => group.face === exposure.face && group.count === exposure.tiles.length);
    if (index < 0) return null;
    remaining.splice(index, 1);
  }
  return remaining;
}

export function compatibleAmericanExposures(exposures: readonly AmericanExposure[]): boolean {
  const owned = exposures.flatMap(exposure => exposure.tiles);
  return exposures.every(validAmericanExposure) && new Set(owned).size === owned.length &&
    americanTargets(exposures).length > 0;
}

export function americanTileCounts(tiles: readonly number[]): number[] {
  const counts = Array<number>(36).fill(0);
  for (const id of tiles) {
    const type = AMERICAN_TILES[id]!.type;
    counts[type] = counts[type]! + 1;
  }
  return counts;
}

export function americanTargets(exposures: readonly AmericanExposure[]) {
  if (!exposures.length) return BASE_TARGETS;
  const used = americanTileCounts(exposures.flatMap(exposure => exposure.tiles));
  return PATTERNS.flatMap(pattern => {
    const remaining = remainingGroups(pattern, exposures);
    if (!remaining) return [];
    const needs = requirements(remaining);
    let jokersNeeded = 0;
    for (const { face, count, natural } of needs) {
      const free = (face === AMERICAN_FLOWER ? 8 : 4) - used[face]!;
      if (natural > free) return [];
      jokersNeeded += Math.max(0, count - free);
    }
    return jokersNeeded + used[AMERICAN_JOKER]! <= 8 ? [{ hand: pattern.hand, needs }] : [];
  });
}

export function americanDistance(counts: readonly number[], needs: readonly Requirement[]): number {
  let missing = 0;
  let missingNaturals = 0;
  for (const { face, count, natural } of needs) {
    missing += Math.max(0, count - counts[face]!);
    missingNaturals += Math.max(0, natural - counts[face]!);
  }
  return Math.max(missingNaturals, missing - counts[AMERICAN_JOKER]!);
}

/** Every group consumes a separate share of the exact 14 physical tiles. */
export function matchAmericanHand(
  rack: readonly number[],
  exposures: readonly AmericanExposure[] = [],
): AmericanHand[] {
  const all = [...rack, ...exposures.flatMap(exposure => exposure.tiles)];
  if (all.length !== 14 || new Set(all).size !== 14 ||
      all.some(id => !Number.isInteger(id) || !AMERICAN_TILES[id]) ||
      !exposures.every(validAmericanExposure)) return [];
  const counts = americanTileCounts(rack);
  const matches = new Set<AmericanHand>();
  for (const { hand, needs } of americanTargets(exposures)) {
    if (americanDistance(counts, needs) === 0) matches.add(hand);
  }
  return [...matches];
}
