/**
 * Expert-tier decision-time budget (#119 finishing): the brief §6
 * budget is <50 ms of compute per AI decision on ordinary hardware.
 * benchmark.test.ts proves it for the default (strong) policy over
 * full games; the expert profile is the heaviest tier — tight
 * defense plus strict closed discipline over the same candidate
 * evaluation — and #121 shipped it unmeasured. This test times the
 * expert policy's turn decision (its discard choice; the policy has
 * no separate chooseDiscard entry point) over fabricated mid- and
 * late-game views chosen for the expensive shapes: multiple riichi
 * threats, tenpai/riichi decisions, open hands, kan options, and a
 * wide 3-shanten candidate field.
 *
 * Assertions follow benchmark.test.ts's lesson: the mean (and p95)
 * are asserted, never the max — tail latencies measure the machine
 * as much as the code on a throttled shared VM.
 */

import { describe, expect, it } from "vitest";
import type { PlayerView, TurnContext } from "@openmahjong/engine";
import { createAiPolicy } from "../src/index.js";
import { makeTurnCtx, makeView, meldOf, resetPool } from "./view-helpers.js";

const expert = createAiPolicy({ difficulty: "expert" });

function decision(view: PlayerView, ctx: TurnContext) {
  // The timed unit is the whole turn decision — discard evaluation
  // dominates it; a case whose best play is a kan still pays for the
  // evaluation before declaring.
  const action = expert.turn(view, ctx);
  expect(["discard", "ankan", "shouminkan", "riichi", "tsumo", "kyuushu"]).toContain(action.type);
  return action;
}

const cases: { name: string; view: PlayerView; ctx: TurnContext }[] = [];
{
  // Late game, two riichi threats, 2-shanten closed hand: the tight
  // defense path prices every candidate against both threats.
  const view = makeView({
    hand: "13m46p24s57s89m1z2z3z4z",
    kyoku: 4,
    honba: 1,
    wallRemaining: 12,
    discards: [undefined, "9m2p3p5s", "2m7p8s1z", undefined],
    riichi: [false, true, true, false],
    scores: [18200, 31400, 27600, 22800],
  });
  cases.push({ name: "late, two riichi threats, 2-shanten", view, ctx: makeTurnCtx({ drawnTile: view.hand.at(-1)! }) });
}
{
  // Late game, tenpai with a riichi decision against one riichi.
  const view = makeView({
    hand: "234m345p678s234s11z",
    kyoku: 3,
    wallRemaining: 8,
    discards: ["5m9p", "1m4p6s2z", undefined, "3s7s"],
    riichi: [false, true, false, false],
    scores: [24100, 30200, 21900, 23800],
  });
  cases.push({
    name: "late, tenpai vs one riichi",
    view,
    ctx: makeTurnCtx({
      drawnTile: view.hand.at(-1)!,
      riichiDiscardIds: view.hand.map((t) => t.id),
    }),
  });
}
{
  // Mid game, open hand (two melds), 1-shanten, one riichi threat.
  resetPool();
  const melds = [meldOf("pon", "7s7s7s", 1), meldOf("chi", "3p4p5p", 2)];
  const view = makeView({
    hand: "456m789p23s",
    melds,
    kyoku: 2,
    wallRemaining: 30,
    discards: [undefined, "1m9s", "4m6p", "8m2s"],
    riichi: [false, true, false, false],
  });
  cases.push({ name: "mid, open 1-shanten vs riichi", view, ctx: makeTurnCtx({ drawnTile: view.hand.at(-1)! }) });
}
{
  // Very late, wall nearly gone, two riichi + sticks on the table.
  const view = makeView({
    hand: "6778m234p99s12345z",
    kyoku: 4,
    honba: 3,
    sticks: 2,
    wallRemaining: 5,
    discards: ["2m5p", "3m6p9s4z", "1p8s5z", "7m"],
    riichi: [false, true, true, false],
    scores: [9800, 35600, 28900, 25700],
  });
  cases.push({ name: "very late, two riichi, low wall", view, ctx: makeTurnCtx({ drawnTile: view.hand.at(-1)! }) });
}
{
  // Mid game, closed dora-heavy hand with an ankan option.
  const view = makeView({
    hand: "5555m345p678s234s5z",
    kyoku: 1,
    wallRemaining: 34,
    doraIndicators: [3],
    discards: [undefined, "1z", "9m", "1p"],
  });
  cases.push({
    name: "mid, closed with ankan option",
    view,
    ctx: makeTurnCtx({ drawnTile: view.hand.at(-1)!, ankanOptions: [4] }),
  });
}
{
  // Early-mid, wide 3-shanten hand: the largest candidate field the
  // ukeire evaluation ever prices.
  const view = makeView({
    hand: "147m258p369s12345z",
    kyoku: 1,
    wallRemaining: 55,
    discards: [undefined, "5z", undefined, "6z"],
  });
  cases.push({ name: "early-mid, wide 3-shanten", view, ctx: makeTurnCtx({ drawnTile: view.hand.at(-1)! }) });
}

describe("expert difficulty decision time", () => {
  it("stays within the 50 ms/decision budget on representative mid/late views", () => {
    const WARMUP = 20;
    const REPS = 300;
    const durations: number[] = [];
    const perCase: string[] = [];
    for (const c of cases) {
      for (let i = 0; i < WARMUP; i++) decision(c.view, c.ctx);
      const start = performance.now();
      for (let i = 0; i < REPS; i++) {
        const t0 = performance.now();
        decision(c.view, c.ctx);
        durations.push(performance.now() - t0);
      }
      perCase.push(`${c.name}: ${((performance.now() - start) / REPS).toFixed(3)}ms`);
    }
    durations.sort((a, b) => a - b);
    const n = durations.length;
    const mean = durations.reduce((a, b) => a + b, 0) / n;
    const p95 = durations[Math.floor(n * 0.95)]!;
    console.log(
      `expert decisions: n=${n} mean=${mean.toFixed(3)}ms p95=${p95.toFixed(3)}ms max=${durations[n - 1]!.toFixed(3)}ms\n  ` +
        perCase.join("\n  "),
    );
    expect(n).toBe(cases.length * REPS);
    expect(mean).toBeLessThan(50);
    expect(p95).toBeLessThan(50);
  }, 120_000);
});
