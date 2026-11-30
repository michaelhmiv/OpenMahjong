import { describe, expect, it } from "vitest";
import {
  PRACTICE_CARD,
  rankPracticeCardHands,
  type PracticeRackTile,
} from "../src/education/american-card.js";

const copies = (tile: PracticeRackTile, count: number): PracticeRackTile[] =>
  Array.from({ length: count }, () => tile);
const number = (suit: 0 | 1 | 2, rank: number, count: number) =>
  copies({ kind: "number", suit, rank }, count);
const jokers = (count: number) => copies({ kind: "joker" }, count);
const flowers = (count: number) => copies({ kind: "flower" }, count);
const suggestion = (handId: string, rack: readonly PracticeRackTile[]) =>
  rankPracticeCardHands(rack).find((match) => match.handId === handId);

describe("Practice Card rack proximity", () => {
  it("gives a complete rack zero distance for each original Practice Card hand", () => {
    for (const hand of PRACTICE_CARD.hands) {
      const rack = hand.groups.flatMap(({ count, ...tile }) =>
        tile.kind === "flower" ? flowers(count) : [
          ...copies(tile, Math.min(count, 4)), ...jokers(Math.max(count - 4, 0)),
        ],
      );
      expect(suggestion(hand.id, rack), hand.id).toMatchObject({
        tilesNeeded: 0,
        jokersUsed: hand.minJokers,
      });
    }
  });

  it("ranks close hands first using a single consistent permutation of suit roles", () => {
    const rack = Object.freeze([
      ...number(2, 2, 3), ...number(0, 3, 3), ...number(2, 4, 3),
      ...number(2, 5, 3), ...number(2, 6, 2),
    ]);
    // RN-3's first two groups must use the same suit; its last three
    // must stay in a different suit. Groups cannot choose independently.
    expect(suggestion("RN-3", rack)).toEqual({
      handId: "RN-3", suitAssignment: [0, 2, 1], tilesNeeded: 3, jokersUsed: 0,
    });
    const ranking = rankPracticeCardHands(rack);
    expect(ranking[0]?.tilesNeeded).toBe(3);
    const distances = ranking.map((match) => match.tilesNeeded);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    expect(rankPracticeCardHands([...rack].reverse())).toEqual(ranking);
  });

  it("keeps a split hand first as the rack gains its missing tile", () => {
    const rack = [
      ...number(1, 2, 2), ...number(2, 4, 3), ...number(1, 6, 3),
      ...number(2, 8, 4), ...number(1, 8, 1),
    ];
    expect(suggestion("EV-1", rack)?.tilesNeeded).toBe(7);
    expect(rankPracticeCardHands(rack)[0]).toEqual({
      handId: "EV-2", suitAssignment: [1, 2, 0], tilesNeeded: 1, jokersUsed: 0,
    });
    expect(rankPracticeCardHands([...rack, ...number(1, 8, 1)])[0]).toMatchObject({
      handId: "EV-2", tilesNeeded: 0,
    });
  });

  it("prefers an equally close suit assignment that needs fewer rack jokers", () => {
    const rack = [...number(0, 2, 3), ...number(1, 4, 1), ...number(2, 4, 2), ...jokers(8)];
    expect(suggestion("RN-3", rack)).toEqual({
      handId: "RN-3", suitAssignment: [0, 2, 1], tilesNeeded: 2, jokersUsed: 7,
    });
  });

  it("reserves naturals for a pair before using jokers in a larger group of the same tile", () => {
    // IB-2 uses a flower pair and a flower pung. Two flowers + three
    // jokers fill both groups; one flower + four jokers leave a gap.
    const naturalNumbers = [
      ...number(0, 5, 3), ...number(1, 6, 3), ...number(1, 7, 2), ...number(0, 8, 1),
    ];
    expect(suggestion("IB-2", [...naturalNumbers, ...flowers(2), ...jokers(3)]))
      .toMatchObject({ tilesNeeded: 0, jokersUsed: 3 });
    expect(suggestion("IB-2", [...naturalNumbers, ...flowers(1), ...jokers(4)]))
      .toMatchObject({ tilesNeeded: 1, jokersUsed: 3 });
  });

  it("does not let jokers fill singles or pairs", () => {
    expect(suggestion("SP-2", jokers(8))).toMatchObject({ tilesNeeded: 14, jokersUsed: 0 });
    // QT-4 needs a natural flower singleton and a natural pair of 8s.
    const rack = [...copies({ kind: "dragon", dragon: "green" }, 4),
      ...copies({ kind: "wind", wind: "N" }, 3), ...copies({ kind: "wind", wind: "E" }, 3),
      ...number(0, 8, 2), ...jokers(2)];
    expect(suggestion("QT-4", rack)).toMatchObject({ tilesNeeded: 1, jokersUsed: 1 });
  });

  it("returns all hands in printed order when an empty rack ties them", () => {
    expect(rankPracticeCardHands([])).toEqual(
      PRACTICE_CARD.hands.map(({ id }) => ({
        handId: id, tilesNeeded: 14, jokersUsed: 0, suitAssignment: [0, 1, 2],
      })),
    );
  });

  it("rejects impossible rack sizes, tile counts, ranks, and suits", () => {
    expect(() => rankPracticeCardHands([...flowers(8), ...jokers(7)])).toThrow(RangeError);
    expect(() => rankPracticeCardHands(jokers(9))).toThrow(RangeError);
    expect(() => rankPracticeCardHands(flowers(9))).toThrow(RangeError);
    expect(() => rankPracticeCardHands(number(2, 3, 5))).toThrow(RangeError);
    expect(() => rankPracticeCardHands(number(0, 2.5, 1))).toThrow(RangeError);
    expect(() => rankPracticeCardHands(number(3 as 0 | 1 | 2, 2, 1))).toThrow(RangeError);
  });
});
