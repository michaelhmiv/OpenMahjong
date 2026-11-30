import { describe, expect, it } from "vitest";
import {
  SOLITAIRE_LAYOUTS,
  SOLITAIRE_LAYOUT_IDS,
  SolitaireGame,
  isSlotFree,
  matchGroupOf,
} from "../src/solitaire/index.js";

describe("Mahjong Solitaire engine (#117)", () => {
  it("defines 144 non-overlapping slots for every layout", () => {
    for (const id of SOLITAIRE_LAYOUT_IDS) {
      const slots = SOLITAIRE_LAYOUTS[id].slots;
      expect(slots.length, `${id} slot count`).toBe(144);
      for (let i = 0; i < slots.length; i++) {
        for (let j = i + 1; j < slots.length; j++) {
          const a = slots[i]!;
          const b = slots[j]!;
          if (a.z === b.z) {
            const overlaps = Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2;
            expect(overlaps, `${id} overlap at z=${a.z}`).toBe(false);
          }
        }
      }
    }
  });

  it("enforces 3D top and bilateral side blocking rules", () => {
    const center = { x: 4, y: 4, z: 0 };
    const left = { x: 2, y: 4, z: 0 };
    const right = { x: 6, y: 4, z: 0 };
    const top = { x: 5, y: 4, z: 1 };

    expect(isSlotFree(center, [center, left])).toBe(true);
    expect(isSlotFree(center, [center, right])).toBe(true);
    expect(isSlotFree(center, [center, left, right])).toBe(false);
    expect(isSlotFree(center, [center, top])).toBe(false);
  });

  it("matches Seasons with any Season and Flowers with any Flower", () => {
    expect(matchGroupOf(34)).toBe(matchGroupOf(37));
    expect(matchGroupOf(38)).toBe(matchGroupOf(41));
    expect(matchGroupOf(34)).not.toBe(matchGroupOf(38));
    expect(matchGroupOf(0)).not.toBe(matchGroupOf(1));
  });

  it("generates deterministic, guaranteed-solvable boards across all 3 layouts", () => {
    for (const layout of SOLITAIRE_LAYOUT_IDS) {
      const g1 = new SolitaireGame(layout, `solitaire-seed-${layout}`);
      const g2 = new SolitaireGame(layout, `solitaire-seed-${layout}`);
      expect(g1.tiles.map((t) => t.type)).toEqual(g2.tiles.map((t) => t.type));
      expect(g1.solution.length).toBe(72);

      // Replaying the generated solution must clear all 144 tiles legally.
      for (const move of g1.solution) {
        expect(g1.match(move.a, move.b)).toBe(true);
      }
      expect(g1.remainingCount).toBe(0);
      expect(g1.status).toBe("won");
    }
  });

  it("supports hint, undo, and deterministic shuffleRemaining", () => {
    const game = new SolitaireGame("turtle", "solitaire-controls");
    const h = game.hint();
    expect(h).not.toBeNull();
    expect(game.match(h!.a, h!.b)).toBe(true);
    expect(game.remainingCount).toBe(142);
    expect(game.canUndo).toBe(true);

    const undone = game.undo();
    expect(undone).toEqual(h);
    expect(game.remainingCount).toBe(144);
    expect(game.canUndo).toBe(false);

    expect(game.shuffleRemaining()).toBe(true);
    expect(game.shufflesUsed).toBe(1);
    expect(game.remainingCount).toBe(144);
  });
});
