import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AMERICAN_FLOWER_TYPE,
  AMERICAN_JOKER_TYPE,
  AMERICAN_TILE_COUNT,
  AmericanGame,
  CharlestonSession,
  analyzeOpponentExposures,
  buildAmericanTileSet,
  compileCard,
  rankSuggestedHands,
  validateCardDefinition,
  type AmericanCardDefinition,
  type AmericanTile,
} from "../src/index.js";

const practiceCardPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "engine",
  "src",
  "american",
  "practice-card.json",
);
const PRACTICE_CARD: AmericanCardDefinition = (
  JSON.parse(readFileSync(practiceCardPath, "utf8")) as { card: AmericanCardDefinition }
).card;

describe("American Mahjong 152-tile engine & card tooling (#116)", () => {
  it("builds a valid 152-tile deck with 8 flowers and 8 jokers", () => {
    const tiles = buildAmericanTileSet();
    expect(tiles.length).toBe(AMERICAN_TILE_COUNT);
    expect(tiles.filter((t) => t.type === AMERICAN_FLOWER_TYPE).length).toBe(8);
    expect(tiles.filter((t) => t.type === AMERICAN_JOKER_TYPE).length).toBe(8);
    expect(new Set(tiles.map((t) => t.id)).size).toBe(152);
  });

  it("validates the shipped 40-hand Practice Card and rejects infeasible custom cards", () => {
    const res = validateCardDefinition(PRACTICE_CARD);
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);

    const invalid = validateCardDefinition({
      label: "Broken",
      sections: [],
      hands: [
        {
          id: "BAD-1",
          section: "bad",
          notation: "11 11 11",
          value: 25,
          exposure: "C",
          minJokers: 0,
          suitsUsed: 1,
          description: "Too many natural pairs of 1s",
          groups: [
            { count: 2, kind: "number", rank: 1, suit: 0 },
            { count: 2, kind: "number", rank: 1, suit: 0 },
            { count: 2, kind: "number", rank: 1, suit: 0 },
            { count: 8, kind: "flower" },
          ],
        },
      ],
    });
    expect(invalid.valid).toBe(false);
  });

  it("ranks suggested hands by exact proximity and forbids Jokers in pairs/singles", () => {
    const compiled = compileCard(PRACTICE_CARD);
    // EV-1: 222 444 6666 8888 (suit 0 = Craks: types 1, 3, 5, 7) with 2 Jokers in the kongs
    const rack: AmericanTile[] = [
      { id: 1, type: 1 }, { id: 2, type: 1 }, { id: 3, type: 1 },
      { id: 4, type: 3 }, { id: 5, type: 3 }, { id: 6, type: 3 },
      { id: 7, type: 5 }, { id: 8, type: 5 }, { id: 9, type: 5 }, { id: 10, type: AMERICAN_JOKER_TYPE },
      { id: 11, type: 7 }, { id: 12, type: 7 }, { id: 13, type: 7 }, { id: 14, type: AMERICAN_JOKER_TYPE },
    ];
    const top = rankSuggestedHands(rack, [], compiled, 3);
    expect(top[0]!.hand.id).toBe("EV-1");
    expect(top[0]!.tilesAway).toBe(0);
    expect(top[0]!.isWin).toBe(true);
    expect(top[0]!.jokersUsed).toBe(2);

    // SP-1 is all pairs: substituting a Joker for a missing pair tile must NOT count as a win.
    const sp1WithJoker: AmericanTile[] = [
      { id: 1, type: 0 }, { id: 2, type: AMERICAN_JOKER_TYPE },
      { id: 3, type: 10 }, { id: 4, type: 10 },
      { id: 5, type: 20 }, { id: 6, type: 20 },
      { id: 7, type: 4 }, { id: 8, type: 4 },
      { id: 9, type: 15 }, { id: 10, type: 15 },
      { id: 11, type: 26 }, { id: 12, type: 26 },
      { id: 13, type: AMERICAN_FLOWER_TYPE }, { id: 14, type: AMERICAN_FLOWER_TYPE },
    ];
    const sp1 = rankSuggestedHands(sp1WithJoker, [], compiled, 40).find((s) => s.hand.id === "SP-1")!;
    expect(sp1.tilesAway).toBe(1);
    expect(sp1.isWin).toBe(false);
  });

  it("filters likely opponent target hands from exposed melds", () => {
    const compiled = compileCard(PRACTICE_CARD);
    // Quint of 5s (5 tiles) narrows strictly to Quint-section hands containing a 5-tile number group
    const candidates = analyzeOpponentExposures(
      [
        {
          tileType: 4,
          tiles: [
            { id: 1, type: 4 },
            { id: 2, type: 4 },
            { id: 3, type: 4 },
            { id: 4, type: 4 },
            { id: 5, type: AMERICAN_JOKER_TYPE },
          ],
        },
      ],
      compiled,
    );
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.some((h) => h.id === "QT-1")).toBe(true);
    expect(candidates.every((h) => h.exposure === "X")).toBe(true);
  });

  it("runs full Charleston with blind pass, stop vote, courtesy pass, and blocks Joker passes", () => {
    const deck = buildAmericanTileSet();
    const dealt: [AmericanTile[], AmericanTile[], AmericanTile[], AmericanTile[]] = [
      deck.slice(0, 14),
      deck.slice(14, 27),
      deck.slice(27, 40),
      deck.slice(40, 53),
    ];
    const session = new CharlestonSession(dealt);

    const pick3 = (seat: number) =>
      session.hands[seat]!.filter((t) => t.type !== AMERICAN_JOKER_TYPE).slice(0, 3).map((t) => t.id);

    expect(session.submitPass([
      { tileIds: pick3(0) },
      { tileIds: pick3(1) },
      { tileIds: pick3(2) },
      { tileIds: pick3(3) },
    ])).toBe("first-across");

    expect(session.submitPass([
      { tileIds: pick3(0) },
      { tileIds: pick3(1) },
      { tileIds: pick3(2) },
      { tileIds: pick3(3) },
    ])).toBe("first-left");

    // Blind pass 1 tile on first-left for seat 0
    expect(session.submitPass([
      { tileIds: pick3(0).slice(0, 2), blindCount: 1 },
      { tileIds: pick3(1) },
      { tileIds: pick3(2) },
      { tileIds: pick3(3) },
    ])).toBe("stop-vote");

    // Seat 2 votes stop -> skips second Charleston straight to courtesy-pass
    expect(session.submitStopVote([true, true, false, true])).toBe("courtesy-pass");

    expect(session.submitCourtesyPass([
      pick3(0).slice(0, 2),
      [],
      pick3(2).slice(0, 1),
      [],
    ])).toBe("complete");

    // Exact 53-tile conservation
    expect(session.hands[0].length).toBe(14);
    expect(session.hands[1].length).toBe(13);
    expect(session.hands[2].length).toBe(13);
    expect(session.hands[3].length).toBe(13);

    // Passing a Joker must throw
    const withJoker = new CharlestonSession([
      [...deck.slice(0, 13), deck[151]!], // id 151 is a Joker
      deck.slice(14, 27),
      deck.slice(27, 40),
      deck.slice(40, 53),
    ]);
    expect(() =>
      withJoker.submitPass([
        { tileIds: [deck[151]!.id, deck[0]!.id, deck[1]!.id] },
        { tileIds: deck.slice(14, 17).map((t) => t.id) },
        { tileIds: deck.slice(27, 30).map((t) => t.id) },
        { tileIds: deck.slice(40, 43).map((t) => t.id) },
      ]),
    ).toThrow(/Joker/);
  });

  it("supports on-turn Joker swapping and continueAfterBotWin practice toggle", () => {
    const game = new AmericanGame({
      seed: "american-swap-test",
      card: PRACTICE_CARD,
      continueAfterBotWin: true,
    });
    game.skipCharleston();

    // Seed seat 1 with an exposed pung of 2-Craks (type 1) containing a Joker,
    // and seat 0 (active turn) with a natural 2-Crak.
    game.players[1]!.exposures.push({
      tileType: 1,
      tiles: [
        { id: 1001, type: 1 },
        { id: 1002, type: 1 },
        { id: 1003, type: AMERICAN_JOKER_TYPE },
      ],
    });
    const naturalTile: AmericanTile = { id: 1004, type: 1 };
    game.players[0]!.rack.push(naturalTile);

    const swaps = game.legalJokerSwaps(0);
    expect(swaps.some((s) => s.targetSeat === 1 && s.exposureIndex === 0)).toBe(true);

    const takenJoker = game.swapJoker(0, 1, 0);
    expect(takenJoker.type).toBe(AMERICAN_JOKER_TYPE);
    expect(game.players[0]!.rack.some((t) => t.id === 1003)).toBe(true);
    expect(game.players[1]!.exposures[0]!.tiles.every((t) => t.type === 1)).toBe(true);

    // Advance the game to the bot's discard stage before installing its fixture.
    for (const seat of [0, 1]) {
      if (game.turnStage === "draw") game.draw(seat);
      game.discard(seat, game.players[seat]!.rack[0]!.id);
      game.resolveClaims([]);
    }
    game.draw(2);
    game.players[2]!.rack = [
      { id: 201, type: 1 }, { id: 202, type: 1 }, { id: 203, type: 1 },
      { id: 204, type: 3 }, { id: 205, type: 3 }, { id: 206, type: 3 },
      { id: 207, type: 5 }, { id: 208, type: 5 }, { id: 209, type: 5 }, { id: 210, type: 5 },
      { id: 211, type: 7 }, { id: 212, type: 7 }, { id: 213, type: 7 }, { id: 214, type: 7 },
    ];
    const win = game.declareMahjong(2, { isBot: true });
    expect(win.hand.id).toBe("EV-1");
    expect(win.jokerless).toBe(true);
    expect(game.phase).toBe("playing");
    expect(game.players[2]!.wonInPractice).toBe(true);
    expect(() => game.declareMahjong(2, { isBot: true })).toThrow(/valid Mahjong/);
    expect(game.players.reduce((sum, p) => sum + p.score, 0)).toBe(0);
  });
});
