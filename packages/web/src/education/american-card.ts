/**
 * The Open Mahjong Practice Card — data, notation and feasibility.
 *
 * The card data ships verbatim in practice-card.json (invented for
 * Open Mahjong from the pattern grammar of American mahjong; no
 * published card was consulted — see the generation record in the
 * design docs). This module is the app's typed view of that file,
 * plus the feasibility checker: check-card.mjs from the card's
 * design phase, re-expressed here so the card's physical legality
 * is guarded by the repo's own tests (test/american-card.test.ts).
 */
import { PRACTICE_CARD, type AmericanCardSection, type AmericanGroup, type AmericanHand } from "@openmahjong/engine";
export { PRACTICE_CARD, PRACTICE_CARD_LABEL, checkPracticeCard, practiceGroupGlyph as groupGlyph, type AmericanHand, type PracticeCard } from "@openmahjong/engine";
import { practiceGroupGlyph as groupGlyph } from "@openmahjong/engine";

export function cardSections(): readonly AmericanCardSection[] {
  return PRACTICE_CARD.sections;
}

export function sectionHands(sectionId: string): readonly AmericanHand[] {
  return PRACTICE_CARD.hands.filter((h) => h.section === sectionId);
}

export function cardHandCount(): number {
  return PRACTICE_CARD.hands.length;
}

/** The notation ink class a group renders in. Colour is data: the
 * class follows the group's suit (or its dragon kind), exactly as
 * the approved card renderings typeset it. The three non-palette
 * inks behind s1/drg/drw are recorded in design-rules §17. */
export function groupInkClass(group: AmericanGroup): string {
  switch (group.kind) {
    case "number":
      return `s${group.suit}`;
    case "wind":
      return "wnd";
    case "flower":
      return "fl";
    case "dragon":
      return group.dragon === "green"
        ? "drg"
        : group.dragon === "red"
          ? "drr"
          : "drw";
  }
}

/** A hand's notation as (text, ink class) spans — the printed
 * notation string zipped with the structured groups, the same
 * pairing the rendering generator asserted. */
export function handNotationSpans(
  hand: AmericanHand,
): { text: string; ink: string }[] {
  const tokens = hand.notation.split(" ");
  return hand.groups.map((group, i) => ({
    text: tokens[i] ?? groupGlyph(group),
    ink: groupInkClass(group),
  }));
}
