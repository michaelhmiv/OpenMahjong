// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { availableViewportHeight, safeAreaInsets } from "../src/viewport.js";

/**
 * Safe-area fit (iOS step 2.5): #app carries the env() insets as
 * padding (styles.css), and fit() sizes the stage to the height
 * that remains. jsdom cannot resolve env() itself, so these tests
 * pin the two halves it can: the stylesheet carries the env()
 * padding on #app, and the measurement the fit consumes reads
 * computed padding back as pixels (0 on a desktop-shaped box,
 * which is what makes the live web layout a no-op there).
 */
describe("safe-area viewport measurement", () => {
  it("styles.css pads #app with the env() safe-area insets", () => {
    const css = readFileSync(
      resolve(process.cwd(), "packages/web/src/styles.css"),
      "utf8",
    );
    expect(css).toContain("padding-top: env(safe-area-inset-top, 0px)");
    expect(css).toContain("padding-bottom: env(safe-area-inset-bottom, 0px)");
  });

  it("reads computed padding back as the insets", () => {
    const el = document.createElement("div");
    el.style.paddingTop = "59px";
    el.style.paddingBottom = "34px";
    document.body.append(el);
    expect(safeAreaInsets(el)).toEqual({ top: 59, bottom: 34 });
    expect(availableViewportHeight(el)).toBe(window.innerHeight - 93);
    el.remove();
  });

  it("is zero — the exact pre-fix height — when there are no insets", () => {
    const el = document.createElement("div");
    document.body.append(el);
    expect(safeAreaInsets(el)).toEqual({ top: 0, bottom: 0 });
    expect(availableViewportHeight(el)).toBe(window.innerHeight);
    el.remove();
  });
});
