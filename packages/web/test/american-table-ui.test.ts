// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AMERICAN_JOKER_TYPE, type AmericanCardDefinition } from "@openmahjong/engine";
import { mountAmericanTable } from "../src/american-table-ui.js";

const practiceCardPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "engine",
  "src",
  "american",
  "practice-card.json",
);
const PRACTICE_CARD = (
  JSON.parse(readFileSync(practiceCardPath, "utf8")) as { card: AmericanCardDefinition }
).card;

describe("American Mahjong playable table UI (#116)", () => {
  it("mounts Charleston with Joker pass protection, live card suggestions, and playable bot turns", () => {
    const container = document.createElement("div");
    const ctrl = mountAmericanTable(container, {
      card: PRACTICE_CARD,
      seed: "am-ui-test-1",
      difficulty: "strong",
    });

    // Live Practice Card suggestions render immediately.
    expect(container.querySelectorAll(".am-suggestion").length).toBeGreaterThan(0);

    // Inject a Joker into human's Charleston hand and verify its button is disabled.
    ctrl.game.charleston.hands[0]![0] = { id: 999, type: AMERICAN_JOKER_TYPE };
    ctrl.rerender();
    const jokerBtn = container.querySelector<HTMLButtonElement>('button[data-tile-id="999"]');
    expect(jokerBtn?.disabled).toBe(true);

    // Skip Charleston -> enter play -> click a rack tile to discard -> bots step back to human turn.
    const skipBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Skip Charleston"),
    );
    expect(skipBtn).toBeDefined();
    skipBtn!.click();
    expect(ctrl.game.phase).toBe("playing");

    const firstRackBtn = container.querySelector<HTMLButtonElement>(".am-rack button");
    expect(firstRackBtn).not.toBeNull();
    firstRackBtn!.click();

    expect(ctrl.game.players[0]!.discards.length).toBeGreaterThanOrEqual(1);
    ctrl.destroy();
    expect(container.children.length).toBe(0);
  });

  it("surfaces on-turn Joker swap button when an opponent exposure contains a Joker", () => {
    const container = document.createElement("div");
    const ctrl = mountAmericanTable(container, {
      card: PRACTICE_CARD,
      seed: "am-ui-swap",
    });
    ctrl.game.skipCharleston();
    ctrl.game.players[1]!.exposures.push({
      tileType: 0,
      tiles: [
        { id: 10, type: 0 },
        { id: 11, type: 0 },
        { id: 150, type: AMERICAN_JOKER_TYPE },
      ],
    });
    ctrl.game.players[0]!.rack[0] = { id: 12, type: 0 };
    ctrl.rerender();

    const swapBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Swap Joker"),
    );
    expect(swapBtn).toBeDefined();
    swapBtn!.click();
    expect(ctrl.game.players[0]!.rack.some((t) => t.type === AMERICAN_JOKER_TYPE)).toBe(true);
    ctrl.destroy();
  });
});
