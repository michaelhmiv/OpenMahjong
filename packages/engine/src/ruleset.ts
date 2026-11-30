/** Current deterministic simulation revision; historical records retain v1. */
export const ENGINE_VERSION = 2 as const;

/**
 * The existing OpenMahjong house rules, named independently of engine
 * revisions. Fixing a rules bug does not silently adopt WRC/EMA defaults.
 * Only this profile is currently implemented; additional variants must
 * supply their own engine and educational compatibility checks.
 */
export interface RulesetReference {
  readonly id: string;
  readonly version: number;
}

/**
 * Optional per-room house-rule overrides for custom/casual tables (#119).
 * Ranked rooms always run with DEFAULT_HOUSE_RULES.
 */
export interface HouseRulesConfig {
  /** Cap on maximum chi (sequence) melds a seat may call per hand (0..4, null = unlimited). */
  readonly maxChows: number | null;
  /** Optional cap on non-stick hand win payouts in points (integer >= 1000, null = uncapped). */
  readonly tableScoreLimit: number | null;
  /** Whether claiming the 4th visible copy of a tile for pon/chi/kan is allowed (default true). */
  readonly allowFourthTilePickup: boolean;
  /** Whether to deterministically randomize seat winds (initial dealer) from the seed (default false). */
  readonly randomizeSeatWinds: boolean;
}

export const DEFAULT_HOUSE_RULES: HouseRulesConfig = Object.freeze({
  maxChows: null,
  tableScoreLimit: null,
  allowFourthTilePickup: true,
  randomizeSeatWinds: false,
});

export function normalizeHouseRules(
  input?: Partial<HouseRulesConfig> | null,
): HouseRulesConfig {
  if (!input || typeof input !== "object") return DEFAULT_HOUSE_RULES;
  const maxChows =
    typeof input.maxChows === "number" &&
    Number.isInteger(input.maxChows) &&
    input.maxChows >= 0 &&
    input.maxChows <= 4
      ? input.maxChows
      : null;
  const tableScoreLimit =
    typeof input.tableScoreLimit === "number" &&
    Number.isSafeInteger(input.tableScoreLimit) &&
    input.tableScoreLimit >= 1000
      ? input.tableScoreLimit
      : null;
  const allowFourthTilePickup =
    typeof input.allowFourthTilePickup === "boolean"
      ? input.allowFourthTilePickup
      : DEFAULT_HOUSE_RULES.allowFourthTilePickup;
  const randomizeSeatWinds =
    typeof input.randomizeSeatWinds === "boolean"
      ? input.randomizeSeatWinds
      : DEFAULT_HOUSE_RULES.randomizeSeatWinds;
  return {
    maxChows,
    tableScoreLimit,
    allowFourthTilePickup,
    randomizeSeatWinds,
  };
}

export function hasHouseRuleOverrides(
  input?: Partial<HouseRulesConfig> | null,
): boolean {
  const r = normalizeHouseRules(input);
  return (
    r.maxChows !== DEFAULT_HOUSE_RULES.maxChows ||
    r.tableScoreLimit !== DEFAULT_HOUSE_RULES.tableScoreLimit ||
    r.allowFourthTilePickup !== DEFAULT_HOUSE_RULES.allowFourthTilePickup ||
    r.randomizeSeatWinds !== DEFAULT_HOUSE_RULES.randomizeSeatWinds
  );
}

export const DEFAULT_RULESET = Object.freeze({
  id: "openmahjong-riichi",
  version: 1,
  players: 4,
  redFives: true,
  openTanyao: true,
  kiriageMangan: false,
  doubleWindPairFu: 2,
  kazoeYakuman: true,
  stackYakuman: true,
  specificWaitDoubleYakuman: true,
  daisuushiDoubleYakuman: true,
  doubleRon: "head-bump",
  abortiveDraws: true,
  nagashiMangan: true,
  startScore: 25000,
  returnScore: 30000,
  uma: Object.freeze([15, 5, -5, -15] as const),
  tobiBelowZero: true,
  agariYame: false,
  riichiMinimumPoints: 1000,
  riichiMinimumLiveTiles: 4,
  riichiAnkan: "drawn-tile-and-unchanged-waits",
  ankanRobbing: false,
  kanDoraTiming: "ankan-before-rinshan-open-kan-after-rinshan",
  liabilityPayments: false,
  temporaryFuritenEnds: "next-draw",
  kuikaeRestriction: false,
} as const);

/** Fail explicitly rather than labeling a different engine as this ruleset. */
export function resolveRuleset(reference: RulesetReference = DEFAULT_RULESET): typeof DEFAULT_RULESET {
  if (reference.id !== DEFAULT_RULESET.id || reference.version !== DEFAULT_RULESET.version) {
    throw new Error(`Unsupported ruleset: ${reference.id}@${reference.version}`);
  }
  return DEFAULT_RULESET;
}
