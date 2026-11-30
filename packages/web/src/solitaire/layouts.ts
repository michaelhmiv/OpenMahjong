/**
 * 144-tile 3D board layouts for Mahjong Solitaire (#117).
 *
 * Coordinates use half-tile units so a tile centered at (x, y, z) occupies
 * [x, x + 2) × [y, y + 2) on layer z. Every layout contains exactly 144
 * non-overlapping slots.
 */

export type SolitaireLayoutId = "turtle" | "pyramid" | "bridge";

export interface SlotCoord {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface SolitaireLayout {
  readonly id: SolitaireLayoutId;
  readonly slots: readonly SlotCoord[];
}

function row(y: number, xs: readonly number[], z: number): SlotCoord[] {
  return xs.map((x) => ({ x, y, z }));
}

function range(start: number, count: number, step = 2): number[] {
  return Array.from({ length: count }, (_, i) => start + i * step);
}

/** Classic 144-tile Shanghai / Turtle formation (87 + 36 + 16 + 4 + 1 = 144). */
function buildTurtle(): SlotCoord[] {
  const slots: SlotCoord[] = [
    // Layer 0 (87 tiles)
    ...row(0, range(2, 12), 0), // 12
    ...row(2, range(6, 8), 0), // 8
    ...row(4, range(4, 10), 0), // 10
    ...row(6, range(2, 12), 0), // 12
    ...row(8, range(2, 12), 0), // 12
    ...row(10, range(4, 10), 0), // 10
    ...row(12, range(6, 8), 0), // 8
    ...row(14, range(2, 12), 0), // 12
    // Left cap + two right caps at middle y = 7
    { x: 0, y: 7, z: 0 },
    { x: 26, y: 7, z: 0 },
    { x: 28, y: 7, z: 0 },

    // Layer 1 (6×6 = 36 tiles)
    ...range(2, 6).flatMap((y) => row(y, range(8, 6), 1)),
    // Layer 2 (4×4 = 16 tiles)
    ...range(4, 4).flatMap((y) => row(y, range(10, 4), 2)),
    // Layer 3 (2×2 = 4 tiles)
    ...range(6, 2).flatMap((y) => row(y, range(12, 2), 3)),
    // Layer 4 (peak = 1 tile)
    { x: 13, y: 7, z: 4 },
  ];
  return slots;
}

/** Stepped 144-tile Pyramid formation (80 + 42 + 16 + 6 = 144). */
function buildPyramid(): SlotCoord[] {
  const slots: SlotCoord[] = [
    // Layer 0: 10×8 = 80
    ...range(0, 8).flatMap((y) => row(y, range(0, 10), 0)),
    // Layer 1: 7×6 = 42
    ...range(2, 6).flatMap((y) => row(y, range(3, 7), 1)),
    // Layer 2: 4×4 = 16
    ...range(4, 4).flatMap((y) => row(y, range(6, 4), 2)),
    // Layer 3: 3×2 = 6
    ...range(6, 2).flatMap((y) => row(y, range(7, 3), 3)),
  ];
  return slots;
}

/** 144-tile Bridge formation (72 + 44 + 20 + 8 = 144). */
function buildBridge(): SlotCoord[] {
  const slots: SlotCoord[] = [
    // Layer 0: 12×6 = 72
    ...range(0, 6).flatMap((y) => row(y, range(0, 12), 0)),
    // Layer 1: 11×4 = 44
    ...range(2, 4).flatMap((y) => row(y, range(1, 11), 1)),
    // Layer 2: 10×2 = 20
    ...range(4, 2).flatMap((y) => row(y, range(2, 10), 2)),
    // Layer 3: two 2×2 towers = 8
    ...range(4, 2).flatMap((y) => row(y, [2, 4, 18, 20], 3)),
  ];
  return slots;
}

export const SOLITAIRE_LAYOUTS: Readonly<Record<SolitaireLayoutId, SolitaireLayout>> = {
  turtle: { id: "turtle", slots: Object.freeze(buildTurtle()) },
  pyramid: { id: "pyramid", slots: Object.freeze(buildPyramid()) },
  bridge: { id: "bridge", slots: Object.freeze(buildBridge()) },
};

export const SOLITAIRE_LAYOUT_IDS: readonly SolitaireLayoutId[] = [
  "turtle",
  "pyramid",
  "bridge",
];
