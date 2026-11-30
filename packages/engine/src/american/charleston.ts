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
    const chosen = submissions.map((sub, seat) => {
      const blind = sub.blindCount ?? 0;
      if (!Number.isInteger(blind) || blind < 0 || blind > 3 || (blind > 0 && !allowBlind)) {
        throw new Error(`Seat ${seat}: invalid blind count in ${this.phase}`);
      }
      if (sub.tileIds.length + blind !== 3 || new Set(sub.tileIds).size !== sub.tileIds.length) {
        throw new Error(`Seat ${seat}: pass must total three distinct tiles`);
      }
      return this.selectedTiles(seat, sub.tileIds);
    });
    if (chosen.every((tiles) => tiles.length === 0)) {
      throw new Error("One player must supply a rack tile to start a blind pass");
    }
    // An outgoing slot after the explicitly selected tiles is supplied by
    // the corresponding, still-unseen slot from this pass's upstream seat.
    const outgoingTile = (seat: number, position: number): AmericanTile => {
      const own = chosen[seat]!;
      if (position < own.length) return own[position]!;
      return outgoingTile((seat + 4 - offset) % 4, position - own.length);
    };
    const nextHands = this.hands.map((hand, seat) => {
      const sent = new Set(chosen[seat]!.map((tile) => tile.id));
      const blind = 3 - chosen[seat]!.length;
      const upstream = (seat + 4 - offset) % 4;
      const incoming: AmericanTile[] = [];
      for (let position = blind; position < 3; position++) {
        incoming.push(outgoingTile(upstream, position));
      }
      return [...hand.filter((tile) => !sent.has(tile.id)), ...incoming];
    });
    this.replaceHands(nextHands);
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
    if (continueVotes.length !== 4 || continueVotes.some((vote) => typeof vote !== "boolean"))
      throw new Error("Four Charleston votes are required");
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
    const selected = offers.map((ids, seat) => {
      if (ids.length > 3 || new Set(ids).size !== ids.length) {
        throw new Error(`Seat ${seat}: invalid courtesy offer`);
      }
      return this.selectedTiles(seat, ids);
    });
    const nextHands = this.hands.map((hand, seat) => {
      const own = selected[seat]!;
      const across = selected[(seat + 2) % 4]!;
      const count = Math.min(own.length, across.length);
      const send = new Set(own.slice(0, count).map((tile) => tile.id));
      return [...hand.filter((tile) => !send.has(tile.id)), ...across.slice(0, count)];
    });
    this.replaceHands(nextHands);
    this.phase = "complete";
    return this.phase;
  }
  private selectedTiles(seat: number, ids: readonly number[]): AmericanTile[] {
    return ids.map((id) => {
      const tile = this.hands[seat]!.find((candidate) => candidate.id === id);
      if (!tile) throw new Error(`Seat ${seat}: pass tile ${id} not in rack`);
      if (isAmericanJoker(tile)) throw new Error("Jokers cannot be passed in Charleston");
      return tile;
    });
  }

  private replaceHands(next: readonly AmericanTile[][]): void {
    for (let seat = 0; seat < 4; seat++) {
      this.hands[seat] = next[seat]!.sort((a, b) => a.type - b.type || a.id - b.id);
    }
  }

}
