/**
 * Isolated 152-tile American Mahjong tile set (#116).
 *
 * Kept strictly separate from packages/engine/src/tiles.ts so the 136-tile
 * Riichi bitsets, shanten tables, and 10,000-game soak invariants stay untouched.
 *
 * Tile type indices (0..35):
 *   0..8   Craks (1–9, 4 copies each = 36)
 *   9..17  Dots  (1–9, 4 copies each = 36)
 *   18..26 Bams  (1–9, 4 copies each = 36)
 *   27..30 Winds (27=E, 28=S, 29=W, 30=N, 4 copies each = 16)
 *   31..33 Dragons (31=white/soap, 32=green, 33=red, 4 copies each = 12)
 *   34     Flowers (8 interchangeable copies)
 *   35     Jokers  (8 interchangeable copies)
 * Total: 152 physical tiles.
 */

import { createRng } from "../rng.js";

export const AMERICAN_TILE_TYPE_COUNT = 36 as const;
export const AMERICAN_FLOWER_TYPE = 34 as const;
export const AMERICAN_JOKER_TYPE = 35 as const;
export const AMERICAN_TILE_COUNT = 152 as const;

export interface AmericanTile {
  readonly id: number;
  readonly type: number;
}

export function isAmericanJoker(tileOrType: AmericanTile | number): boolean {
  const type = typeof tileOrType === "number" ? tileOrType : tileOrType.type;
  return type === AMERICAN_JOKER_TYPE;
}

export function isAmericanFlower(tileOrType: AmericanTile | number): boolean {
  const type = typeof tileOrType === "number" ? tileOrType : tileOrType.type;
  return type === AMERICAN_FLOWER_TYPE;
}

export function buildAmericanTileSet(): AmericanTile[] {
  const tiles: AmericanTile[] = [];
  let id = 0;
  for (let type = 0; type < 34; type++) {
    for (let copy = 0; copy < 4; copy++) {
      tiles.push({ id: id++, type });
    }
  }
  for (let copy = 0; copy < 8; copy++) {
    tiles.push({ id: id++, type: AMERICAN_FLOWER_TYPE });
  }
  for (let copy = 0; copy < 8; copy++) {
    tiles.push({ id: id++, type: AMERICAN_JOKER_TYPE });
  }
  return tiles;
}

export function createAmericanWall(seed: string | number): AmericanTile[] {
  return createRng(`american:${String(seed)}`).shuffle(buildAmericanTileSet());
}

export function countAmericanTiles(tiles: readonly AmericanTile[]): number[] {
  const counts = new Array<number>(AMERICAN_TILE_TYPE_COUNT).fill(0);
  for (const t of tiles) counts[t.type]!++;
  return counts;
}
