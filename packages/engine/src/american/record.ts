import { PRACTICE_CARD_VERSION } from "./card.js";
import { AmericanGame, normalizeAmericanAction, type AmericanAction, type AmericanHandResult } from "./game.js";

export const AMERICAN_RULESET = "openmahjong-american-practice-card";

export interface AmericanReplay {
  readonly v: 4;
  readonly variant: "american";
  readonly engineVersion: 1;
  readonly aiVersion: 1;
  readonly cardVersion: typeof PRACTICE_CARD_VERSION;
  readonly ruleset: { readonly id: typeof AMERICAN_RULESET; readonly version: 1 };
  readonly length: "east";
  readonly seed: string;
  readonly id: string;
  readonly humanSeat: number;
  readonly decisions: readonly AmericanAction[];
}

export function validateAmericanReplay(input: unknown): AmericanReplay {
  if (!input || typeof input !== "object") throw new Error("Invalid American replay");
  const raw = input as Record<string, unknown>;
  const ruleset = raw["ruleset"] as Record<string, unknown> | null;
  if (raw["v"] !== 4 || raw["variant"] !== "american" || raw["engineVersion"] !== 1 ||
      raw["aiVersion"] !== 1 || raw["cardVersion"] !== PRACTICE_CARD_VERSION ||
      ruleset?.["id"] !== AMERICAN_RULESET || ruleset["version"] !== 1 || raw["length"] !== "east") {
    throw new Error("Unsupported American rules or card version");
  }
  const seed = raw["seed"], id = raw["id"], humanSeat = raw["humanSeat"], decisions = raw["decisions"];
  if (typeof seed !== "string" || !seed.length || seed.length > 128 ||
      typeof id !== "string" || !id.length || id.length > 128 ||
      typeof humanSeat !== "number" || !Number.isInteger(humanSeat) || humanSeat < 0 || humanSeat > 3 ||
      !Array.isArray(decisions) || decisions.length > 5_000) throw new Error("Invalid American replay context");
  return {
    v: 4, variant: "american", engineVersion: 1, aiVersion: 1, cardVersion: PRACTICE_CARD_VERSION,
    ruleset: { id: AMERICAN_RULESET, version: 1 }, length: "east", seed, id, humanSeat,
    decisions: Array.from(decisions, normalizeAmericanAction),
  };
}

export function restoreAmericanGame(replay: AmericanReplay): AmericanGame {
  const game = new AmericanGame(replay.seed, replay.humanSeat);
  for (const action of replay.decisions) game.act(action);
  return game;
}

export function americanStandings(result: AmericanHandResult) {
  const sorted = result.totals.map((points, seat) => ({ seat, points }))
    .sort((a, b) => b.points - a.points);
  return sorted.map(entry => ({ ...entry, rank: sorted.findIndex(other => other.points === entry.points) + 1 }));
}
