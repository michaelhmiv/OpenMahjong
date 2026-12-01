// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app.js";
import { loadGame, loadSettings } from "../src/settings.js";

/**
 * Bot difficulty wiring (119-finish frames 01/02): the Play landing
 * segment under the Guided row and the More-tab row are one setting;
 * it persists through the settings path and is captured by the AI
 * driver when a solo game starts — proven by the saved game record,
 * which carries the difficulty whenever it differs from the default
 * (runner.ts / variant-runner.ts serialize).
 */

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
}

let root: HTMLElement;

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
  root = document.createElement("div");
  document.body.append(root);
  (HTMLElement.prototype as unknown as { animate: unknown }).animate = () => ({
    finished: Promise.resolve(),
    cancel: () => {},
    play: () => {},
    pause: () => {},
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function difficultyButtons(scope: ParentNode): HTMLButtonElement[] {
  return [...scope.querySelectorAll<HTMLButtonElement>('[role="radiogroup"][aria-label="Bot difficulty"] button')];
}

function selectedLabel(scope: ParentNode): string | undefined {
  return difficultyButtons(scope).find((b) => b.classList.contains("on"))?.textContent;
}

describe("bot difficulty wiring", () => {
  it("renders the Play segment under Guided mode with Strong selected by default", async () => {
    new App(root);
    await settle();
    const home = root.querySelector("#screen-home")!;
    const seg = home.querySelector(".diffseg");
    expect(seg, "difficulty segment renders on the Play landing").toBeTruthy();
    expect(difficultyButtons(home).map((b) => b.textContent)).toEqual([
      "Beginner",
      "Medium",
      "Strong",
      "Expert",
    ]);
    expect(selectedLabel(home)).toBe("Strong");
    // Directly under the Guided row in the setup group.
    const guided = home.querySelector(".growrow")!;
    expect(guided.nextElementSibling?.classList.contains("diffwrap")).toBe(true);
  });

  it("persists the Play choice and mirrors it in the Settings row", async () => {
    new App(root);
    await settle();
    const home = root.querySelector("#screen-home")!;
    difficultyButtons(home).find((b) => b.textContent === "Expert")?.click();
    await settle();
    expect(loadSettings().botDifficulty).toBe("expert");
    expect(selectedLabel(root.querySelector("#screen-home")!)).toBe("Expert");

    root.querySelector<HTMLButtonElement>('.tabbtn[data-tab="more"]')?.click();
    await settle();
    const more = root.querySelector("#screen-more")!;
    const row = more.querySelector(".setrow.diffrow");
    expect(row, "Settings difficulty row renders").toBeTruthy();
    expect(row?.querySelector(".note")?.textContent).toBe(
      "Strength of the CPU opponents in solo games.",
    );
    expect(selectedLabel(more)).toBe("Expert");

    difficultyButtons(more).find((b) => b.textContent === "Beginner")?.click();
    await settle();
    expect(loadSettings().botDifficulty).toBe("beginner");
    expect(selectedLabel(more)).toBe("Beginner");
  });

  it("reaches the riichi solo policy: a game started at Expert saves its difficulty", async () => {
    new App(root);
    await settle();
    const home = root.querySelector("#screen-home")!;
    difficultyButtons(home).find((b) => b.textContent === "Expert")?.click();
    await settle();
    root.querySelector<HTMLButtonElement>("#screen-home .play")?.click();
    await settle();
    const saved = loadGame();
    expect(saved?.v).toBe(2);
    expect(saved?.botDifficulty).toBe("expert");
  });

  it("reaches the variant solo policy too (shared driver path)", async () => {
    new App(root);
    await settle();
    const home = root.querySelector("#screen-home")!;
    // Pick a variant first (MCR), then Expert, then Play.
    home.querySelector<HTMLButtonElement>(".variant-picker-trigger")!.click();
    [...root.querySelectorAll<HTMLButtonElement>(".variant-picker-row")]
      .find((b) => b.textContent === "MCR")
      ?.click();
    await settle();
    const home2 = root.querySelector("#screen-home")!;
    difficultyButtons(home2).find((b) => b.textContent === "Expert")?.click();
    await settle();
    root.querySelector<HTMLButtonElement>("#screen-home .play")?.click();
    await settle();
    const saved = loadGame();
    expect(saved?.v).toBe(3);
    if (saved?.v === 3) expect(saved.botDifficulty).toBe("expert");
  });

  it("a default (Strong) game saves no difficulty — the default needs no marker", async () => {
    new App(root);
    await settle();
    root.querySelector<HTMLButtonElement>("#screen-home .play")?.click();
    await settle();
    const saved = loadGame();
    expect(saved?.v).toBe(2);
    expect(saved?.botDifficulty).toBeUndefined();
  });
});
