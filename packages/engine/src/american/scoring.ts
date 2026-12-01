import type { AmericanHand } from "./card.js";

export function americanHandValue(value: number, jokerless: boolean, singlesPairs: boolean): number {
  return jokerless && !singlesPairs ? value * 2 : value;
}

export function americanPayments(winner: number, discarder: number | null, value: number) {
  return [0, 1, 2, 3].filter(seat => seat !== winner).map(seat => ({
    from: seat, to: winner, amount: value * (discarder === null || seat === discarder ? 2 : 1),
  }));
}

export function scoreAmericanWin(hand: AmericanHand, winner: number, discarder: number | null, jokerless: boolean) {
  const value = americanHandValue(hand.value, jokerless, hand.section === "singles-and-pairs");
  return { base: hand.value, value, payments: americanPayments(winner, discarder, value) };
}
