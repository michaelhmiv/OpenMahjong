/**
 * Selectable bot difficulty profiles (#119).
 *
 * Every tier operates strictly on the public `PlayerView` with zero
 * unseeded randomness: any tie/noise selection derives from a
 * deterministic FNV-1a hash of public table state so seeded games and
 * replays remain 100% reproducible.
 */

import type { PlayerView } from "@openmahjong/engine";

export const BOT_DIFFICULTIES = [
  "beginner",
  "medium",
  "strong",
  "expert",
] as const;

export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];

export const DEFAULT_BOT_DIFFICULTY: BotDifficulty = "strong";

export interface BotPolicyOptions {
  readonly difficulty?: BotDifficulty;
}

export interface BotDifficultyProfile {
  readonly id: BotDifficulty;
  readonly keepValueWeight: number;
  readonly redFiveDiscardPenalty: number;
  readonly defenseMode: "none" | "genbutsu-only" | "full" | "tight";
  readonly eagerCalls: boolean;
  readonly strictClosedDiscipline: boolean;
}

export const BOT_DIFFICULTY_PROFILES: Readonly<
  Record<BotDifficulty, BotDifficultyProfile>
> = {
  beginner: {
    id: "beginner",
    keepValueWeight: 2,
    redFiveDiscardPenalty: 25,
    defenseMode: "none",
    eagerCalls: true,
    strictClosedDiscipline: false,
  },
  medium: {
    id: "medium",
    keepValueWeight: 3,
    redFiveDiscardPenalty: 45,
    defenseMode: "genbutsu-only",
    eagerCalls: false,
    strictClosedDiscipline: false,
  },
  strong: {
    id: "strong",
    keepValueWeight: 4,
    redFiveDiscardPenalty: 60,
    defenseMode: "full",
    eagerCalls: false,
    strictClosedDiscipline: false,
  },
  expert: {
    id: "expert",
    keepValueWeight: 4,
    redFiveDiscardPenalty: 60,
    defenseMode: "tight",
    eagerCalls: false,
    strictClosedDiscipline: true,
  },
};

export function normalizeBotDifficulty(value: unknown): BotDifficulty {
  return typeof value === "string" &&
    (BOT_DIFFICULTIES as readonly string[]).includes(value)
    ? (value as BotDifficulty)
    : DEFAULT_BOT_DIFFICULTY;
}

/**
 * Deterministic 32-bit FNV-1a hash derived strictly from public PlayerView
 * fields so softer difficulty tiers vary selections without unseeded RNG.
 */
export function deterministicViewHash(view: PlayerView, salt: number): number {
  let h = (2166136261 ^ salt) >>> 0;
  const mix = (n: number): void => {
    h ^= n & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
    h ^= (n >>> 8) & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
  };
  mix(view.seat);
  mix(view.kyoku);
  mix(view.honba);
  mix(view.sticks);
  mix(view.wallRemaining);
  for (const p of view.players) {
    mix(p.discards.length);
    mix(p.melds.length);
    mix(p.riichi ? 1 : 0);
  }
  for (const tile of view.hand) {
    mix(tile.type);
  }
  return h >>> 0;
}

/** Seeded rank-based softmax over the already ordered viable candidates. */
export function weightedBeginnerChoice<T>(view: PlayerView, candidates: readonly T[], salt: number): T {
  const weights = candidates.map((_, rank) => Math.exp(-rank * 0.7));
  let roll = (deterministicViewHash(view, salt) / 0x1_0000_0000)
    * weights.reduce((sum, weight) => sum + weight, 0);
  for (let rank = 0; rank < weights.length; rank++) {
    roll -= weights[rank]!;
    if (roll < 0) return candidates[rank]!;
  }
  return candidates.at(-1)!;
}
