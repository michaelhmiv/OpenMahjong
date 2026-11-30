/**
 * Option metadata + house-rules logic for the #119 finishing wiring:
 * the bot-difficulty tiers (Play landing + Settings), the custom-room
 * House rules controls (create sheet), and the join-preview summary
 * line. This module owns no DOM: each surface builds its controls in
 * its own shipped grammar (app.ts's `.seg` pickers, online.ts's lobby
 * `seg()`), resolving the labels stored here through tx() at render
 * time — the records carry their i18n key beside the English label,
 * the pattern online.ts's `variants`/`lengths` records established.
 *
 * It replaces #121's unwired select/checkbox mount panels: the
 * approved renderings (119-finish-v1) put segment controls on the
 * real surfaces instead, so the mounts and their unstyled `om-*`
 * classes are gone.
 */

import {
  hasHouseRuleOverrides,
  normalizeHouseRules,
  type HouseRulesConfig,
} from "@openmahjong/engine";
import type { BotDifficulty } from "@openmahjong/ai";
import { pluralS, tx } from "./i18n/index.js";

export interface DifficultyOption {
  readonly value: BotDifficulty;
  readonly key: string;
  readonly label: string;
}

/** The four CPU tiers, in display order (strong is the default). */
export const BOT_DIFFICULTY_OPTIONS: readonly DifficultyOption[] = [
  { value: "beginner", key: "ui.table-options.difficulty.beginner", label: "Beginner" },
  { value: "medium", key: "ui.table-options.difficulty.medium", label: "Medium" },
  { value: "strong", key: "ui.table-options.difficulty.strong", label: "Strong" },
  { value: "expert", key: "ui.table-options.difficulty.expert", label: "Expert" },
];

export interface ChowOption {
  /** null = unlimited. */
  readonly value: number | null;
  /** Present only on the prose options; the numeric options render
   *  their numeral as data (the extractor's code-data class, like
   *  tile notation) and need no key. */
  readonly key?: string;
  readonly label?: string;
}

/** Max-chows choices for the create sheet (#121's labels, in full). */
export const CHOW_OPTIONS: readonly ChowOption[] = [
  { value: null, key: "ui.table-options.chows.unlimited", label: "Unlimited" },
  { value: 0, key: "ui.table-options.chows.none", label: "0 (No chows)" },
  { value: 1 },
  { value: 2 },
  { value: 3 },
  { value: 4 },
];

/** Display label for a chow option, resolved through i18n. */
export function chowOptionLabel(option: ChowOption): string {
  return option.key ? tx(option.key, option.label!) : String(option.value);
}

export interface ScoreLimitOption {
  /** null = uncapped. */
  readonly value: number | null;
  readonly key: string;
  readonly label: string;
}

/**
 * Table-score-limit choices. The segment labels are the short forms
 * from the approved frame — #121's tier names ("12,000 (Haneman)")
 * do not fit five-across at 390px; the names stay in the Rules text.
 */
export const SCORE_LIMIT_OPTIONS: readonly ScoreLimitOption[] = [
  { value: null, key: "ui.table-options.score-limit.uncapped", label: "Uncapped" },
  { value: 8000, key: "ui.table-options.score-limit.8000", label: "8,000" },
  { value: 12000, key: "ui.table-options.score-limit.12000", label: "12,000" },
  { value: 16000, key: "ui.table-options.score-limit.16000", label: "16,000" },
  { value: 32000, key: "ui.table-options.score-limit.32000", label: "32,000" },
];

/** True when the rules are exactly the defaults (no overrides). */
export function isDefaultHouseRules(
  rules: Partial<HouseRulesConfig> | null | undefined,
): boolean {
  return !hasHouseRuleOverrides(rules);
}

/**
 * The `houseRules` field for a create-room request: the normalized
 * config when it carries overrides, `undefined` when the rules are
 * all-default — the client omits the field entirely for a default
 * room, and the server stores its defaults.
 */
export function houseRulesField(
  rules: Partial<HouseRulesConfig> | null | undefined,
): HouseRulesConfig | undefined {
  const normalized = normalizeHouseRules(rules);
  return isDefaultHouseRules(normalized) ? undefined : normalized;
}

/**
 * The join-preview summary line (frame 04): one fragment per
 * non-default option, joined with " · " — e.g. "Max 1 chow · Score
 * limit 12,000". Returns "" for default rules, where the preview
 * shows no house-rules row at all.
 */
export function houseRulesSummary(
  rules: Partial<HouseRulesConfig> | null | undefined,
): string {
  const r = normalizeHouseRules(rules);
  if (isDefaultHouseRules(r)) return "";
  const parts: string[] = [];
  if (r.maxChows !== null) {
    parts.push(
      r.maxChows === 0
        ? tx("ui.table-options.summary.no-chows", "No chows")
        : tx(
            "ui.table-options.summary.max-chows",
            "Max {0} chow{1}",
            r.maxChows,
            pluralS(r.maxChows),
          ),
    );
  }
  if (r.tableScoreLimit !== null) {
    const opt = SCORE_LIMIT_OPTIONS.find((o) => o.value === r.tableScoreLimit);
    parts.push(
      tx(
        "ui.table-options.summary.score-limit",
        "Score limit {0}",
        opt ? tx(opt.key, opt.label) : String(r.tableScoreLimit),
      ),
    );
  }
  if (!r.allowFourthTilePickup) {
    parts.push(tx("ui.table-options.summary.no-fourth-tile", "No 4th-tile claims"));
  }
  if (r.randomizeSeatWinds) {
    parts.push(tx("ui.table-options.summary.random-seat-winds", "Random seat winds"));
  }
  return parts.join(" · ");
}
