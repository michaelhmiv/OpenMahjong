export {
  SOLITAIRE_LAYOUTS,
  SOLITAIRE_LAYOUT_IDS,
  type SlotCoord,
  type SolitaireLayout,
  type SolitaireLayoutId,
} from "./layouts.js";
export {
  SolitaireGame,
  createSolvableBoard,
  isSlotFree,
  matchGroupOf,
  tilesMatch,
  type SolitaireMove,
  type SolitaireStatus,
  type SolitaireTile,
} from "./engine.js";
export {
  emptySolitaireStats,
  loadSolitaireStats,
  recordSolitaireResult,
  type SolitaireLayoutStats,
  type SolitaireStats,
} from "./store.js";
export {
  mountSolitaireBoard,
  type SolitaireUiController,
  type SolitaireUiOptions,
} from "./solitaire-ui.js";
