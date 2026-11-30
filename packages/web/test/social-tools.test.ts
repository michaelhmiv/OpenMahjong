import { describe, expect, it } from "vitest";
import {
  VoiceQueue,
  formatVoicePhrase,
  type VoiceLocale,
  type VoiceSpritePack,
} from "../src/sound.js";
import {
  buildRoomInviteUrl,
  createInitialMediaSessionState,
  encodeQrMatrix,
  isRoomMediaAllowed,
  renderQrSvg,
  renderWinningHandCardDataUrl,
  renderWinningHandCardSvg,
  shareContent,
  toggleSeatMute,
} from "../src/social/index.js";

describe("VoiceQueue & multi-locale announcements (#118)", () => {
  it("formats calls and tiles across all 5 shipped locales", () => {
    const locales: VoiceLocale[] = ["en", "zh-Hans", "zh-Hant", "ja", "ko"];
    for (const loc of locales) {
      expect(formatVoicePhrase({ kind: "call", call: "pon", speaker: "player" }, loc).length).toBeGreaterThan(0);
      expect(formatVoicePhrase({ kind: "discard", tile: "5m", speaker: "bot" }, loc).length).toBeGreaterThan(0);
      expect(formatVoicePhrase({ kind: "discard", tile: "7z", speaker: "opponent" }, loc).length).toBeGreaterThan(0);
    }
    expect(formatVoicePhrase({ kind: "call", call: "riichi", speaker: "player" }, "ja")).toBe("リーチ");
    expect(formatVoicePhrase({ kind: "discard", tile: "1m", speaker: "player" }, "en")).toBe("1 Characters");
    expect(formatVoicePhrase({ kind: "call", call: "kan", speaker: "player" }, "zh-Hant")).toBe("槓");
  });

  it("respects player, opponent, and bot verbosity toggles", () => {
    const spoken: string[] = [];
    const queue = new VoiceQueue({
      locale: "en",
      verbosity: { enabled: true, player: true, opponents: false, bots: false },
      speakText: (text, _lang, _rate, onDone) => {
        spoken.push(text);
        onDone();
        return () => {};
      },
    });

    expect(queue.enqueue({ kind: "call", call: "pon", speaker: "player" })).toBe(true);
    expect(queue.enqueue({ kind: "call", call: "chi", speaker: "opponent" })).toBe(false);
    expect(queue.enqueue({ kind: "discard", tile: "3p", speaker: "bot" })).toBe(false);
    expect(spoken).toEqual(["Pon"]);
  });

  it("uses registered audio sprite packs before falling back to speechSynthesis", () => {
    const events: string[] = [];
    const pack: VoiceSpritePack = {
      locale: "ja",
      url: "/audio/ja-sprite.ogg",
      sprites: { "call:pon": [1.2, 0.45] },
    };

    const queue = new VoiceQueue({
      locale: "ja",
      verbosity: { enabled: true, player: true, opponents: true, bots: true },
      playSprite: (_pack, key, _range, onDone) => {
        events.push(`sprite:${key}`);
        onDone();
        return () => {};
      },
      speakText: (text, lang, _rate, onDone) => {
        events.push(`tts:${lang}:${text}`);
        onDone();
        return () => {};
      },
    });
    queue.registerSpritePack(pack);

    queue.enqueue({ kind: "call", call: "pon", speaker: "player" });
    queue.enqueue({ kind: "call", call: "riichi", speaker: "player" });

    expect(events).toEqual(["sprite:call:pon", "tts:ja-JP:リーチ"]);
  });

  it("honors tap-to-skip and reduced-motion throttling", () => {
    let cancelCount = 0;
    const spoken: string[] = [];
    const finishers: (() => void)[] = [];

    const queue = new VoiceQueue({
      locale: "en",
      reducedMotion: true,
      verbosity: { enabled: true, player: true, opponents: true, bots: true },
      speakText: (text, _lang, _rate, onDone) => {
        spoken.push(text);
        finishers.push(onDone);
        return () => {
          cancelCount++;
        };
      },
    });

    // First discard starts speaking; second discard is dropped under reduced-motion.
    expect(queue.enqueue({ kind: "discard", tile: "2s", speaker: "bot" })).toBe(true);
    expect(queue.enqueue({ kind: "discard", tile: "4s", speaker: "bot" })).toBe(false);
    // High-priority call is still queued and plays immediately after tap-to-skip.
    expect(queue.enqueue({ kind: "call", call: "ron", speaker: "opponent" })).toBe(true);

    queue.skipCurrent();
    expect(cancelCount).toBe(1);
    expect(spoken).toEqual(["2 Bamboo", "Ron"]);
  });
});

describe("QR invites, native share helper, winning-hand cards & media state (#118)", () => {
  it("encodes valid QR matrices and crisp SVG markup for custom-room invite URLs", () => {
    const inviteUrl = buildRoomInviteUrl("https://openmahjong.app", "abc123XYZ");
    expect(inviteUrl).toBe("https://openmahjong.app/#/join/abc123XYZ");

    const matrix = encodeQrMatrix(inviteUrl);
    expect(matrix.length).toBeGreaterThanOrEqual(25);
    expect(matrix.length).toBe(matrix[0]!.length);
    // Top-left 7x7 finder outer ring must be dark.
    for (let i = 0; i < 7; i++) {
      expect(matrix[0]![i]).toBe(true);
      expect(matrix[6]![i]).toBe(true);
      expect(matrix[i]![0]).toBe(true);
      expect(matrix[i]![6]).toBe(true);
    }

    const svg = renderQrSvg(inviteUrl, { size: 180 });
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('width="180" height="180"');
    expect(svg).toContain("<path d=");
  });

  it("falls back cleanly across Capacitor Share -> Web Share -> Clipboard", async () => {
    const capCalls: unknown[] = [];
    const r1 = await shareContent(
      { title: "Join my table", url: "https://openmahjong.app/#/join/abc" },
      {
        capacitorShare: {
          async share(opts) {
            capCalls.push(opts);
          },
        },
      },
    );
    expect(r1).toEqual({ shared: true, method: "capacitor" });
    expect(capCalls).toHaveLength(1);

    const r2 = await shareContent(
      { title: "Join my table", url: "https://openmahjong.app/#/join/abc" },
      { webShare: async () => {} },
    );
    expect(r2).toEqual({ shared: true, method: "web-share" });

    let copied = "";
    const r3 = await shareContent(
      { text: "Join table:", url: "https://openmahjong.app/#/join/abc" },
      {
        writeClipboard: async (text) => {
          copied = text;
        },
      },
    );
    expect(r3).toEqual({ shared: true, method: "clipboard" });
    expect(copied).toBe("Join table: https://openmahjong.app/#/join/abc");
  });

  it("renders XML-safe winning-hand SVG summary cards and data URLs", () => {
    const svg = renderWinningHandCardSvg({
      variantLabel: "Riichi",
      winnerName: "Alice <East>",
      seatWind: "East",
      winType: "Tsumo",
      concealedTiles: ["1m", "2m", "3m", "4p", "5p", "6p", "7s", "8s", "9s", "7z", "7z"],
      melds: [["1z", "1z", "1z"]],
      winningTile: "7z",
      patterns: ["Menzen Tsumo", "Yakuhai (Red)", "Dora 2"],
      scoreHeadline: "8,000 pts · Mangan",
      scoreDetail: "4 Han · 40 Fu",
    });

    expect(svg).toContain("RIICHI");
    expect(svg).toContain("Alice &lt;East&gt;");
    expect(svg).not.toContain("Alice <East>");
    expect(svg).toContain("8,000 pts · Mangan");
    expect(svg).toContain("Yakuhai (Red)");

    const dataUrl = renderWinningHandCardDataUrl({
      variantLabel: "American",
      winnerName: "Bob",
      concealedTiles: ["2m", "2m", "4m", "4m", "6p", "6p", "6p", "8s", "8s", "8s", "joker", "joker", "flower"],
      winningTile: "flower",
      patterns: ["Even Numbers #2"],
      scoreHeadline: "25 pts · Mahjong",
    });
    expect(dataUrl.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
  });

  it("enforces custom-room media eligibility and per-seat mute toggles", () => {
    expect(isRoomMediaAllowed("custom", "live")).toBe(true);
    expect(isRoomMediaAllowed("custom", "relaxed")).toBe(true);
    expect(isRoomMediaAllowed("custom", "correspondence")).toBe(false);
    expect(isRoomMediaAllowed("ranked", "live")).toBe(false);

    const s0 = createInitialMediaSessionState(true);
    expect(s0.mode).toBe("audio");
    expect(s0.cameraEnabled).toBe(false);
    const s1 = toggleSeatMute(s0, 2);
    expect(s1.mutedSeats.has(2)).toBe(true);
    const s2 = toggleSeatMute(s1, 2);
    expect(s2.mutedSeats.has(2)).toBe(false);
  });
});
