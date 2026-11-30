// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  mountRoomInviteCard,
  mountRoomMediaBar,
  mountVoiceSettingsPanel,
  mountWinningHandSharePanel,
} from "../src/social/index.js";

describe("Social table & accessibility UI widgets (#118)", () => {
  it("renders inline SVG QR invite card and shares via clipboard fallback", async () => {
    const el = document.createElement("div");
    let copied = "";
    const ctrl = mountRoomInviteCard(el, {
      origin: "https://openmahjong.app",
      inviteCode: "room42",
      shareEnv: {
        writeClipboard: async (txt) => {
          copied = txt;
        },
      },
    });

    expect(ctrl.inviteUrl).toBe("https://openmahjong.app/#/join/room42");
    expect(el.querySelector("svg")).not.toBeNull();

    const btn = el.querySelector<HTMLButtonElement>("button")!;
    btn.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(copied).toContain("https://openmahjong.app/#/join/room42");
    ctrl.destroy();
  });

  it("renders winning-hand SVG card preview with download data URL", () => {
    const el = document.createElement("div");
    const ctrl = mountWinningHandSharePanel(el, {
      hand: {
        variantLabel: "Riichi",
        winnerName: "Michael",
        concealedTiles: ["1m", "2m", "3m", "4p", "5p", "6p", "7s", "8s", "9s", "5z", "5z", "6z", "6z"],
        winningTile: "6z",
        patterns: ["Menzen Tsumo", "Pinfu"],
        scoreHeadline: "4,000 pts",
      },
    });

    expect(ctrl.dataUrl.startsWith("data:image/svg+xml")).toBe(true);
    expect(el.querySelector("svg")).not.toBeNull();
    expect(el.querySelector("a")?.getAttribute("download")).toBe("openmahjong-win-riichi.svg");
    ctrl.destroy();
  });

  it("updates voice verbosity toggles for Player, Opponents, and Bots", () => {
    const el = document.createElement("div");
    const changes: unknown[] = [];
    const ctrl = mountVoiceSettingsPanel(el, {
      initial: { enabled: false, player: true, opponents: true, bots: true },
      onChange: (next) => changes.push(next),
    });

    const enabledBox = el.querySelector<HTMLInputElement>('input[name="voice-enabled"]')!;
    enabledBox.checked = true;
    enabledBox.dispatchEvent(new Event("change"));

    const botsBox = el.querySelector<HTMLInputElement>('input[name="voice-bots"]')!;
    botsBox.checked = false;
    botsBox.dispatchEvent(new Event("change"));

    expect(ctrl.getValue()).toMatchObject({ enabled: true, bots: false });
    expect(changes).toHaveLength(2);
    ctrl.destroy();
  });

  it("disables media bar in Ranked rooms and supports audio-first join + per-seat mute in Custom rooms", async () => {
    const rankedEl = document.createElement("div");
    mountRoomMediaBar(rankedEl, {
      origin: "ranked",
      pace: "live",
      seats: [{ seat: 1, name: "South" }],
    });
    expect(rankedEl.querySelector("button")).toBeNull();

    const customEl = document.createElement("div");
    const joinedModes: string[] = [];
    const ctrl = mountRoomMediaBar(customEl, {
      origin: "custom",
      pace: "live",
      seats: [
        { seat: 1, name: "South" },
        { seat: 2, name: "West" },
      ],
      onJoinMedia: (mode) => {
        joinedModes.push(mode);
      },
    });

    const joinVoiceBtn = [...customEl.querySelectorAll("button")].find((b) =>
      b.textContent === "Join Voice",
    )!;
    joinVoiceBtn.click();
    await new Promise((r) => setTimeout(r, 0));

    expect(joinedModes).toEqual(["audio"]);
    expect(ctrl.getState().joined).toBe(true);
    expect(ctrl.getState().cameraEnabled).toBe(false);

    const muteSouth = customEl.querySelector<HTMLButtonElement>('button[data-seat="1"]')!;
    muteSouth.click();
    expect(ctrl.getState().mutedSeats.has(1)).toBe(true);
    ctrl.destroy();
  });
});
