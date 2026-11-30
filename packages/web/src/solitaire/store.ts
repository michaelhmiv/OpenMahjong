/**
 * Local persistence for Mahjong Solitaire statistics (#117).
 * Mirrors packages/web/src/settings.ts localStorage safety guarantees.
 */

import { SOLITAIRE_LAYOUT_IDS, type SolitaireLayoutId } from "./layouts.js";

export interface SolitaireLayoutStats {
  readonly played: number;
  readonly won: number;
  readonly bestTimeMs: number | null;
}

export type SolitaireStats = Record<SolitaireLayoutId, SolitaireLayoutStats>;

const SOLITAIRE_STATS_KEY = "openmahjong.solitaire.stats.v1";

function emptyLayoutStats(): SolitaireLayoutStats {
  return { played: 0, won: 0, bestTimeMs: null };
}

export function emptySolitaireStats(): SolitaireStats {
  return {
    turtle: emptyLayoutStats(),
    pyramid: emptyLayoutStats(),
    bridge: emptyLayoutStats(),
  };
}

export function loadSolitaireStats(): SolitaireStats {
  const result = emptySolitaireStats();
  try {
    const raw = localStorage.getItem(SOLITAIRE_STATS_KEY);
    if (!raw || raw.length > 64 * 1024) return result;
    const parsed = JSON.parse(raw) as Partial<Record<SolitaireLayoutId, Partial<SolitaireLayoutStats>>>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return result;
    for (const id of SOLITAIRE_LAYOUT_IDS) {
      const row = parsed[id];
      if (!row || typeof row !== "object") continue;
      result[id] = {
        played: typeof row.played === "number" && Number.isSafeInteger(row.played) && row.played >= 0 ? row.played : 0,
        won: typeof row.won === "number" && Number.isSafeInteger(row.won) && row.won >= 0 ? row.won : 0,
        bestTimeMs:
          typeof row.bestTimeMs === "number" && Number.isSafeInteger(row.bestTimeMs) && row.bestTimeMs > 0
            ? row.bestTimeMs
            : null,
      };
    }
  } catch {
    // Storage unavailable or malformed: return empty defaults.
  }
  return result;
}

export function recordSolitaireResult(
  layout: SolitaireLayoutId,
  won: boolean,
  elapsedMs: number,
): SolitaireStats {
  const stats = loadSolitaireStats();
  const prev = stats[layout];
  const validMs = Number.isSafeInteger(elapsedMs) && elapsedMs > 0 ? elapsedMs : null;
  stats[layout] = {
    played: prev.played + 1,
    won: prev.won + (won ? 1 : 0),
    bestTimeMs:
      won && validMs !== null
        ? prev.bestTimeMs === null
          ? validMs
          : Math.min(prev.bestTimeMs, validMs)
        : prev.bestTimeMs,
  };
  try {
    localStorage.setItem(SOLITAIRE_STATS_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota/access errors.
  }
  return stats;
}
