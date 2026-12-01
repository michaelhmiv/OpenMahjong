/** The learning views use the same card as the American engine. */
import { PRACTICE_CARD, type AmericanHand, type AmericanGroup, type AmericanCardSection } from "@openmahjong/engine";

export type PracticeCardGroup = AmericanGroup;
export type PracticeCardHand = AmericanHand;
export type PracticeCardSection = AmericanCardSection;
export const PRACTICE_CARD_LABEL = PRACTICE_CARD.label;
export const PRACTICE_CARD_SECTIONS = PRACTICE_CARD.sections;
export const PRACTICE_CARD_HANDS = PRACTICE_CARD.hands;

export function practiceCardHand(id: string): PracticeCardHand {
  const hand = PRACTICE_CARD_HANDS.find((entry) => entry.id === id);
  if (!hand) throw new Error(`Unknown practice card hand: ${id}`);
  return hand;
}
export function practiceCardTiles(hand: PracticeCardHand): number {
  return hand.groups.reduce((sum, group) => sum + group.count, 0);
}
