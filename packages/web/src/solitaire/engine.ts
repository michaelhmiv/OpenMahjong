/**
 * Client-only Mahjong Solitaire engine (#117).
 *
 * Uses @openmahjong/engine's deterministic `createRng` to generate
 * guaranteed-solvable 144-tile boards via reverse-deal pair placement,
 * with exact 3D free-tile checks, hints, undo, and remaining-tile shuffle.
 */

import { createRng } from "@openmahjong/engine";
import {
  SOLITAIRE_LAYOUTS,
  type SlotCoord,
  type SolitaireLayoutId,
} from "./layouts.js";

/**
 * Tile types 0..33 are the 34 standard Mahjong tiles (4 copies each = 136).
 * Types 34..37 are Seasons (match any Season); 38..41 are Flowers (match any Flower).
 */
export interface SolitaireTile {
  readonly id: number;
  readonly type: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  removed: boolean;
}

export interface SolitaireMove {
  readonly a: number;
  readonly b: number;
}

export type SolitaireStatus = "playing" | "won" | "stuck";

/** Matching group key: standard tiles match exact type; Seasons/Flowers match within group. */
export function matchGroupOf(tileType: number): number {
  if (tileType >= 34 && tileType <= 37) return 34;
  if (tileType >= 38 && tileType <= 41) return 38;
  return tileType;
}

export function tilesMatch(a: SolitaireTile, b: SolitaireTile): boolean {
  return a.id !== b.id && matchGroupOf(a.type) === matchGroupOf(b.type);
}

function overlapsXY(a: SlotCoord, b: SlotCoord): boolean {
  return Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2;
}

export function isSlotFree(
  target: SlotCoord,
  active: readonly SlotCoord[],
): boolean {
  let leftBlocked = false;
  let rightBlocked = false;
  for (const other of active) {
    if (other === target) continue;
    if (other.z > target.z && overlapsXY(target, other)) {
      return false;
    }
    if (other.z === target.z && Math.abs(other.y - target.y) < 2) {
      if (other.x === target.x - 2) leftBlocked = true;
      else if (other.x === target.x + 2) rightBlocked = true;
      if (leftBlocked && rightBlocked) return false;
    }
  }
  return true;
}

/** Build the 72 matching pairs for a standard 144-tile Solitaire deck. */
function buildStandardPairs(): [number, number][] {
  const pairs: [number, number][] = [];
  for (let type = 0; type < 34; type++) {
    pairs.push([type, type], [type, type]);
  }
  // 4 Seasons (2 pairs) + 4 Flowers (2 pairs)
  pairs.push([34, 35], [36, 37], [38, 39], [40, 41]);
  return pairs;
}

/**
 * Generate a guaranteed-solvable 144-tile board by repeatedly removing
 * two currently-free slots and assigning them a matching pair.
 */
export function createSolvableBoard(
  layoutId: SolitaireLayoutId,
  seed: string | number,
): { readonly tiles: SolitaireTile[]; readonly solution: readonly SolitaireMove[] } {
  const layout = SOLITAIRE_LAYOUTS[layoutId];
  if (layout.slots.length !== 144) {
    throw new Error(`Layout ${layoutId} must have 144 slots`);
  }

  for (let attempt = 0; attempt < 32; attempt++) {
    const rng = createRng(`${String(seed)}:${layoutId}:${attempt}`);
    const pairs = rng.shuffle(buildStandardPairs());
    const remaining = layout.slots.map((slot, index) => ({ slot, index }));
    const assigned: (SolitaireTile | null)[] = new Array(144).fill(null);
    const solution: SolitaireMove[] = [];
    let stuck = false;

    for (const [typeA, typeB] of pairs) {
      const coords = remaining.map((r) => r.slot);
      const free = remaining.filter((r) => isSlotFree(r.slot, coords));
      if (free.length < 2) {
        stuck = true;
        break;
      }
      // Prefer picking from higher layers first so reverse-deal rarely dead-ends.
      const maxZ = Math.max(...free.map((f) => f.slot.z));
      const weighted = rng.shuffle(free).sort((a, b) => {
        const aTop = a.slot.z === maxZ ? 0 : 1;
        const bTop = b.slot.z === maxZ ? 0 : 1;
        return aTop - bTop;
      });
      const pickA = weighted[0]!;
      const pickB = weighted[1]!;

      assigned[pickA.index] = {
        id: pickA.index,
        type: typeA,
        x: pickA.slot.x,
        y: pickA.slot.y,
        z: pickA.slot.z,
        removed: false,
      };
      assigned[pickB.index] = {
        id: pickB.index,
        type: typeB,
        x: pickB.slot.x,
        y: pickB.slot.y,
        z: pickB.slot.z,
        removed: false,
      };
      solution.push({ a: pickA.index, b: pickB.index });

      for (let i = remaining.length - 1; i >= 0; i--) {
        const idx = remaining[i]!.index;
        if (idx === pickA.index || idx === pickB.index) {
          remaining.splice(i, 1);
        }
      }
    }

    if (!stuck) {
      return {
        tiles: assigned as SolitaireTile[],
        solution,
      };
    }
  }

  throw new Error(`Could not generate solvable board for layout ${layoutId}`);
}

export class SolitaireGame {
  readonly layout: SolitaireLayoutId;
  readonly seed: string;
  readonly tiles: SolitaireTile[];
  readonly solution: readonly SolitaireMove[];
  private readonly history: SolitaireMove[] = [];
  shufflesUsed = 0;

  constructor(layout: SolitaireLayoutId, seed: string | number) {
    this.layout = layout;
    this.seed = String(seed);
    const built = createSolvableBoard(layout, this.seed);
    this.tiles = built.tiles;
    this.solution = built.solution;
  }

  get remainingCount(): number {
    return this.tiles.reduce((n, t) => n + (t.removed ? 0 : 1), 0);
  }

  get moveCount(): number {
    return this.history.length;
  }

  get canUndo(): boolean {
    return this.history.length > 0;
  }

  get status(): SolitaireStatus {
    if (this.remainingCount === 0) return "won";
    return this.availableMoves().length > 0 ? "playing" : "stuck";
  }

  freeTiles(): SolitaireTile[] {
    const active = this.tiles.filter((t) => !t.removed);
    return active.filter((t) => isSlotFree(t, active));
  }

  isFree(tileId: number): boolean {
    const tile = this.tiles[tileId];
    if (!tile || tile.removed) return false;
    const active = this.tiles.filter((t) => !t.removed);
    return isSlotFree(tile, active);
  }

  availableMoves(): SolitaireMove[] {
    const free = this.freeTiles();
    const moves: SolitaireMove[] = [];
    for (let i = 0; i < free.length; i++) {
      for (let j = i + 1; j < free.length; j++) {
        if (tilesMatch(free[i]!, free[j]!)) {
          moves.push({ a: free[i]!.id, b: free[j]!.id });
        }
      }
    }
    return moves;
  }

  /** Return a legal move prioritizing higher-layer tiles that unblock the most neighbors. */
  hint(): SolitaireMove | null {
    const moves = this.availableMoves();
    if (moves.length === 0) return null;
    return [...moves].sort((m1, m2) => {
      const z1 = this.tiles[m1.a]!.z + this.tiles[m1.b]!.z;
      const z2 = this.tiles[m2.a]!.z + this.tiles[m2.b]!.z;
      return z2 - z1 || m1.a - m2.a || m1.b - m2.b;
    })[0]!;
  }

  match(idA: number, idB: number): boolean {
    const tileA = this.tiles[idA];
    const tileB = this.tiles[idB];
    if (!tileA || !tileB || tileA.removed || tileB.removed) return false;
    if (!tilesMatch(tileA, tileB)) return false;
    const active = this.tiles.filter((t) => !t.removed);
    if (!isSlotFree(tileA, active) || !isSlotFree(tileB, active)) return false;
    tileA.removed = true;
    tileB.removed = true;
    this.history.push({ a: idA, b: idB });
    return true;
  }

  undo(): SolitaireMove | null {
    const last = this.history.pop();
    if (!last) return null;
    this.tiles[last.a]!.removed = false;
    this.tiles[last.b]!.removed = false;
    return last;
  }

  /** Deterministically reshuffle tile faces among remaining occupied slots. */
  shuffleRemaining(): boolean {
    const active = this.tiles.filter((t) => !t.removed);
    if (active.length < 2) return false;
    this.shufflesUsed++;
    const rng = createRng(`${this.seed}:shuffle:${this.shufflesUsed}`);
    const types = rng.shuffle(active.map((t) => t.type));
    for (let i = 0; i < active.length; i++) {
      (active[i]! as { type: number }).type = types[i]!;
    }
    return true;
  }
}
