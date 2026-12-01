import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { AxeBuilder } from "@axe-core/playwright";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:4173");
const output = resolve(process.argv[3] ?? "work/program-evidence/american");
const executablePath = process.env.BROWSER_EXECUTABLE;
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : {}),
  args: ["--disable-dev-shm-usage"],
});
await mkdir(output, { recursive: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", locale: "en-US" });
const page = await context.newPage();
await context.route("**/api/**", route => route.fulfill({
  status: 200,
  json: route.request().url().endsWith("/api/me") ? { user: null, csrfToken: null } : {},
}));
const errors = [];
page.on("pageerror", error => errors.push(error.message));

async function axe(selector) {
  const result = await new AxeBuilder({ page }).include(selector).analyze();
  assert.deepEqual(result.violations.filter(violation => ["critical", "serious"].includes(violation.impact))
    .map(violation => ({ id: violation.id, impact: violation.impact })), []);
}

try {
  await page.goto(base.href);
  const trigger = page.locator(".variant-picker-trigger");
  await trigger.focus();
  await page.keyboard.press("Enter");
  const picker = page.getByRole("dialog", { name: "Play variant" });
  assert.equal(await picker.getByRole("button").count(), 5);
  await axe(".variant-picker-overlay");
  await page.screenshot({ path: resolve(output, "picker-390.png") });
  await page.keyboard.press("Escape");
  assert.equal(await trigger.evaluate(element => element === document.activeElement), true);
  await trigger.click();
  await picker.getByRole("button", { name: "American Solo" }).click();
  await page.locator("#screen-home .play").click();
  const table = page.locator("#screen-american-table.active");
  await table.waitFor();
  assert.equal(await table.locator("[data-american-phase]").textContent(), "First Right");
  await axe("#screen-american-table");
  await page.screenshot({ path: resolve(output, "charleston-390.png") });

  const firstTile = table.locator("[data-american-tile]").first();
  await firstTile.focus();
  const unselected = await firstTile.evaluate(tile => getComputedStyle(tile).boxShadow);
  await page.keyboard.press("Space");
  assert.equal(await firstTile.getAttribute("aria-pressed"), "true");
  assert.notEqual(await firstTile.evaluate(tile => getComputedStyle(tile).boxShadow), unselected);
  for (let i = 0; i < 2; i++) await table.locator('[data-american-tile][aria-pressed="false"]').first().click();
  await table.getByRole("button", { name: "Pass selected tiles (3/3)" }).click();
  assert.equal(await table.locator("[data-american-phase]").textContent(), "First Across");
  await table.getByRole("button", { name: "Practice Card" }).click();
  await page.locator("#screen-american-card.active").waitFor();
  await page.locator("#screen-american-card header button").first().click();
  await table.waitFor();
  assert.equal(await table.locator("[data-american-phase]").textContent(), "First Across");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 20_000 });
  await context.setOffline(true);
  await page.reload();
  await page.locator("#screen-home .contcard").click();
  await table.waitFor();
  assert.equal(await table.locator("[data-american-phase]").textContent(), "First Across");

  // Use real rendered controls to finish the four hands. The guest's
  // simple discard policy keeps the browser fixture independent of CPU internals.
  let complete = false;
  for (let batch = 0; batch < 40 && !complete; batch++) {
    complete = await page.evaluate(() => {
      const screen = document.querySelector("#screen-american-table.active");
      const button = (pattern) => [...screen.querySelectorAll(".american-live button:not(:disabled)")]
        .find(element => pattern.test(element.textContent.trim()));
      const rack = () => screen.querySelector('[data-american-tile][aria-pressed="false"]');
      for (let turn = 0; turn < 30; turn++) {
        const phase = screen.querySelector("[data-american-phase]").dataset.americanPhase;
        if (phase === "finished") return true;
        switch (phase) {
          case "pass":
            if (button(/^Pass selected tiles/)) throw Error("Pass should require a fresh selection");
            if (button(/^Pass 0 · 3 blind/)) button(/^Pass 0 · 3 blind/).click();
            else {
              for (let i = 0; i < 3; i++) rack().click();
              button(/^Pass selected tiles/).click();
            }
            break;
          case "vote": button(/^Continue Charleston$/).click(); break;
          case "courtesy": button(/^Skip courtesy pass$/).click(); break;
          case "claim": (button(/^Mahjong/) ?? button(/^Pass$/)).click(); break;
          case "turn":
            if (button(/^Mahjong/)) button(/^Mahjong/).click();
            else { rack().click(); button(/^Discard$/).click(); }
            break;
          case "hand-end": {
            const heading = screen.querySelector(".american-hand-result h3")?.textContent ?? "";
            const handNumber = Number(/(\d+)/.exec(heading)?.[1] ?? "1");
            if (handNumber >= 4) button(/^End session$/).click();
            else button(/^Next hand$/).click();
            break;
          }
          default: throw Error("Unexpected American phase: " + phase);
        }
      }
      return false;
    });
  }
  assert.equal(complete, true, "four hands must terminate");
  assert.equal(await table.locator(".american-hand-result").count(), 4);
  await page.screenshot({ path: resolve(output, "results-390.png"), fullPage: true });
  await table.getByRole("button", { name: "Games", exact: true }).click();
  const games = page.locator("#screen-games.active");
  assert.equal(await games.getByLabel("Games variant").inputValue(), "american");
  await games.locator(".hrow").first().click();
  const history = page.locator("#screen-american-history.active");
  await history.waitFor();
  assert.equal(await history.locator(".american-hand-result").count(), 4);
  assert.deepEqual(errors, []);
  await context.setOffline(false);
  for (const lang of ["zh-Hans", "zh-Hant", "ja", "ko"]) {
    await page.goto(new URL(lang + "/", base).href);
    assert.equal(await page.locator("html").getAttribute("lang"), lang);
    await trigger.click();
    const rows = page.locator(".variant-picker-row");
    assert.equal(await rows.count(), 5);
    for (const row of await rows.all()) {
      assert.equal(await row.evaluate(node => node.scrollWidth <= node.clientWidth), true);
    }
    await page.screenshot({ path: resolve(output, `picker-${lang}-390.png`) });
    await rows.last().click();
    await page.locator("#screen-home .play").click();
    await table.waitFor();
    assert.equal(await table.locator("[data-american-phase]").getAttribute("data-american-phase"), "pass");
  }
  await page.setViewportSize({ width: 1200, height: 930 });
  await page.goto(base.href);
  await trigger.click();
  await page.screenshot({ path: resolve(output, "picker-desktop.png") });
  console.log("PASS American solo picker, Charleston, card, reload, four hands, results, and recorded history");
} finally {
  await browser.close();
}
