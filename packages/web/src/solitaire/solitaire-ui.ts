/**
 * Playable 3D-layered Mahjong Solitaire UI (#117).
 *
 * Mounts an interactive client-only Mahjong Solitaire board backed by
 * `SolitaireGame` and `loadSolitaireStats` / `recordSolitaireResult`:
 * - Layout picker: Turtle, Pyramid, Bridge
 * - Positioned 3D tile layers (`x`, `y`, `z` offsets) with free-tile highlighting
 * - Click-to-select & match, Undo, Hint (highlights a free matching pair), Shuffle, New Deal
 * - Local stats display (games played, wins, best moves)
 */

import {
  SOLITAIRE_LAYOUT_IDS,
  type SolitaireLayoutId,
} from "./layouts.js";

const LAYOUT_LABELS: Readonly<Record<SolitaireLayoutId, string>> = {
  turtle: "Turtle",
  pyramid: "Pyramid",
  bridge: "Bridge",
};
import { SolitaireGame, type SolitaireMove, type SolitaireTile } from "./engine.js";
import { loadSolitaireStats, recordSolitaireResult } from "./store.js";

export interface SolitaireUiOptions {
  readonly layout?: SolitaireLayoutId;
  readonly seed?: string | number;
  readonly onExit?: () => void;
  readonly renderTile?: (tile: SolitaireTile) => HTMLElement;
}

export interface SolitaireUiController {
  readonly game: SolitaireGame;
  rerender(): void;
  destroy(): void;
}

const HONOR_GLYPHS = ["東", "南", "西", "北", "白", "發", "中"] as const;

function solitaireTileLabel(type: number): string {
  if (type < 9) return `${type + 1}萬`;
  if (type < 18) return `${type - 8}筒`;
  if (type < 27) return `${type - 17}索`;
  if (type < 34) return HONOR_GLYPHS[type - 27] ?? "字";
  if (type < 38) return `花${type - 33}`;
  return `季${type - 37}`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function mountSolitaireBoard(
  container: HTMLElement,
  options: SolitaireUiOptions = {},
): SolitaireUiController {
  let layout: SolitaireLayoutId = options.layout ?? "turtle";
  let game = new SolitaireGame(layout, options.seed ?? `sol-${Date.now().toString(36)}`);
  let selectedId: number | null = null;
  let hintMove: SolitaireMove | null = null;
  let recordedResult = false;
  let startedAt = performance.now();
  let shuffleStatus = "";
  let destroyed = false;

  const root = el("section", "sol-root");
  root.setAttribute("aria-label", "Mahjong Solitaire Board");
  container.replaceChildren(root);

  function recordResult(won: boolean): void {
    if (recordedResult) return;
    recordedResult = true;
    recordSolitaireResult(layout, won, Math.max(1, Math.round(performance.now() - startedAt)));
  }

  function startNewDeal(nextLayout: SolitaireLayoutId): void {
    if (game.moveCount > 0 || game.shufflesUsed > 0) recordResult(false);
    layout = nextLayout;
    game = new SolitaireGame(layout, `sol-${Date.now().toString(36)}`);
    selectedId = null;
    hintMove = null;
    recordedResult = false;
    startedAt = performance.now();
    shuffleStatus = "";
    rerender();
  }

  function handleTileClick(tile: SolitaireTile): void {
    if (!game.isFree(tile.id)) return;
    hintMove = null;
    if (selectedId === null) {
      selectedId = tile.id;
      rerender();
      return;
    }
    if (selectedId === tile.id) {
      selectedId = null;
      rerender();
      return;
    }
    const matched = game.match(selectedId, tile.id);
    if (matched) {
      selectedId = null;
      if (game.status === "won") recordResult(true);
    } else {
      selectedId = tile.id;
    }
    rerender();
  }

  function rerender(): void {
    if (destroyed) return;
    root.replaceChildren();

    const stats = loadSolitaireStats()[layout];
    const header = el("header", "sol-header");
    header.append(
      el("h2", "sol-title", `Mahjong Solitaire · ${LAYOUT_LABELS[layout]}`),
      el(
        "div",
        "sol-meta",
        `Remaining: ${game.remainingCount} · Moves: ${game.moveCount} · Free pairs: ${game.availableMoves().length} · Wins: ${stats.won}/${stats.played}`,
      ),
    );

    const toolbar = el("div", "sol-toolbar");
    const layoutSelect = el("select", "sol-select");
    layoutSelect.setAttribute("aria-label", "Solitaire layout");
    for (const id of SOLITAIRE_LAYOUT_IDS) {
      const opt = el("option", undefined, LAYOUT_LABELS[id]);
      opt.value = id;
      if (id === layout) opt.selected = true;
      layoutSelect.append(opt);
    }
    layoutSelect.addEventListener("change", () => {
      startNewDeal(layoutSelect.value as SolitaireLayoutId);
    });

    const hintBtn = el("button", "sol-btn", "Hint");
    hintBtn.type = "button";
    hintBtn.addEventListener("click", () => {
      hintMove = game.hint();
      rerender();
    });

    const undoBtn = el("button", "sol-btn", "Undo");
    undoBtn.type = "button";
    undoBtn.disabled = !game.canUndo;
    undoBtn.addEventListener("click", () => {
      game.undo();
      shuffleStatus = "";
      selectedId = null;
      hintMove = null;
      rerender();
    });

    const shuffleBtn = el("button", "sol-btn", "Shuffle");
    shuffleBtn.type = "button";
    shuffleBtn.disabled = game.remainingCount === 0;
    shuffleBtn.addEventListener("click", () => {
      shuffleStatus = game.shuffleRemaining()
        ? ""
        : "This arrangement cannot be reshuffled. Undo a move to continue.";
      selectedId = null;
      hintMove = null;
      rerender();
    });

    const dealBtn = el("button", "sol-btn primary", "New Deal");
    dealBtn.type = "button";
    dealBtn.addEventListener("click", () => startNewDeal(layout));

    toolbar.append(layoutSelect, hintBtn, undoBtn, shuffleBtn, dealBtn);
    if (options.onExit) {
      const backBtn = el("button", "sol-btn secondary", "Back");
      backBtn.type = "button";
      backBtn.addEventListener("click", options.onExit);
      toolbar.append(backBtn);
    }

    root.append(header, toolbar);
    if (shuffleStatus) {
      const notice = el("p", "sol-banner", shuffleStatus);
      notice.setAttribute("role", "status");
      root.append(notice);
    }

    if (game.status === "won") {
      const banner = el("div", "sol-banner won", "Board cleared! You solved this deal.");
      banner.setAttribute("role", "status");
      root.append(banner);
    } else if (game.status === "stuck") {
      const banner = el(
        "div",
        "sol-banner stuck",
        "No free matching pairs left — use Undo or Shuffle to continue.",
      );
      banner.setAttribute("role", "status");
      root.append(banner);
    }

    // Positioned 3D board stage
    const stage = el("div", "sol-stage");
    stage.style.position = "relative";
    stage.style.width = "min(100%, 840px)";
    stage.style.aspectRatio = "840 / 480";

    const freeIds = new Set(game.freeTiles().map((t) => t.id));
    const ordered = [...game.tiles].sort((a, b) => a.z - b.z || a.y - b.y || a.x - b.x);
    for (const tile of ordered) {
      if (tile.removed) continue;
      const isFree = freeIds.has(tile.id);
      const isSelected = selectedId === tile.id;
      const isHinted = hintMove !== null && (hintMove.a === tile.id || hintMove.b === tile.id);

      const classes = ["sol-tile"];
      if (isFree) classes.push("free");
      if (isSelected) classes.push("selected");
      if (isHinted) classes.push("hint");

      const label = solitaireTileLabel(tile.type);
      const btn = el("button", classes.join(" "), options.renderTile ? undefined : label);
      if (options.renderTile) {
        btn.append(options.renderTile(tile));
        btn.setAttribute("aria-label", label);
      }
      btn.type = "button";
      btn.disabled = !isFree;
      btn.dataset["tileId"] = String(tile.id);
      btn.style.position = "absolute";
      btn.style.left = `${(tile.x * 24 - tile.z * 4 + 16) / 8.4}%`;
      btn.style.top = `${(tile.y * 30 - tile.z * 4 + 16) / 4.8}%`;
      btn.style.width = "5.6%";
      btn.style.height = "12%";
      btn.style.padding = "0";
      btn.style.fontSize = "clamp(8px, 2vw, 17px)";
      btn.style.zIndex = String(tile.z * 10 + 1);
      btn.addEventListener("click", () => handleTileClick(tile));
      stage.append(btn);
    }

    root.append(stage);
  }

  rerender();

  return {
    get game() {
      return game;
    },
    rerender,
    destroy() {
      if (game.moveCount > 0 || game.shufflesUsed > 0) recordResult(false);
      destroyed = true;
      container.replaceChildren();
    },
  };
}
