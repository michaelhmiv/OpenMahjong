import { describe, expect, it } from "vitest";
import {
  AMERICAN_TILES, AMERICAN_JOKER, AmericanGame, PRACTICE_CARD,
  matchAmericanHand, routeAmericanPass, scoreAmericanWin,
  type AmericanHand,
} from "../src/index.js";

const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const winds = { E: 27, S: 28, W: 29, N: 30 };
const dragons = { white: 31, green: 32, red: 33 };

function fixture(hand: AmericanHand, suit: number[]) {
  const free = [...AMERICAN_TILES];
  const take = (type: number) => {
    const index = free.findIndex(tile => tile.type === type);
    return index < 0 ? undefined : free.splice(index, 1)[0]!.id;
  };
  const groups = hand.groups.map(group => ({
    count: group.count,
    face: group.kind === "number" ? suit[group.suit]! * 9 + group.rank - 1
      : group.kind === "wind" ? winds[group.wind]
      : group.kind === "dragon" ? dragons[group.dragon] : 34,
    tiles: [] as number[],
  }));
  for (const group of [...groups].sort((a, b) => a.count - b.count)) {
    for (let i = 0; i < group.count; i++) {
      const id = take(group.face) ?? (group.count >= 3 ? take(AMERICAN_JOKER) : undefined);
      if (id === undefined) throw new Error("Fixture cannot reserve its naturals");
      group.tiles.push(id);
    }
  }
  return groups;
}

describe("American Practice Card matching", () => {
  it("has 152 unique physical tiles and no red fives", () => {
    expect(new Set(AMERICAN_TILES.map(tile => tile.id)).size).toBe(152);
    expect(AMERICAN_TILES.filter(tile => tile.type === 34)).toHaveLength(8);
    expect(AMERICAN_TILES.filter(tile => tile.type === 35)).toHaveLength(8);
    expect(AMERICAN_TILES.some(tile => tile.red)).toBe(false);
  });

  it.each(PRACTICE_CARD.hands)("matches $id under all suit assignments", hand => {
    for (const suits of perms) {
      const groups = fixture(hand, suits);
      const tiles = groups.flatMap(group => group.tiles);
      const claimIndex = groups.findIndex(group => group.count >= 3);
      expect(matchAmericanHand(tiles)).toContain(hand);
      expect(matchAmericanHand(tiles.slice(1))).toEqual([]);
      expect(matchAmericanHand([tiles[1]!, ...tiles.slice(1)])).toEqual([]);
      if (claimIndex < 0) continue;
      const exposure = groups[claimIndex]!;
      const remaining = groups.filter((_, index) => index !== claimIndex).flatMap(group => group.tiles);
      expect(matchAmericanHand(remaining, [exposure]).includes(hand)).toBe(hand.exposure === "X");
    }
  });

  it("reserves natural tiles for pairs even where other groups accept a joker", () => {
    const hand = PRACTICE_CARD.hands.find(line => line.id === "IB-2")!;
    const groups = fixture(hand, perms[0]!);
    const pair = groups.find(group => group.count === 2)!;
    const tiles = groups.flatMap(group => group.tiles);
    const replaced = tiles.map(tile => tile === pair.tiles[0] ? 151 : tile);
    // Use a line whose non-flower pair cannot borrow naturals from a pung.
    const singlePair = PRACTICE_CARD.hands.find(line => line.id === "SP-1")!;
    const noJoker = fixture(singlePair, perms[0]!).flatMap(group => group.tiles);
    expect(matchAmericanHand([151, ...noJoker.slice(1)])).not.toContain(singlePair);
    const distinctPair = hand.groups.filter(group => group.count === 2).length;
    if (distinctPair && pair.face !== 34) expect(matchAmericanHand(replaced)).not.toContain(hand);
    const flowerGroups = groups.filter(group => group.face === 34);
    expect(flowerGroups.length).toBeGreaterThan(0);
  });

  it("checks exposed group size and fixes winds and dragons", () => {
    const hand = PRACTICE_CARD.hands.find(line => line.id === "WD-1")!;
    const groups = fixture(hand, perms[0]!);
    const group = groups.find(entry => entry.count >= 3)!;
    const remaining = groups.filter(entry => entry !== group).flatMap(entry => entry.tiles);
    expect(matchAmericanHand(remaining, [{ ...group, face: 25 }])).not.toContain(hand);
    expect(matchAmericanHand([...remaining, group.tiles[0]!], [{ ...group, tiles: group.tiles.slice(1) }])).not.toContain(hand);
  });

  it("applies card bonuses and payer multipliers in order", () => {
    const plain = PRACTICE_CARD.hands[0]!;
    expect(scoreAmericanWin(plain, 0, 2, true)).toEqual({
      base: 25, value: 50,
      payments: [{ from: 1, to: 0, amount: 50 }, { from: 2, to: 0, amount: 100 }, { from: 3, to: 0, amount: 50 }],
    });
    const concealed = PRACTICE_CARD.hands.find(line => line.section === "singles-and-pairs")!;
    expect(scoreAmericanWin(concealed, 0, null, true).payments.map(payment => payment.amount))
      .toEqual(Array(3).fill(concealed.value * 2));
  });
});

describe("Charleston", () => {
  it("routes right, across and left, forwards hidden slots, and handles every seat going blind", () => {
    const packets = [[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12]];
    expect(routeAmericanPass(packets, "right")).toEqual([packets[3], packets[0], packets[1], packets[2]]);
    expect(routeAmericanPass(packets, "across")).toEqual([packets[2], packets[3], packets[0], packets[1]]);
    expect(routeAmericanPass(packets, "left")).toEqual([packets[1], packets[2], packets[3], packets[0]]);
    expect(routeAmericanPass([[1, 2, 3], [], [7, 8], [10]], "right")).toEqual([[10, 8, 3], [], [1, 2], [7]]);
    expect(routeAmericanPass([[], [], [], []], "left")).toEqual([[], [], [], []]);
  });

  it.each([true, false])("preserves deals and honors voting and courtesy (second Charleston %s)", proceed => {
    const game = new AmericanGame("charleston-test");
    const phases: string[] = [];
    expect(() => game.act({ type: "pass-tiles", tiles: [] })).toThrow();
    for (let view = game.view(); view.phase.kind !== "turn"; view = game.view()) {
      const { phase, actor, rack, players, dealer } = view;
      expect(players.map(player => player.count)).toEqual([0, 1, 2, 3].map(seat => seat === dealer ? 14 : 13));
      expect(view.wall).toBe(99);
      const naturals = rack.filter(id => AMERICAN_TILES[id]!.type !== AMERICAN_JOKER);
      if (actor === 0) phases.push(phase.kind === "pass" ? phase.direction : phase.kind);
      if (phase.kind === "pass") {
        expect(phase.blind).toBe(phase.index === 2 || phase.index === 5);
        const joker = rack.find(id => AMERICAN_TILES[id]!.type === AMERICAN_JOKER);
        if (joker !== undefined) expect(() => game.act({ type: "pass-tiles", tiles: [joker, ...naturals.slice(0, 2)] })).toThrow();
        game.act({ type: "pass-tiles", tiles: naturals.slice(0, phase.blind ? actor : 3) });
      } else if (phase.kind === "vote") {
        game.act({ type: "second-charleston", proceed: actor === 0 ? proceed : true });
      } else if (phase.kind === "courtesy") {
        game.act({ type: "courtesy", tiles: naturals.slice(0, actor) });
      } else throw new Error("unexpected phase");
    }
    expect(phases).toEqual(proceed
      ? ["right", "across", "left", "vote", "left", "across", "right", "courtesy"]
      : ["right", "across", "left", "vote", "courtesy"]);
    expect(game.view().actor).toBe(game.view().dealer);
  });
});

describe("American claims and exchanges", () => {
  it("lets the winning claim beat an earlier exposure on the last discard", () => {
    const game = new AmericanGame("claim-precedence");
    const cardLine = PRACTICE_CARD.hands.find(hand => hand.id === "EV-1")!;
    const tiles = fixture(cardLine, perms[0]!).flatMap(group => group.tiles);
    const winningDiscard = tiles.shift()!;
    game["players"][0].rack = [winningDiscard];
    game["players"][1].rack = [7, 151];
    game["players"][2].rack = tiles;
    game["players"][3].rack = [];
    game["actor"] = 0;
    game["wall"] = [];
    game["phase"] = { kind: "turn" };
    game.act({ type: "discard", tile: winningDiscard });
    expect(game.view().actor).toBe(1);
    game.act({ type: "claim", tiles: [7, 151] });
    expect(game.view().actor).toBe(2);
    game.act({ type: "mahjong", hand: cardLine.id });
    const view = game.view();
    expect(view.phase.kind).toBe("hand-end");
    expect(view.results[0]?.win).toMatchObject({ winner: 2, discarder: 0, hand: cardLine.id });
    expect(view.players[1]!.exposures).toHaveLength(0);
  });

  it("swaps a matching natural with the exact joker and freezes dead exposures", () => {
    const game = new AmericanGame("joker-exchange");
    game["players"][0].rack = [6, 12];
    game["players"][1].exposures = [{ face: 1, tiles: [4, 5, 151] }];
    game["players"][2].exposures = [{ face: 1, tiles: [7, 148, 149] }];
    game["players"][2].dead = true;
    game["actor"] = 0;
    game["phase"] = { kind: "turn" };
    const swap = { type: "exchange", natural: 6, owner: 1, group: 0, joker: 151 } as const;
    expect(game.view().actions).toContainEqual(swap);
    expect(() => game.act({ ...swap, owner: 2, joker: 148 })).toThrow();
    expect(() => game.act({ ...swap, natural: 12 })).toThrow();
    game.act(swap);
    expect(game.view().players[1]!.exposures[0]!.tiles).toEqual([4, 5, 6]);
    expect(game.view().rack).toEqual([151, 12]);
  });

  it("marks a physically valid but incompatible exposure dead", () => {
    const game = new AmericanGame("dead-exposure");
    game["players"][0].rack = [0];
    game["players"][1].rack = [1, 2, 3, 150];
    game["players"][2].rack = [];
    game["players"][3].rack = [];
    game["wall"] = [8];
    game["actor"] = 0;
    game["phase"] = { kind: "turn" };
    // South's prior exposure allows card lines, none of which can
    // contain the additional quint of this specific 1.
    game["players"][1].exposures = [{ face: 5, tiles: [20, 21, 22, 23] }];
    game.act({ type: "discard", tile: 0 });
    game.act({ type: "claim", tiles: [1, 2, 3, 150] });
    expect(game.view().players[1]!.dead).toBe(true);
    expect(game.view().actor).toBe(2);
  });
});
