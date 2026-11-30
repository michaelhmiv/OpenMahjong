// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  mountBotAndAssistSettings,
  mountHouseRulesPanel,
} from "../src/table-options-ui.js";

describe("Bot difficulty, table assists & HouseRulesConfig UI panels (#119)", () => {
  it("updates bot difficulty and table assist toggles", () => {
    const el = document.createElement("div");
    const updates: unknown[] = [];
    const ctrl = mountBotAndAssistSettings(el, {
      initial: { botDifficulty: "strong", sortDiscardPile: false, readyHandAlerts: false },
      onChange: (next) => updates.push(next),
    });

    const select = el.querySelector<HTMLSelectElement>('select[name="bot-difficulty"]')!;
    select.value = "expert";
    select.dispatchEvent(new Event("change"));

    const sortBox = el.querySelector<HTMLInputElement>('input[name="sort-discard-pile"]')!;
    sortBox.checked = true;
    sortBox.dispatchEvent(new Event("change"));

    const readyBox = el.querySelector<HTMLInputElement>('input[name="ready-hand-alerts"]')!;
    readyBox.checked = true;
    readyBox.dispatchEvent(new Event("change"));

    expect(ctrl.getValue()).toEqual({
      botDifficulty: "expert",
      sortDiscardPile: true,
      readyHandAlerts: true,
    });
    expect(updates).toHaveLength(3);
    ctrl.destroy();
  });

  it("normalizes and emits HouseRulesConfig overrides", () => {
    const el = document.createElement("div");
    const updates: unknown[] = [];
    const ctrl = mountHouseRulesPanel(el, {
      onChange: (next) => updates.push(next),
    });

    const chowSelect = el.querySelector<HTMLSelectElement>('select[name="max-chows"]')!;
    chowSelect.value = "1";
    chowSelect.dispatchEvent(new Event("change"));

    const limitSelect = el.querySelector<HTMLSelectElement>('select[name="table-score-limit"]')!;
    limitSelect.value = "12000";
    limitSelect.dispatchEvent(new Event("change"));

    const fourthBox = el.querySelector<HTMLInputElement>('input[name="allow-fourth-tile-pickup"]')!;
    fourthBox.checked = false;
    fourthBox.dispatchEvent(new Event("change"));

    const windBox = el.querySelector<HTMLInputElement>('input[name="randomize-seat-winds"]')!;
    windBox.checked = true;
    windBox.dispatchEvent(new Event("change"));

    expect(ctrl.getValue()).toEqual({
      maxChows: 1,
      tableScoreLimit: 12000,
      allowFourthTilePickup: false,
      randomizeSeatWinds: true,
    });
    expect(updates).toHaveLength(4);
    ctrl.destroy();
  });
});
