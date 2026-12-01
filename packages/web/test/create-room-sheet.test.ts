// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onlineApp } from "../src/online.js";

/**
 * Create-custom-room sheet + house rules (119-finish frames 03/04):
 * the lobby's Create button opens a sheet carrying the format/pace
 * pickers and — for Riichi only, mirroring the server's gate — the
 * House rules section. The create request sends `houseRules` only
 * when the rules carry overrides. The join preview shows the
 * house-rules facts row only for non-default rules.
 */

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
}

let root: HTMLElement;
let posts: { path: string; body: Record<string, unknown> }[];
let previewRules: Record<string, unknown> | null;

const LOBBY = { games: [], open: [], enabled: { custom: true, friendly: true, ranked: true } };

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: unknown, init?: { body?: string }) => {
      const url = String(input);
      const json = (data: unknown) =>
        ({ ok: true, status: 200, json: async () => data }) as Response;
      if (url.endsWith("/api/online/me"))
        return json({ name: "Theo", account: true, csrf: "tok" });
      if (url.endsWith("/api/online/games")) return json(LOBBY);
      if (url.includes("/api/online/rooms/preview"))
        return json({
          variant: "riichi",
          length: "east",
          pace: "live",
          host: "Marisol",
          tableOptions: previewRules
            ? { version: 1, botDifficulty: "strong", houseRules: previewRules }
            : null,
        });
      if (url.endsWith("/api/online/rooms")) {
        posts.push({
          path: "rooms",
          body: JSON.parse(init?.body ?? "{}") as Record<string, unknown>,
        });
        return json({ id: "room-1" });
      }
      // Anything else (match presence/snapshot after navigation) is
      // outside these assertions; answer empty so route() settles.
      return json({});
    }),
  );
}

beforeEach(() => {
  document.body.innerHTML = "";
  root = document.createElement("div");
  document.body.append(root);
  posts = [];
  previewRules = null;
  stubFetch();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function sheetEl(): HTMLElement | null {
  return root.querySelector(".sheet");
}

function segButtons(scope: ParentNode, label: string): HTMLButtonElement[] {
  const seg = scope.querySelector(`[role="radiogroup"][aria-label="${label}"]`);
  return seg ? [...seg.querySelectorAll<HTMLButtonElement>("button")] : [];
}

function clickByText(scope: ParentNode, text: string): void {
  const b = [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
    (x) => x.textContent === text,
  );
  expect(b, `button "${text}" exists`).toBeTruthy();
  b!.click();
}

async function openLobby(): Promise<void> {
  window.history.replaceState(null, "", "/#/online");
  await onlineApp(root);
  await settle();
}

async function openCreateSheet(): Promise<HTMLElement> {
  await openLobby();
  clickByText(root, "Create custom room");
  await settle();
  const sheet = sheetEl();
  expect(sheet, "create sheet opens").toBeTruthy();
  return sheet!;
}

describe("create custom room sheet (frame 03)", () => {
  it("shows the House rules section at the defaults for Riichi", async () => {
    const sheet = await openCreateSheet();
    expect(sheet.textContent).toContain("House rules");
    expect(segButtons(sheet, "Max chows per hand").map((b) => b.textContent)).toEqual([
      "Unlimited",
      "0 (No chows)",
      "1",
      "2",
      "3",
      "4",
    ]);
    expect(
      segButtons(sheet, "Max chows per hand").find((b) => b.classList.contains("on"))
        ?.textContent,
    ).toBe("Unlimited");
    expect(
      segButtons(sheet, "Table score limit").find((b) => b.classList.contains("on"))
        ?.textContent,
    ).toBe("Uncapped");
    const fourth = sheet.querySelector<HTMLInputElement>(
      'input[aria-label="Allow claiming 4th visible tile"]',
    );
    const winds = sheet.querySelector<HTMLInputElement>(
      'input[aria-label="Randomize starting seat winds"]',
    );
    expect(fourth?.checked).toBe(true);
    expect(winds?.checked).toBe(false);
  });

  it("omits houseRules from the create request at default rules", async () => {
    const sheet = await openCreateSheet();
    clickByText(sheet, "Create room");
    await settle();
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toEqual({ variant: "riichi", length: "east", pace: "live" });
    expect("houseRules" in posts[0]!.body).toBe(false);
  });

  it("sends the full normalized houseRules when a rule is overridden", async () => {
    const sheet = await openCreateSheet();
    segButtons(sheet, "Max chows per hand")
      .find((b) => b.textContent === "1")
      ?.click();
    await settle();
    segButtons(sheetEl()!, "Table score limit")
      .find((b) => b.textContent === "12,000")
      ?.click();
    await settle();
    clickByText(sheetEl()!, "Create room");
    await settle();
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body.houseRules).toEqual({
      maxChows: 1,
      tableScoreLimit: 12000,
      allowFourthTilePickup: true,
      randomizeSeatWinds: false,
    });
  });

  it("hides the House rules section for non-Riichi variants and sends none", async () => {
    const sheet = await openCreateSheet();
    segButtons(sheet, "Rules")
      .find((b) => b.textContent === "MCR")
      ?.click();
    await settle();
    const sheet2 = sheetEl()!;
    expect(sheet2.textContent).not.toContain("House rules");
    clickByText(sheet2, "Create room");
    await settle();
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body.variant).toBe("mcr");
    expect("houseRules" in posts[0]!.body).toBe(false);
  });
});

describe("join preview house-rules row (frame 04)", () => {
  async function openJoin(): Promise<void> {
    window.history.replaceState(null, "", "/#/join/CODE123");
    await onlineApp(root);
    await settle();
  }

  it("shows the composed line for non-default rules", async () => {
    previewRules = {
      maxChows: 1,
      tableScoreLimit: 12000,
      allowFourthTilePickup: true,
      randomizeSeatWinds: false,
    };
    await openJoin();
    const facts = root.querySelector(".mp-facts");
    expect(facts?.textContent).toContain("House rules");
    expect(facts?.textContent).toContain("Max 1 chow · Score limit 12,000");
  });

  it("shows no house-rules row for default rules", async () => {
    previewRules = {
      maxChows: null,
      tableScoreLimit: null,
      allowFourthTilePickup: true,
      randomizeSeatWinds: false,
    };
    await openJoin();
    const facts = root.querySelector(".mp-facts");
    expect(facts, "join sheet facts render").toBeTruthy();
    expect(facts?.textContent).not.toContain("House rules");
  });

  it("shows no house-rules row when the room carries no options", async () => {
    previewRules = null;
    await openJoin();
    const facts = root.querySelector(".mp-facts");
    expect(facts?.textContent).not.toContain("House rules");
  });
});
