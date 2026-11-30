// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { DEFAULT_HOUSE_RULES, type HouseRulesConfig } from "@openmahjong/engine";
import {
  BOT_DIFFICULTY_OPTIONS,
  CHOW_OPTIONS,
  SCORE_LIMIT_OPTIONS,
  chowOptionLabel,
  houseRulesField,
  houseRulesSummary,
  isDefaultHouseRules,
} from "../src/table-options-ui.js";

/**
 * The #119 finishing module: option metadata for the segment
 * controls (Play/Settings difficulty, create-sheet house rules) and
 * the house-rules request/summary logic. The DOM wiring itself is
 * covered by difficulty-wiring.test.ts and create-room-sheet.test.ts.
 */

const rules = (patch: Partial<HouseRulesConfig>): HouseRulesConfig => ({
  ...DEFAULT_HOUSE_RULES,
  ...patch,
});

describe("option metadata (#119 finishing)", () => {
  it("offers the four difficulty tiers in display order", () => {
    expect(BOT_DIFFICULTY_OPTIONS.map((o) => o.value)).toEqual([
      "beginner",
      "medium",
      "strong",
      "expert",
    ]);
    expect(BOT_DIFFICULTY_OPTIONS.map((o) => o.label)).toEqual([
      "Beginner",
      "Medium",
      "Strong",
      "Expert",
    ]);
  });

  it("offers unlimited + 0..4 chows with #121's labels", () => {
    expect(CHOW_OPTIONS.map((o) => o.value)).toEqual([null, 0, 1, 2, 3, 4]);
    expect(CHOW_OPTIONS.map((o) => chowOptionLabel(o))).toEqual([
      "Unlimited",
      "0 (No chows)",
      "1",
      "2",
      "3",
      "4",
    ]);
  });

  it("offers the score limits with the frame's short labels", () => {
    expect(SCORE_LIMIT_OPTIONS.map((o) => o.value)).toEqual([
      null,
      8000,
      12000,
      16000,
      32000,
    ]);
    expect(SCORE_LIMIT_OPTIONS.map((o) => o.label)).toEqual([
      "Uncapped",
      "8,000",
      "12,000",
      "16,000",
      "32,000",
    ]);
  });
});

describe("house-rules request field", () => {
  it("is undefined for default rules — the client omits the field", () => {
    expect(isDefaultHouseRules(DEFAULT_HOUSE_RULES)).toBe(true);
    expect(houseRulesField(DEFAULT_HOUSE_RULES)).toBeUndefined();
    expect(houseRulesField(null)).toBeUndefined();
    expect(houseRulesField(undefined)).toBeUndefined();
  });

  it("carries the normalized config when any rule is overridden", () => {
    expect(isDefaultHouseRules(rules({ maxChows: 1 }))).toBe(false);
    expect(houseRulesField(rules({ maxChows: 1 }))).toEqual(rules({ maxChows: 1 }));
    expect(houseRulesField(rules({ randomizeSeatWinds: true }))).toEqual(
      rules({ randomizeSeatWinds: true }),
    );
  });
});

describe("house-rules summary line (frame 04)", () => {
  it("is empty for default rules — the preview shows no row", () => {
    expect(houseRulesSummary(DEFAULT_HOUSE_RULES)).toBe("");
    expect(houseRulesSummary(null)).toBe("");
  });

  it("composes the frame's example exactly", () => {
    expect(
      houseRulesSummary(rules({ maxChows: 1, tableScoreLimit: 12000 })),
    ).toBe("Max 1 chow · Score limit 12,000");
  });

  it("composes a fragment per non-default option, in frame order", () => {
    expect(houseRulesSummary(rules({ maxChows: 0 }))).toBe("No chows");
    expect(houseRulesSummary(rules({ maxChows: 3 }))).toBe("Max 3 chows");
    expect(houseRulesSummary(rules({ tableScoreLimit: 8000 }))).toBe(
      "Score limit 8,000",
    );
    expect(houseRulesSummary(rules({ allowFourthTilePickup: false }))).toBe(
      "No 4th-tile claims",
    );
    expect(houseRulesSummary(rules({ randomizeSeatWinds: true }))).toBe(
      "Random seat winds",
    );
    expect(
      houseRulesSummary(
        rules({
          maxChows: 2,
          tableScoreLimit: 32000,
          allowFourthTilePickup: false,
          randomizeSeatWinds: true,
        }),
      ),
    ).toBe("Max 2 chows · Score limit 32,000 · No 4th-tile claims · Random seat winds");
  });
});
