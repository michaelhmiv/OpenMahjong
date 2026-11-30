/**
 * Event-driven spoken voice announcement queue for table accessibility.
 *
 * Supports:
 * - All 5 shipped locales (`en`, `zh-Hans`, `zh-Hant`, `ja`, `ko`)
 * - Compact pre-recorded audio sprite packs (played via WebAudio when registered)
 * - Automatic `window.speechSynthesis` fallback when no sprite pack covers a cue
 * - Separate verbosity toggles for Player, Opponents, and Bots
 * - Tap-to-skip (`skipCurrent()` / `clear()`) and reduced-motion throttling
 */

export type VoiceLocale = "en" | "zh-Hans" | "zh-Hant" | "ja" | "ko";
export type VoiceSpeaker = "player" | "opponent" | "bot";
export type VoiceCallKind =
  | "chi"
  | "pon"
  | "kan"
  | "riichi"
  | "ron"
  | "tsumo"
  | "mahjong"
  | "chow"
  | "pung"
  | "kong"
  | "flower";

export interface VoiceVerbosity {
  enabled: boolean;
  player: boolean;
  opponents: boolean;
  bots: boolean;
  /** Speech rate multiplier (0.75 – 1.5, default 1.0). */
  rate?: number;
}

export const DEFAULT_VOICE_VERBOSITY: VoiceVerbosity = {
  enabled: false,
  player: true,
  opponents: true,
  bots: true,
  rate: 1.0,
};

export interface VoiceSpritePack {
  locale: VoiceLocale;
  url: string;
  /** Map from cue key (e.g. `"call:pon"`, `"tile:5m"`) to `[startSec, durationSec]`. */
  sprites: Readonly<Record<string, readonly [number, number]>>;
}

export type VoiceEvent =
  | {
      kind: "call";
      call: VoiceCallKind;
      speaker: VoiceSpeaker;
      priority?: "high" | "normal";
    }
  | {
      kind: "discard";
      /** Compact tile code such as `"1m"`, `"5p"`, `"9s"`, `"1z"`–`"7z"`, `"flower"`, `"joker"`. */
      tile: string;
      speaker: VoiceSpeaker;
      priority?: "high" | "normal";
    }
  | {
      kind: "custom";
      text: string;
      spriteKey?: string;
      speaker: VoiceSpeaker;
      priority?: "high" | "normal";
    };

export interface VoiceQueueOptions {
  locale?: VoiceLocale;
  verbosity?: Partial<VoiceVerbosity>;
  reducedMotion?: boolean;
  /** Optional custom speech sink for testing or native bridges. */
  speakText?: (text: string, lang: string, rate: number, onDone: () => void) => () => void;
  /** Optional custom sprite player for testing or preloaded AudioBuffers. */
  playSprite?: (
    pack: VoiceSpritePack,
    key: string,
    range: readonly [number, number],
    onDone: () => void,
    onError?: () => void,
  ) => () => void;
}

export const VOICE_BCP47: Readonly<Record<VoiceLocale, string>> = {
  en: "en-US",
  "zh-Hans": "zh-CN",
  "zh-Hant": "zh-TW",
  ja: "ja-JP",
  ko: "ko-KR",
};

const CALL_PHRASES: Readonly<Record<VoiceLocale, Readonly<Record<VoiceCallKind, string>>>> = {
  en: {
    chi: "Chi",
    pon: "Pon",
    kan: "Kan",
    riichi: "Riichi",
    ron: "Ron",
    tsumo: "Tsumo",
    mahjong: "Mahjong",
    chow: "Chow",
    pung: "Pung",
    kong: "Kong",
    flower: "Flower",
  },
  "zh-Hans": {
    chi: "吃",
    pon: "碰",
    kan: "杠",
    riichi: "立直",
    ron: "荣和",
    tsumo: "自摸",
    mahjong: "胡牌",
    chow: "吃",
    pung: "碰",
    kong: "杠",
    flower: "补花",
  },
  "zh-Hant": {
    chi: "吃",
    pon: "碰",
    kan: "槓",
    riichi: "立直",
    ron: "榮和",
    tsumo: "自摸",
    mahjong: "胡牌",
    chow: "吃",
    pung: "碰",
    kong: "槓",
    flower: "補花",
  },
  ja: {
    chi: "チー",
    pon: "ポン",
    kan: "カン",
    riichi: "リーチ",
    ron: "ロン",
    tsumo: "ツモ",
    mahjong: "ロン",
    chow: "チー",
    pung: "ポン",
    kong: "カン",
    flower: "花牌",
  },
  ko: {
    chi: "치",
    pon: "퐁",
    kan: "깡",
    riichi: "리치",
    ron: "론",
    tsumo: "쯔모",
    mahjong: "마작",
    chow: "치",
    pung: "퐁",
    kong: "깡",
    flower: "화패",
  },
};

const SUIT_NAMES: Readonly<Record<VoiceLocale, Readonly<Record<"m" | "p" | "s", string>>>> = {
  en: { m: "Characters", p: "Dots", s: "Bamboo" },
  "zh-Hans": { m: "万", p: "筒", s: "条" },
  "zh-Hant": { m: "萬", p: "筒", s: "索" },
  ja: { m: "萬", p: "筒", s: "索" },
  ko: { m: "만", p: "통", s: "삭" },
};

const HONOR_NAMES: Readonly<Record<VoiceLocale, readonly string[]>> = {
  en: ["East", "South", "West", "North", "White Dragon", "Green Dragon", "Red Dragon"],
  "zh-Hans": ["东风", "南风", "西风", "北风", "白板", "发财", "红中"],
  "zh-Hant": ["東風", "南風", "西風", "北風", "白板", "發財", "紅中"],
  ja: ["トン", "ナン", "シャー", "ペー", "ハク", "ハツ", "チュン"],
  ko: ["동", "남", "서", "북", "백", "발", "중"],
};

const SPECIAL_TILES: Readonly<Record<VoiceLocale, Readonly<{ flower: string; joker: string }>>> = {
  en: { flower: "Flower", joker: "Joker" },
  "zh-Hans": { flower: "花牌", joker: "百搭" },
  "zh-Hant": { flower: "花牌", joker: "百搭" },
  ja: { flower: "花牌", joker: "ジョーカー" },
  ko: { flower: "화패", joker: "조커" },
};

export function normalizeVoiceLocale(locale: string | undefined): VoiceLocale {
  if (locale === "zh-Hans" || locale === "zh-Hant" || locale === "ja" || locale === "ko") {
    return locale;
  }
  if (locale?.startsWith("zh-TW") || locale?.startsWith("zh-HK")) return "zh-Hant";
  if (locale?.startsWith("zh")) return "zh-Hans";
  if (locale?.startsWith("ja")) return "ja";
  if (locale?.startsWith("ko")) return "ko";
  return "en";
}

export function formatTileSpeech(tile: string, locale: VoiceLocale): string {
  const clean = tile.trim().toLowerCase();
  if (clean === "flower" || clean.startsWith("f")) return SPECIAL_TILES[locale].flower;
  if (clean === "joker" || clean === "j") return SPECIAL_TILES[locale].joker;

  const suited = /^([0-9])([mps])$/.exec(clean);
  if (suited) {
    const rank = suited[1] === "0" ? "5" : suited[1]!;
    const suit = suited[2] as "m" | "p" | "s";
    return locale === "en"
      ? `${rank} ${SUIT_NAMES.en[suit]}`
      : `${rank}${SUIT_NAMES[locale][suit]}`;
  }

  const honor = /^([1-7])z$/.exec(clean);
  if (honor) {
    const idx = Number(honor[1]) - 1;
    return HONOR_NAMES[locale][idx] ?? tile;
  }

  return tile;
}

export function formatVoicePhrase(event: VoiceEvent, locale: VoiceLocale): string {
  if (event.kind === "call") return CALL_PHRASES[locale][event.call];
  if (event.kind === "discard") return formatTileSpeech(event.tile, locale);
  return event.text;
}

export function spriteKeyForEvent(event: VoiceEvent): string | null {
  if (event.kind === "call") return `call:${event.call}`;
  if (event.kind === "discard") return `tile:${event.tile.trim().toLowerCase()}`;
  return event.spriteKey ?? null;
}

interface QueuedCue {
  text: string;
  spriteKey: string | null;
  priority: "high" | "normal";
}

export class VoiceQueue {
  private locale: VoiceLocale;
  private verbosity: VoiceVerbosity;
  private reducedMotion: boolean;
  private readonly spritePacks = new Map<VoiceLocale, VoiceSpritePack>();
  private readonly queue: QueuedCue[] = [];
  private activeCancel: (() => void) | null = null;
  private playback = 0;
  private readonly speakTextFn: (
    text: string,
    lang: string,
    rate: number,
    onDone: () => void,
  ) => () => void;
  private readonly playSpriteFn:
    | ((
        pack: VoiceSpritePack,
        key: string,
        range: readonly [number, number],
        onDone: () => void,
        onError?: () => void,
      ) => () => void)
    | null;

  constructor(options: VoiceQueueOptions = {}) {
    this.locale = options.locale ?? "en";
    this.verbosity = {
      ...DEFAULT_VOICE_VERBOSITY,
      ...options.verbosity,
    };
    this.reducedMotion = options.reducedMotion ?? false;
    this.speakTextFn = options.speakText ?? defaultBrowserSpeak;
    this.playSpriteFn = options.playSprite ?? (typeof Audio === "undefined" ? null : playBrowserSprite);
  }

  setLocale(locale: string): void {
    this.locale = normalizeVoiceLocale(locale);
  }

  setVerbosity(verbosity: Partial<VoiceVerbosity>): void {
    this.verbosity = { ...this.verbosity, ...verbosity };
    if (!this.verbosity.enabled) this.clear();
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (reduced && this.queue.length > 1) {
      this.queue.splice(1);
    }
  }

  registerSpritePack(pack: VoiceSpritePack): void {
    this.spritePacks.set(pack.locale, pack);
  }

  get pendingCount(): number {
    return this.queue.length;
  }

  get isSpeaking(): boolean {
    return this.activeCancel !== null;
  }

  private allowsSpeaker(speaker: VoiceSpeaker): boolean {
    if (!this.verbosity.enabled) return false;
    if (speaker === "player") return this.verbosity.player;
    if (speaker === "opponent") return this.verbosity.opponents;
    return this.verbosity.bots;
  }

  /**
   * Enqueues a table event for spoken playback. Returns `true` if accepted,
   * or `false` if filtered out by verbosity or reduced-motion throttling.
   */
  enqueue(event: VoiceEvent): boolean {
    if (!this.allowsSpeaker(event.speaker)) return false;

    const priority: "high" | "normal" =
      event.priority ?? (event.kind === "call" ? "high" : "normal");

    // Reduced-motion guardrail: keep cues crisp and avoid audio backlog
    // during rapid play by dropping normal-priority chatter while speaking.
    if (this.reducedMotion) {
      if (priority === "normal" && (this.isSpeaking || this.queue.length > 0)) {
        return false;
      }
      if (priority === "high") {
        this.queue.length = 0;
      }
    }

    const text = formatVoicePhrase(event, this.locale);
    if (!text.trim()) return false;

    const cue: QueuedCue = {
      text,
      spriteKey: spriteKeyForEvent(event),
      priority,
    };

    if (priority === "high") {
      // High-priority calls (Ron, Tsumo, Riichi, Pon) supersede queued discards.
      const firstHighIdx = this.queue.findIndex((item) => item.priority === "normal");
      if (firstHighIdx >= 0) this.queue.splice(firstHighIdx, 0, cue);
      else this.queue.push(cue);
    } else {
      // Bound normal queue depth so rapid turns never build a long speech backlog.
      if (this.queue.length >= 4) this.queue.shift();
      this.queue.push(cue);
    }

    if (!this.activeCancel) this.pump();
    return true;
  }

  /** Tap-to-skip: cancels the currently playing cue and advances to the next. */
  skipCurrent(): void {
    const cancel = this.activeCancel;
    this.playback++;
    this.activeCancel = null;
    if (cancel) cancel();
    this.pump();
  }

  /** Stops active speech and clears all queued cues. */
  clear(): void {
    this.queue.length = 0;
    const cancel = this.activeCancel;
    this.playback++;
    this.activeCancel = null;
    if (cancel) cancel();
  }

  private pump(): void {
    if (this.activeCancel) return;
    const next = this.queue.shift();
    if (!next) return;

    const playback = ++this.playback;
    let completed = false;
    const current = () => !completed && this.playback === playback;
    const finish = () => {
      if (!current()) return;
      completed = true;
      this.activeCancel = null;
      this.pump();
    };
    const speak = () => {
      if (!current()) return;
      const rate = Math.max(0.75, Math.min(1.5, this.verbosity.rate ?? 1.0));
      const cancel = this.speakTextFn(next.text, VOICE_BCP47[this.locale], rate, finish);
      if (current()) this.activeCancel = cancel;
    };
    const pack = this.spritePacks.get(this.locale);
    const range = pack && next.spriteKey ? pack.sprites[next.spriteKey] : undefined;
    if (pack && next.spriteKey && range && this.playSpriteFn) {
      let fellBack = false;
      const fallback = () => {
        if (fellBack || !current()) return;
        fellBack = true;
        speak();
      };
      try {
        const cancel = this.playSpriteFn(pack, next.spriteKey, range, () => {
          if (!fellBack) finish();
        }, fallback);
        if (!fellBack && current()) this.activeCancel = cancel;
      } catch { fallback(); }
    } else speak();

  }
}

function playBrowserSprite(
  pack: VoiceSpritePack, _key: string, [start, duration]: readonly [number, number],
  done: () => void, failed?: () => void,
): () => void {
  const audio = new Audio(pack.url);
  let active = true;
  const stop = () => {
    active = false;
    audio.pause();
    audio.onloadedmetadata = audio.ontimeupdate = audio.onended = audio.onerror = null;
  };
  const fail = () => { if (active) { stop(); failed?.(); } };
  audio.onerror = fail;
  audio.onloadedmetadata = () => {
    audio.currentTime = start;
    void audio.play().catch(fail);
  };
  audio.ontimeupdate = () => {
    if (active && audio.currentTime >= start + duration) { stop(); done(); }
  };
  audio.onended = () => { if (active) { stop(); done(); } };
  return stop;
}

function defaultBrowserSpeak(
  text: string,
  lang: string,
  rate: number,
  onDone: () => void,
): () => void {
  if (
    typeof window === "undefined" ||
    typeof window.speechSynthesis === "undefined" ||
    typeof SpeechSynthesisUtterance === "undefined"
  ) {
    onDone();
    return () => {};
  }

  let finished = false;
  const done = () => {
    if (finished) return;
    finished = true;
    onDone();
  };

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = lang;
  utterance.rate = rate;
  utterance.onend = done;
  utterance.onerror = done;
  window.speechSynthesis.speak(utterance);

  return () => {
    finished = true;
    window.speechSynthesis.cancel();
  };
}
