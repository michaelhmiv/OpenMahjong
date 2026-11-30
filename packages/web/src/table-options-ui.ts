/**
 * Settings & Custom-Room Lobby UI panels for Phase 1 (#119):
 * - `mountBotAndAssistSettings`: CPU difficulty selector (`beginner`..`expert`)
 *   plus table-assist toggles (`sortDiscardPile`, `readyHandAlerts`)
 * - `mountHouseRulesPanel`: per-room `HouseRulesConfig` controls
 *   (`maxChows`, `tableScoreLimit`, `allowFourthTilePickup`, `randomizeSeatWinds`)
 */

import {
  DEFAULT_HOUSE_RULES,
  normalizeHouseRules,
  type HouseRulesConfig,
} from "@openmahjong/engine";
import {
  BOT_DIFFICULTIES,
  DEFAULT_BOT_DIFFICULTY,
  type BotDifficulty,
} from "@openmahjong/ai";

export interface BotAndAssistValues {
  readonly botDifficulty: BotDifficulty;
  readonly sortDiscardPile: boolean;
  readonly readyHandAlerts: boolean;
}

export interface BotAndAssistOptions {
  readonly initial?: Partial<BotAndAssistValues>;
  readonly onChange: (next: BotAndAssistValues) => void;
}

export interface HouseRulesPanelOptions {
  readonly initial?: Partial<HouseRulesConfig> | null;
  readonly onChange: (next: HouseRulesConfig) => void;
}

const DIFFICULTY_LABELS: Readonly<Record<BotDifficulty, string>> = {
  beginner: "Beginner",
  medium: "Medium",
  strong: "Strong",
  expert: "Expert",
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Mounts CPU bot difficulty and table-assist toggles for Settings / Pre-game setup. */
export function mountBotAndAssistSettings(
  container: HTMLElement,
  options: BotAndAssistOptions,
): { getValue(): BotAndAssistValues; destroy(): void } {
  let state: BotAndAssistValues = {
    botDifficulty: options.initial?.botDifficulty ?? DEFAULT_BOT_DIFFICULTY,
    sortDiscardPile: options.initial?.sortDiscardPile ?? false,
    readyHandAlerts: options.initial?.readyHandAlerts ?? false,
  };

  const fieldset = el("fieldset", "om-bot-settings");
  fieldset.append(el("legend", "om-panel-legend", "Bots & Table Assists"));

  const diffRow = el("label", "om-setting-row");
  diffRow.append(el("span", undefined, "Bot difficulty"));
  const select = el("select", "om-select");
  select.name = "bot-difficulty";
  select.setAttribute("aria-label", "Bot difficulty");
  for (const d of BOT_DIFFICULTIES) {
    const opt = el("option", undefined, DIFFICULTY_LABELS[d]);
    opt.value = d;
    if (d === state.botDifficulty) opt.selected = true;
    select.append(opt);
  }
  select.addEventListener("change", () => {
    state = { ...state, botDifficulty: select.value as BotDifficulty };
    options.onChange({ ...state });
  });
  diffRow.append(select);
  fieldset.append(diffRow);

  const makeCheck = (
    name: string,
    labelText: string,
    checked: boolean,
    onToggle: (val: boolean) => void,
  ): HTMLLabelElement => {
    const row = el("label", "om-setting-row");
    const input = el("input");
    input.type = "checkbox";
    input.name = name;
    input.checked = checked;
    input.addEventListener("change", () => {
      onToggle(input.checked);
      options.onChange({ ...state });
    });
    row.append(input, el("span", undefined, labelText));
    return row;
  };

  fieldset.append(
    makeCheck("sort-discard-pile", "Sort / group discard pile view", state.sortDiscardPile, (v) => {
      state = { ...state, sortDiscardPile: v };
    }),
    makeCheck("ready-hand-alerts", "Show ready-hand (tenpai) alerts", state.readyHandAlerts, (v) => {
      state = { ...state, readyHandAlerts: v };
    }),
  );

  container.replaceChildren(fieldset);
  return {
    getValue: () => ({ ...state }),
    destroy() {
      container.replaceChildren();
    },
  };
}

/** Mounts per-room HouseRulesConfig overrides for Custom Room creation / lobby setup. */
export function mountHouseRulesPanel(
  container: HTMLElement,
  options: HouseRulesPanelOptions,
): { getValue(): HouseRulesConfig; destroy(): void } {
  let state: HouseRulesConfig = normalizeHouseRules(options.initial ?? DEFAULT_HOUSE_RULES);

  const fieldset = el("fieldset", "om-house-rules");
  fieldset.append(el("legend", "om-panel-legend", "House Rules (Custom Room)"));

  const update = (patch: Partial<HouseRulesConfig>) => {
    state = normalizeHouseRules({ ...state, ...patch });
    options.onChange(state);
  };

  // Max chows (unlimited or 0..4)
  const chowRow = el("label", "om-setting-row");
  chowRow.append(el("span", undefined, "Max chows per hand"));
  const chowSelect = el("select", "om-select");
  chowSelect.name = "max-chows";
  const chowChoices: readonly { value: string; label: string }[] = [
    { value: "", label: "Unlimited" },
    { value: "0", label: "0 (No chows)" },
    { value: "1", label: "1" },
    { value: "2", label: "2" },
    { value: "3", label: "3" },
    { value: "4", label: "4" },
  ];
  for (const c of chowChoices) {
    const opt = el("option", undefined, c.label);
    opt.value = c.value;
    if ((state.maxChows === null && c.value === "") || String(state.maxChows) === c.value) {
      opt.selected = true;
    }
    chowSelect.append(opt);
  }
  chowSelect.addEventListener("change", () => {
    update({ maxChows: chowSelect.value === "" ? null : Number(chowSelect.value) });
  });
  chowRow.append(chowSelect);
  fieldset.append(chowRow);

  // Table score limit
  const limitRow = el("label", "om-setting-row");
  limitRow.append(el("span", undefined, "Table score limit"));
  const limitSelect = el("select", "om-select");
  limitSelect.name = "table-score-limit";
  const limitChoices: readonly { value: string; label: string }[] = [
    { value: "", label: "Uncapped" },
    { value: "8000", label: "8,000 (Mangan)" },
    { value: "12000", label: "12,000 (Haneman)" },
    { value: "16000", label: "16,000 (Baiman)" },
    { value: "32000", label: "32,000 (Yakuman)" },
  ];
  for (const c of limitChoices) {
    const opt = el("option", undefined, c.label);
    opt.value = c.value;
    if (
      (state.tableScoreLimit === null && c.value === "") ||
      String(state.tableScoreLimit) === c.value
    ) {
      opt.selected = true;
    }
    limitSelect.append(opt);
  }
  limitSelect.addEventListener("change", () => {
    update({
      tableScoreLimit: limitSelect.value === "" ? null : Number(limitSelect.value),
    });
  });
  limitRow.append(limitSelect);
  fieldset.append(limitRow);

  // Fourth-tile pickup toggle
  const fourthRow = el("label", "om-setting-row");
  const fourthInput = el("input");
  fourthInput.type = "checkbox";
  fourthInput.name = "allow-fourth-tile-pickup";
  fourthInput.checked = state.allowFourthTilePickup;
  fourthInput.addEventListener("change", () => {
    update({ allowFourthTilePickup: fourthInput.checked });
  });
  fourthRow.append(fourthInput, el("span", undefined, "Allow claiming 4th visible tile"));
  fieldset.append(fourthRow);

  // Randomize seat winds toggle
  const windRow = el("label", "om-setting-row");
  const windInput = el("input");
  windInput.type = "checkbox";
  windInput.name = "randomize-seat-winds";
  windInput.checked = state.randomizeSeatWinds;
  windInput.addEventListener("change", () => {
    update({ randomizeSeatWinds: windInput.checked });
  });
  windRow.append(windInput, el("span", undefined, "Randomize starting seat winds"));
  fieldset.append(windRow);

  container.replaceChildren(fieldset);
  return {
    getValue: () => state,
    destroy() {
      container.replaceChildren();
    },
  };
}
