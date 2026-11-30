import type { GameEvent } from "@openmahjong/engine";
import type { VoiceEvent, VoiceSpeaker } from "./voice.js";

const SUITS = ["m", "p", "s"] as const;

export function voiceForGameEvent(event: GameEvent, speaker: VoiceSpeaker): VoiceEvent | null {
  switch (event.type) {
    case "discard": {
      const type = Math.floor(Number(event["tile"]) / 4);
      if (!Number.isInteger(type) || type < 0 || type >= 34) return null;
      const tile = type < 27 ? `${type % 9 + 1}${SUITS[Math.floor(type / 9)]}` : `${type - 26}z`;
      return { kind: "discard", tile, speaker };
    }
    case "call": {
      const kind = event["kind"];
      return { kind: "call", call: kind === "chi" || kind === "pon" ? kind : "kan", speaker };
    }
    case "kan": return { kind: "call", call: "kan", speaker };
    case "riichi": return { kind: "call", call: "riichi", speaker };
    case "win": return { kind: "call", call: event["winType"] === "ron" ? "ron" : "tsumo", speaker };
    case "flower": return { kind: "call", call: "flower", speaker };
    default: return null;
  }
}
