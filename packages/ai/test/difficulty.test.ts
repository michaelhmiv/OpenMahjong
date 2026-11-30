import { describe, expect, it } from "vitest";
import { Game, VariantGame } from "@openmahjong/engine";
import {
  BOT_DIFFICULTIES,
  DEFAULT_BOT_DIFFICULTY,
  createAiPolicy,
  createVariantPolicy,
  normalizeBotDifficulty,
} from "../src/index.js";
import { makeCallCtx, makeTurnCtx, makeView, tilesOf } from "./view-helpers.js";

describe("bot difficulty profiles (#119)", () => {
  it("normalizes unknown values to the default strong tier", () => {
    expect(DEFAULT_BOT_DIFFICULTY).toBe("strong");
    expect(normalizeBotDifficulty(undefined)).toBe("strong");
    expect(normalizeBotDifficulty("invalid")).toBe("strong");
    for (const tier of BOT_DIFFICULTIES) {
      expect(normalizeBotDifficulty(tier)).toBe(tier);
    }
  });

  it("keeps strong bit-for-bit identical to default createAiPolicy()", () => {
    const base = new Game({
      seed: "diff-strong-parity",
      length: "east",
      policies: createAiPolicy(),
    }).run();
    const explicit = new Game({
      seed: "diff-strong-parity",
      length: "east",
      policies: createAiPolicy({ difficulty: "strong" }),
    }).run();
    expect(explicit.scores).toEqual(base.scores);
    expect(explicit.events.length).toBe(base.events.length);
  });

  it("is strictly deterministic and legal across all 4 Riichi tiers", () => {
    for (const difficulty of BOT_DIFFICULTIES) {
      const seed = `riichi-det-${difficulty}`;
      const run1 = new Game({
        seed,
        length: "east",
        policies: createAiPolicy({ difficulty }),
      }).run();
      const run2 = new Game({
        seed,
        length: "east",
        policies: createAiPolicy({ difficulty }),
      }).run();
      expect(run1.scores).toEqual(run2.scores);
      expect(run1.events.length).toBe(run2.events.length);
      expect(run1.scores.reduce((a, b) => a + b, 0)).toBe(100_000);
    }
  });

  it("separates beginner defense and call discipline from strong/expert", () => {
    // 2-shanten hand facing a riichi threat with a genbutsu tile (9m) in hand:
    // strong/expert fold to genbutsu; beginner ignores the riichi threat.
    const view = makeView({
      hand: "13m46p24s57s89m1z2z3z4z",
      discards: [undefined, "9m2p", undefined, undefined],
      riichi: [false, true, false, false],
    });
    const ctx = makeTurnCtx({ drawnTile: view.hand[view.hand.length - 1]! });
    const strongAction = createAiPolicy({ difficulty: "strong" }).turn(view, ctx);
    const expertAction = createAiPolicy({ difficulty: "expert" }).turn(view, ctx);
    expect(strongAction.type).toBe("discard");
    expect(expertAction.type).toBe("discard");
    const genbutsuIds = new Set(view.hand.filter((t) => t.type === 8).map((t) => t.id));
    if (strongAction.type === "discard") expect(genbutsuIds.has(strongAction.tileId)).toBe(true);
    if (expertAction.type === "discard") expect(genbutsuIds.has(expertAction.tileId)).toBe(true);

    // Closed hand with dora potential offered a non-yakuhai pon at 2-shanten:
    // beginner calls eagerly while strong/expert stay closed.
    const callView = makeView({
      hand: "22m45p67s89s1z2z3z5m5m",
      doraIndicators: [3],
    });
    const tile = tilesOf("2m")[0]!;
    const callCtx = makeCallCtx({ tile, fromSeat: 2, canPon: true, callStage: "pon-kan" });
    expect(createAiPolicy({ difficulty: "beginner" }).call(callView, callCtx).type).toBe("pon");
    expect(createAiPolicy({ difficulty: "strong" }).call(callView, callCtx).type).toBe("pass");
    expect(createAiPolicy({ difficulty: "expert" }).call(callView, callCtx).type).toBe("pass");
  });

  it("runs deterministic legal variant matches across all 4 tiers", () => {
    for (const difficulty of BOT_DIFFICULTIES) {
      const policy = createVariantPolicy({ difficulty });
      const runOnce = () => {
        const game = new VariantGame({
          seed: `hk-diff-${difficulty}`,
          variant: "hong-kong",
          length: "east",
        });
        const it = game.play();
        let next = it.next();
        while (!next.done) {
          const req = next.value;
          const action =
            req.kind === "turn"
              ? policy.turn(req.view, req.context)
              : policy.call(req.view, req.context);
          next = it.next(action);
        }
        return next.value.finalScores;
      };
      expect(runOnce()).toEqual(runOnce());
    }
  });
});
