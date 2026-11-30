/**
 * Full American Mahjong Charleston state machine (#116):
 *   1. First Right  (3 tiles right)
 *   2. First Across (3 tiles across)
 *   3. First Left   (3 tiles left — blind pass of 1–3 incoming tiles allowed)
 *   4. Stop / Continue vote (any seat voting "stop" skips the second Charleston)
 *   5. Second Left  (3 tiles left)
 *   6. Second Across (3 tiles across)
 *   7. Second Right (3 tiles right — blind pass of 1–3 incoming tiles allowed)
 *   8. Courtesy Pass (0–3 tiles exchanged across between opposite seats)
 *   9. Complete
 *
 * Jokers may NEVER be passed in any Charleston or courtesy step.
 */

import { isAmericanJoker, type AmericanTile } from "./tiles.js";

export type CharlestonPhase =
  | "first-right"
  | "first-across"
  | "first-left"
  | "stop-vote"
  | "second-left"
  | "second-across"
  | "second-right"
  | "courtesy-pass"
  | "complete";

export interface CharlestonPassSubmission {
  /** Tile IDs from the seat's rack (0..3 if blindCount > 0 on eligible passes). */
  readonly tileIds: readonly number[];
  /** Optional blind-pass count (1..3) on first-left and second-right only. */
  readonly blindCount?: number;
}

const PASS_OFFSET: Readonly<Record<string, number>> = {
  "first-right": 1,
  "first-across": 2,
  "first-left": 3,
  "second-left": 3,
  "second-across": 2,
  "second-right": 1,
};

const BLIND_ALLOWED = new Set<CharlestonPhase>(["first-left", "second-right"]);

const NEXT_PHASE: Readonly<Record<CharlestonPhase, CharlestonPhase>> = {
  "first-right": "first-across",
  "first-across": "first-left",
  "first-left": "stop-vote",
  "stop-vote": "second-left",
  "second-left": "second-across",
  "second-across": "second-right",
  "second-right": "courtesy-pass",
  "courtesy-pass": "complete",
  complete: "complete",
};

export class CharlestonSession {
  phase: CharlestonPhase = "first-right";
  readonly hands: [AmericanTile[], AmericanTile[], AmericanTile[], AmericanTile[]];
  /** Tiles received on the immediately preceding pass, eligible for blind passing. */
  private lastIncoming: [AmericanTile[], AmericanTile[], AmericanTile[], AmericanTile[]] = [
    [],
    [],
    [],
    [],
  ];

  constructor(
    dealtHands: readonly [
      readonly AmericanTile[],
      readonly AmericanTile[],
      readonly AmericanTile[],
      readonly AmericanTile[],
    ],
  ) {
    this.hands = [
      [...dealtHands[0]],
      [...dealtHands[1]],
      [...dealtHands[2]],
      [...dealtHands[3]],
    ];
  }

  /** Execute one 3-tile Charleston pass across all 4 seats. */
  submitPass(
    submissions: readonly [
      CharlestonPassSubmission,
      CharlestonPassSubmission,
      CharlestonPassSubmission,
      CharlestonPassSubmission,
    ],
  ): CharlestonPhase {
    const offset = PASS_OFFSET[this.phase];
    if (offset === undefined) {
      throw new Error(`Cannot submit Charleston pass in phase ${this.phase}`);
    }
    const allowBlind = BLIND_ALLOWED.has(this.phase);
    const outgoing: [AmericanTile[], AmericanTile[], AmericanTile[], AmericanTile[]] = [
      [],
      [],
      [],
      [],
    ];

    for (let seat = 0; seat < 4; seat++) {
      const sub = submissions[seat]!;
      const blind = sub.blindCount ?? 0;
      if (!Number.isInteger(blind) || blind < 0 || blind > 3) {
        throw new Error(`Seat ${seat}: invalid blindCount ${blind}`);
      }
      if (blind > 0 && !allowBlind) {
        throw new Error(`Seat ${seat}: blind pass not allowed in phase ${this.phase}`);
      }
      if (sub.tileIds.length + blind !== 3) {
        throw new Error(`Seat ${seat}: pass must total exactly 3 tiles`);
      }
      const chosenIds = new Set(sub.tileIds);
      if (chosenIds.size !== sub.tileIds.length) {
        throw new Error(`Seat ${seat}: duplicate tile in pass`);
      }

      const hand = this.hands[seat]!;
      const picked: AmericanTile[] = [];
      for (const id of sub.tileIds) {
        const tile = hand.find((t) => t.id === id);
        if (!tile) throw new Error(`Seat ${seat}: pass tile ${id} not in rack`);
        if (isAmericanJoker(tile)) {
          throw new Error(`Seat ${seat}: Jokers cannot be passed in Charleston`);
        }
        picked.push(tile);
      }

      if (blind > 0) {
        // Blind-passed tiles come from the previous pass's non-Joker incoming tiles.
        const eligibleIncoming = this.lastIncoming[seat]!.filter(
          (t) => !chosenIds.has(t.id) && !isAmericanJoker(t) && hand.some((h) => h.id === t.id),
        );
        if (eligibleIncoming.length < blind) {
          throw new Error(`Seat ${seat}: insufficient eligible incoming tiles for blind pass`);
        }
        picked.push(...eligibleIncoming.slice(0, blind));
      }

      const removeIds = new Set(picked.map((t) => t.id));
      this.hands[seat] = hand.filter((t) => !removeIds.has(t.id));
      outgoing[seat] = picked;
    }

    const incoming: [AmericanTile[], AmericanTile[], AmericanTile[], AmericanTile[]] = [
      [],
      [],
      [],
      [],
    ];
    for (let seat = 0; seat < 4; seat++) {
      const dest = (seat + offset) % 4;
      this.hands[dest]!.push(...outgoing[seat]!);
      this.hands[dest]!.sort((a, b) => a.type - b.type || a.id - b.id);
      incoming[dest] = [...outgoing[seat]!];
    }
    this.lastIncoming = incoming;
    this.phase = NEXT_PHASE[this.phase];
    return this.phase;
  }

  /**
   * Vote to continue or stop after the First Charleston.
   * Any single seat voting false ("stop") skips straight to courtesy-pass.
   */
  submitStopVote(continueVotes: readonly [boolean, boolean, boolean, boolean]): CharlestonPhase {
    if (this.phase !== "stop-vote") {
      throw new Error(`Cannot submit stop vote in phase ${this.phase}`);
    }
    const allContinue = continueVotes.every(Boolean);
    this.phase = allContinue ? "second-left" : "courtesy-pass";
    return this.phase;
  }

  /**
   * Courtesy pass between opposite seats (0↔2 and 1↔3).
   * Each pair exchanges min(offerA.length, offerB.length) tiles (0..3), no Jokers.
   */
  submitCourtesyPass(
    offers: readonly [
      readonly number[],
      readonly number[],
      readonly number[],
      readonly number[],
    ],
  ): CharlestonPhase {
    if (this.phase !== "courtesy-pass") {
      throw new Error(`Cannot submit courtesy pass in phase ${this.phase}`);
    }
    const pairs: readonly [number, number][] = [
      [0, 2],
      [1, 3],
    ];
    for (const [seatA, seatB] of pairs) {
      const count = Math.min(3, offers[seatA]!.length, offers[seatB]!.length);
      if (count === 0) continue;
      const takeFrom = (seat: number, ids: readonly number[]): AmericanTile[] => {
        const subset = ids.slice(0, count);
        const set = new Set(subset);
        if (set.size !== count) throw new Error(`Seat ${seat}: duplicate courtesy tile`);
        const tiles: AmericanTile[] = [];
        for (const id of subset) {
          const tile = this.hands[seat]!.find((t) => t.id === id);
          if (!tile) throw new Error(`Seat ${seat}: courtesy tile ${id} not in rack`);
          if (isAmericanJoker(tile)) {
            throw new Error(`Seat ${seat}: Jokers cannot be passed in courtesy pass`);
          }
          tiles.push(tile);
        }
        this.hands[seat] = this.hands[seat]!.filter((t) => !set.has(t.id));
        return tiles;
      };
      const fromA = takeFrom(seatA, offers[seatA]!);
      const fromB = takeFrom(seatB, offers[seatB]!);
      this.hands[seatA]!.push(...fromB);
      this.hands[seatB]!.push(...fromA);
      this.hands[seatA]!.sort((a, b) => a.type - b.type || a.id - b.id);
      this.hands[seatB]!.sort((a, b) => a.type - b.type || a.id - b.id);
    }
    this.phase = "complete";
    return this.phase;
  }
}
