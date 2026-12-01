/**
 * @openmahjong/ai — AI opponents (brief §6 + #119 difficulty profiles).
 *
 * Efficiency core (shanten + ukeire), hand-value judgment, and defense
 * against riichi, parameterized across selectable difficulty levels
 * ("beginner" | "medium" | "strong" | "expert") and deciding through
 * the engine's public `PlayerView` only — hidden information is
 * unreachable by API shape, not by honor system.
 */

export { createAiPolicy } from "./policy.js";
export { createAiPolicy as createLegacyAiPolicy } from "./legacy/v1/policy.js";
export const AI_POLICY_VERSION = 2 as const;
export {
  BOT_DIFFICULTIES,
  BOT_DIFFICULTY_PROFILES,
  DEFAULT_BOT_DIFFICULTY,
  normalizeBotDifficulty,
  type BotDifficulty,
  type BotDifficultyProfile,
  type BotPolicyOptions,
} from "./difficulty.js";
export {
  bestByEfficiency,
  countsOfTiles,
  doraInTiles,
  doraTypesOf,
  doraWeightsOf,
  evaluateDiscards,
  isYakuhai,
  keepValue,
  rankDiscardCandidates,
  shouldDeclareRiichi,
  ownSeatWind,
  ownedMeldCounts,
  safestAmongBest,
  safestOverall,
  valueProxy,
  yakuhaiHan,
  type DoraValues,
  type DiscardCandidate,
} from "./evaluate.js";
export {
  shantenFast,
  shantenStandardFast,
  shantenTaiwaneseFast,
  shantenChiitoitsuFast,
  shantenKokushiFast,
  ukeireFast,
  waitsFast,
  type FastUkeire,
} from "./analysis.js";
export { dangerOf, visibleCounts, riichiThreats } from "./danger.js";
export * from "./variant-policy.js";
export { chooseAmericanAction } from "./american-policy.js";
