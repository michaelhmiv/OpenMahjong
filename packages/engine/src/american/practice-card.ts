import data from "./practice-card.json" with { type: "json" };
import type { AmericanCardDefinition } from "./card.js";

/** Version 1 of Open Mahjong's original practice card, pinned by online journals. */
export const OPEN_PRACTICE_CARD_VERSION = 1;
export const OPEN_PRACTICE_CARD = data.card as AmericanCardDefinition;
export const OPEN_PRACTICE_CARD_DATA = data;
