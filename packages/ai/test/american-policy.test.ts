import type { AmericanClaim } from "@openmahjong/engine";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AMERICAN_JOKER_TYPE,
  AmericanGame,
  compileCard,
  isAmericanJoker,
  type AmericanCardDefinition,
  type AmericanTile,
} from "@openmahjong/engine";
import {
  createAmericanAiPolicy,
  type AmericanPlayerView,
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
const practiceCard = (
  JSON.parse(readFileSync(practiceCardPath, "utf8")) as { card: AmericanCardDefinition }
).card;
const compiledPracticeCard = compileCard(practiceCard);

function viewFromGame(game: AmericanGame, seat: number): AmericanPlayerView {
  const actor = game.players[seat]!;
  return {
    seat,
    rack: actor.rack,
    exposures: actor.exposures,
    players: game.players.map((p) => ({
      seat: p.seat,
      exposures: p.exposures,
      discards: p.discards,
      rackCount: p.rack.length,
    })),
    wallRemaining: game.wallRemaining,
    compiledCard: game.compiled,
    legalJokerSwaps: game.legalJokerSwaps(seat),
  };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

describe("American Mahjong bot policy (#116)", () => {
  it("never passes Jokers during Charleston and stays deterministic on frozen views", () => {
    const game = new AmericanGame({ seed: "am-bot-charleston", card: practiceCard });
    const bot = createAmericanAiPolicy({ difficulty: "strong" });

    // Inject two Jokers into seat 0's rack to guarantee Charleston encounters them.
    game.players[0]!.rack[0] = { id: 901, type: AMERICAN_JOKER_TYPE, label: "Joker" };
    game.players[0]!.rack[1] = { id: 902, type: AMERICAN_JOKER_TYPE, label: "Joker" };

    const view = deepFreeze(viewFromGame(game, 0));
    const pass1 = bot.chooseCharlestonPass(view, 3, false);
    const pass2 = bot.chooseCharlestonPass(view, 3, false);

    expect(pass1).toEqual(pass2);
    expect(pass1.tileIds).toHaveLength(3);
    expect(pass1.blindCount).toBe(0);
    for (const id of pass1.tileIds) {
      const tile = view.rack.find((t) => t.id === id);
      expect(tile).toBeDefined();
      expect(isAmericanJoker(tile!)).toBe(false);
    }
  });

  it("prefers an on-turn Joker swap when holding a matching natural tile", () => {
    const game = new AmericanGame({ seed: "am-bot-swap", card: practiceCard });
    game.skipCharleston();
    const bot = createAmericanAiPolicy({ difficulty: "strong" });

    // Seat 1 has an exposed pung of 1-Characters containing a Joker.
    game.players[1]!.exposures.push({
      tileType: 0,
      tiles: [
        { id: 10, type: 0, label: "1C" },
        { id: 11, type: 0, label: "1C" },
        { id: 150, type: AMERICAN_JOKER_TYPE, label: "Joker" },
      ],
    });
    // Ensure seat 0 holds a natural 1-Characters tile (type 0).
    game.players[0]!.rack[0] = { id: 12, type: 0, label: "1C" };

    const view = deepFreeze(viewFromGame(game, 0));
    const decision = bot.chooseTurnAction(view);
    expect(decision.type).toBe("joker-swap");
    if (decision.type === "joker-swap") {
      expect(decision.swap.targetSeat).toBe(1);
      expect(decision.swap.naturalTileId).toBe(12);
    }
  });

  it("declares Mahjong immediately when the rack completes a card line", () => {
    const bot = createAmericanAiPolicy({ difficulty: "expert" });
    // Build an exact 14-tile hand for the first hand on the Practice Card.
    const targetVariant = compiledPracticeCard[0]!;
    const rack: AmericanTile[] = [];
    let nextId = 1;
    for (const g of targetVariant.groups) {
      for (let i = 0; i < g.count; i++) {
        rack.push({ id: nextId++, type: g.tileType, label: `T${g.tileType}` });
      }
    }

    const view: AmericanPlayerView = deepFreeze({
      seat: 0,
      rack,
      exposures: [],
      players: [0, 1, 2, 3].map((seat) => ({
        seat,
        exposures: [],
        discards: [],
        rackCount: seat === 0 ? 14 : 13,
      })),
      wallRemaining: 60,
      compiledCard: compiledPracticeCard,
    });

    const turnAction = bot.chooseTurnAction(view);
    expect(turnAction.type).toBe("mahjong");

    // Remove one non-joker tile and offer it as an opponent discard -> claim Mahjong.
    const winningDiscard = rack[rack.length - 1]!;
    const claimView: AmericanPlayerView = deepFreeze({
      ...view,
      rack: rack.slice(0, -1),
    });
    const claimAction = bot.chooseClaimAction(claimView, winningDiscard, 2);
    expect(claimAction.type).toBe("mahjong");
  });

  it("plays a complete 4-bot American Mahjong game cleanly through Charleston and play", () => {
    const game = new AmericanGame({ seed: "am-full-4bot", card: practiceCard });
    const bots = [
      createAmericanAiPolicy({ difficulty: "beginner" }),
      createAmericanAiPolicy({ difficulty: "medium" }),
      createAmericanAiPolicy({ difficulty: "strong" }),
      createAmericanAiPolicy({ difficulty: "expert" }),
    ];

    // Complete Charleston using bot pass decisions.
    let safety = 0;
    while (game.charleston.phase !== "complete" && safety++ < 20) {
      const phase = game.charleston.phase;
      if (phase === "stop-vote") {
        const continueVotes = [0, 1, 2, 3].map((s) =>
          !bots[s]!.shouldStopSecondCharleston({
            seat: s,
            rack: game.charleston.hands[s]!,
            exposures: [],
            players: [0, 1, 2, 3].map((p) => ({
              seat: p,
              exposures: [],
              discards: [],
              rackCount: game.charleston.hands[p]!.length,
            })),
            wallRemaining: game.wallRemaining,
            compiledCard: game.compiled,
          }),
        ) as [boolean, boolean, boolean, boolean];
        game.charleston.submitStopVote(continueVotes);
      } else if (phase === "courtesy-pass") {
        const views = [0, 1, 2, 3].map((s): AmericanPlayerView => ({
          seat: s,
          rack: game.charleston.hands[s]!,
          exposures: [],
          players: [0, 1, 2, 3].map((p) => ({
            seat: p,
            exposures: [],
            discards: [],
            rackCount: game.charleston.hands[p]!.length,
          })),
          wallRemaining: game.wallRemaining,
          compiledCard: game.compiled,
        }));
        const rawCounts = views.map((v, s) => bots[s]!.chooseCourtesyPassCount(v));
        const pair02 = Math.min(rawCounts[0]!, rawCounts[2]!);
        const pair13 = Math.min(rawCounts[1]!, rawCounts[3]!);
        const counts = [pair02, pair13, pair02, pair13];
        const offers = views.map((v, s) =>
          bots[s]!.chooseCharlestonPass(v, counts[s]!, false).tileIds,
        ) as [readonly number[], readonly number[], readonly number[], readonly number[]];
        game.charleston.submitCourtesyPass(offers);
      } else {
        const allowBlind = phase === "first-left" || phase === "second-right";
        const subs = [0, 1, 2, 3].map((s) => {
          const v: AmericanPlayerView = {
            seat: s,
            rack: game.charleston.hands[s]!,
            exposures: [],
            players: [0, 1, 2, 3].map((p) => ({
              seat: p,
              exposures: [],
              discards: [],
              rackCount: game.charleston.hands[p]!.length,
            })),
            wallRemaining: game.wallRemaining,
            compiledCard: game.compiled,
          };
          const decision = bots[s]!.chooseCharlestonPass(v, 3, allowBlind);
          return { tileIds: decision.tileIds, blindCount: decision.blindCount };
        }) as [
          { tileIds: readonly number[]; blindCount: number },
          { tileIds: readonly number[]; blindCount: number },
          { tileIds: readonly number[]; blindCount: number },
          { tileIds: readonly number[]; blindCount: number },
        ];
        game.charleston.submitPass(subs);
      }
    }
    expect(game.charleston.phase).toBe("complete");
    game.finishCharleston();

    // Run up to 160 turns until wall exhaustion or Mahjong.
    let turns = 0;
    while (game.phase === "playing" && turns++ < 160) {
      const seat = game.currentTurn;
      // Dealer starts with 14 tiles; subsequent turns draw to reach 14.
      if (game.turnStage === "draw") {
        const drawn = game.draw(seat);
        if (!drawn) break;
      }

      const decision = bots[seat]!.chooseTurnAction(viewFromGame(game, seat));
      if (decision.type === "mahjong") {
        game.declareMahjong(seat, { isBot: true, fromDiscard: false });
        break;
      }
      if (decision.type === "joker-swap") {
        game.swapJoker(seat, decision.swap.targetSeat, decision.swap.exposureIndex);
        const afterSwap = bots[seat]!.chooseTurnAction(viewFromGame(game, seat));
        if (afterSwap.type === "mahjong") {
          game.declareMahjong(seat, { isBot: true, fromDiscard: false });
          break;
        }
        if (afterSwap.type === "discard") {
          game.discard(seat, afterSwap.tileId);
        }
      } else {
        game.discard(seat, decision.tileId);
      }

      // Let other seats evaluate claim on last discard.
      const last = game.lastDiscard;
      if (!last || game.phase !== "playing") continue;
      const claims: AmericanClaim[] = [];
      for (let offset = 1; offset <= 3; offset++) {
        const claimant = (last.seat + offset) % 4;
        const claim = bots[claimant]!.chooseClaimAction(viewFromGame(game, claimant), last.tile, last.seat);
        if (claim.type === "mahjong" && game.winningHandsFor(claimant, true).length) {
          claims.push({ type: "mahjong", seat: claimant, isBot: true });
        } else if (claim.type === "claim") {
          claims.push({ type: "exposure", seat: claimant, tileIds: claim.tileIds });
        }
      }
      game.resolveClaims(claims);
    }

    expect(turns).toBeGreaterThan(0);
    expect(["playing", "finished"]).toContain(game.phase);
  });
});
