// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { mountSolitaireBoard } from "../src/solitaire/index.js";

describe("Mahjong Solitaire playable board UI (#117)", () => {
  it("renders 144 tiles, supports Hint, matching pair removal, Undo, and layout switching", () => {
    const container = document.createElement("div");
    const ctrl = mountSolitaireBoard(container, { layout: "turtle", seed: "sol-ui-1" });

    expect(ctrl.game.remainingCount).toBe(144);
    expect(container.querySelectorAll(".sol-tile").length).toBe(144);

    // Click Hint and verify two tiles get the `.hint` class.
    const hintBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Hint");
    expect(hintBtn).toBeDefined();
    hintBtn!.click();
    const hinted = container.querySelectorAll<HTMLButtonElement>(".sol-tile.hint");
    expect(hinted.length).toBe(2);

    // Click the two hinted free tiles to clear the pair.
    const idA = hinted[0]!.dataset["tileId"]!;
    const idB = hinted[1]!.dataset["tileId"]!;
    container.querySelector<HTMLButtonElement>(`.sol-tile[data-tile-id="${idA}"]`)!.click();
    container.querySelector<HTMLButtonElement>(`.sol-tile[data-tile-id="${idB}"]`)!.click();
    expect(ctrl.game.remainingCount).toBe(142);

    // Click Undo to restore the pair.
    const undoBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Undo");
    undoBtn!.click();
    expect(ctrl.game.remainingCount).toBe(144);

    // Switch layout to Pyramid.
    const select = container.querySelector<HTMLSelectElement>(".sol-select")!;
    select.value = "pyramid";
    select.dispatchEvent(new Event("change"));
    expect(ctrl.game.layout).toBe("pyramid");
    expect(ctrl.game.remainingCount).toBe(144);

    ctrl.destroy();
    expect(container.children.length).toBe(0);
  });
});
