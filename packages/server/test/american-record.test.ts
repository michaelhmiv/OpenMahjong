import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { AMERICAN_RULESET, PRACTICE_CARD_VERSION } from "@openmahjong/engine";
import { MemoryStore } from "../src/memory-store.js";
import { validateGame, validateResume } from "../src/validate.js";

it("accepts American solo records and resume, isolates history, and validates identity", async () => {
  const id = randomUUID();
  const log = {
    v: 4, variant: "american", length: "east", seed: "server-fixture", id, humanSeat: 0,
    cardVersion: PRACTICE_CARD_VERSION, engineVersion: 1, aiVersion: 1,
    ruleset: { id: AMERICAN_RULESET, version: 1 },
    decisions: [{ type: "pass-tiles", tiles: [1, 2, 3] }],
  };
  const finishedAt = "2026-11-30T19:30:00Z";
  const row = {
    id, variant: "american", length: "east", placement: 2, score: -15, finishedAt, log,
    stats: { hands: 4, riichi: 0, dealIns: 1, handsWon: 1, winPoints: 100 },
  };
  const store = new MemoryStore();
  const user = await store.upsertUser({ googleSub: "american-user", name: "American test", avatarUrl: null });
  await store.insertGame(user.id, validateGame(row));
  await store.insertGame(user.id, validateGame(row));
  expect(await store.listGames(user.id, 10)).toEqual([expect.objectContaining({ id, variant: "american" })]);
  expect((await store.getStats(user.id, "american")).games).toBe(1);
  expect((await store.getStats(user.id, "riichi")).games).toBe(0);
  expect(validateResume({ state: log, savedAt: finishedAt }).state).toEqual(log);
  expect(() => validateGame({ ...row, variant: "riichi" })).toThrow();
  expect(() => validateGame({ ...row, id: randomUUID() })).toThrow();
  expect(() => validateGame({ ...row, length: "full" })).toThrow();
  expect(() => validateResume({ state: { ...log, cardVersion: 2 }, savedAt: finishedAt })).toThrow();
  expect(() => validateGame({ ...row, log: { ...log, decisions: [{ type: "pass-tiles", tiles: [1, 1, 2] }] } })).toThrow();
});
