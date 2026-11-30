/**
 * Playable 152-tile American Mahjong game engine (#116).
 *
 * Supports:
 * - 152-tile wall with 8 Flowers and 8 Jokers
 * - Full Charleston session before play
 * - On-turn Joker swapping against any seat's exposed meld containing a Joker
 * - Claiming discards for exposures (pung/kong/quint/sextet) or Mahjong
 * - Jokerless double payout & self-draw double payout
 * - Practice toggle (`continueAfterBotWin`) to keep playing after a bot wins
 */

import {
  analyzeOpponentExposures,
  compileCard,
  rankSuggestedHands,
  type AmericanCardDefinition,
  type AmericanCardHand,
  type AmericanExposure,
  type CompiledHandVariant,
  type HandSuggestion,
} from "./card.js";
import { CharlestonSession } from "./charleston.js";
import {
  AMERICAN_JOKER_TYPE,
  createAmericanWall,
  isAmericanJoker,
  type AmericanTile,
} from "./tiles.js";

export interface AmericanSeatState {
  readonly seat: number;
  rack: AmericanTile[];
  exposures: AmericanExposure[];
  discards: AmericanTile[];
  score: number;
  wonInPractice: boolean;
}

export interface JokerSwapOption {
  readonly targetSeat: number;
  readonly exposureIndex: number;
  readonly naturalTileId: number;
  readonly tileType: number;
}

export interface AmericanWinResult {
  readonly winner: number;
  readonly hand: AmericanCardHand;
  readonly selfDraw: boolean;
  readonly fromSeat: number | null;
  readonly jokerless: boolean;
  readonly baseValue: number;
  readonly payments: readonly { readonly seat: number; readonly amount: number }[];
}

export type AmericanClaim =
  | { readonly seat: number; readonly type: "mahjong"; readonly isBot?: boolean }
  | { readonly seat: number; readonly type: "exposure"; readonly tileIds: readonly number[] };

export interface AmericanGameOptions {
  readonly seed: string | number;
  readonly card: AmericanCardDefinition;
  readonly dealer?: number;
  /** Practice toggle (#116): continue the hand after a bot declares Mahjong. */
  readonly continueAfterBotWin?: boolean;
  /** Optional host toggle for opponent-exposure analysis helper. */
  readonly allowExposureAnalysis?: boolean;
}

export class AmericanGame {
  readonly seed: string;
  readonly card: AmericanCardDefinition;
  readonly compiled: readonly CompiledHandVariant[];
  readonly dealer: number;
  readonly continueAfterBotWin: boolean;
  readonly allowExposureAnalysis: boolean;
  readonly players: AmericanSeatState[];
  readonly wall: AmericanTile[];
  private wallPtr = 0;
  currentTurn: number;
  turnStage: "draw" | "discard" | "claims" = "discard";
  phase: "charleston" | "playing" | "finished" = "charleston";
  readonly charleston: CharlestonSession;
  lastDiscard: { readonly seat: number; readonly tile: AmericanTile } | null = null;
  readonly wins: AmericanWinResult[] = [];

  constructor(options: AmericanGameOptions) {
    this.seed = String(options.seed);
    this.card = options.card;
    this.compiled = compileCard(options.card);
    this.dealer = options.dealer ?? 0;
    if (!Number.isInteger(this.dealer) || this.dealer < 0 || this.dealer > 3)
      throw new Error("Invalid American Mahjong dealer seat");
    this.continueAfterBotWin = options.continueAfterBotWin ?? false;
    this.allowExposureAnalysis = options.allowExposureAnalysis ?? true;
    this.wall = createAmericanWall(this.seed);
    this.currentTurn = this.dealer;

    const dealt: [AmericanTile[], AmericanTile[], AmericanTile[], AmericanTile[]] = [
      [],
      [],
      [],
      [],
    ];
    for (let seat = 0; seat < 4; seat++) {
      const count = seat === this.dealer ? 14 : 13;
      for (let i = 0; i < count; i++) {
        dealt[seat]!.push(this.wall[this.wallPtr++]!);
      }
      dealt[seat]!.sort((a, b) => a.type - b.type || a.id - b.id);
    }

    this.charleston = new CharlestonSession(dealt);
    this.players = [0, 1, 2, 3].map((seat) => ({
      seat,
      rack: dealt[seat]!,
      exposures: [],
      discards: [],
      score: 0,
      wonInPractice: false,
    }));
  }

  get wallRemaining(): number {
    return Math.max(0, this.wall.length - this.wallPtr);
  }

  /** Sync racks from a completed Charleston session and enter active play. */
  finishCharleston(): void {
    if (this.phase !== "charleston" || this.charleston.phase !== "complete") {
      throw new Error(`Charleston is still in phase ${this.charleston.phase}`);
    }
    for (let seat = 0; seat < 4; seat++) {
      this.players[seat]!.rack = [...this.charleston.hands[seat]!];
    }
    this.phase = "playing";
    this.currentTurn = this.dealer;
  }

  /** Skip Charleston (useful for testing or quick practice hands). */
  skipCharleston(): void {
    if (this.phase !== "charleston") throw new Error("Charleston has already ended");
    this.phase = "playing";
    this.currentTurn = this.dealer;
  }

  draw(seat: number): AmericanTile | null {
    if (this.phase !== "playing" || this.turnStage !== "draw" || seat !== this.currentTurn) {
      throw new Error(`Seat ${seat} cannot draw right now`);
    }
    if (this.wallPtr >= this.wall.length) {
      this.phase = "finished";
      return null;
    }
    const tile = this.wall[this.wallPtr++]!;
    this.players[seat]!.rack.push(tile);
    this.turnStage = "discard";
    return tile;
  }

  /** List all legal on-turn Joker swaps available to `seat`. */
  legalJokerSwaps(seat: number): JokerSwapOption[] {
    if (this.phase !== "playing" || this.turnStage !== "discard" || seat !== this.currentTurn) return [];
    const rack = this.players[seat]!.rack;
    const options: JokerSwapOption[] = [];
    for (const target of this.players) {
      target.exposures.forEach((exp, exposureIndex) => {
        if (exp.tiles.length < 3) return;
        const hasJoker = exp.tiles.some(isAmericanJoker);
        if (!hasJoker) return;
        const natural = rack.find((t) => t.type === exp.tileType);
        if (natural) {
          options.push({
            targetSeat: target.seat,
            exposureIndex,
            naturalTileId: natural.id,
            tileType: exp.tileType,
          });
        }
      });
    }
    return options;
  }

  /**
   * Perform an on-turn Joker swap: place a matching natural tile from `seat`'s
   * rack into an exposed meld containing a Joker and take the Joker into `seat`'s rack.
   */
  swapJoker(seat: number, targetSeat: number, exposureIndex: number): AmericanTile {
    if (this.phase !== "playing" || this.turnStage !== "discard" || seat !== this.currentTurn) {
      throw new Error(`Seat ${seat} cannot swap a Joker out of turn`);
    }
    const actor = this.players[seat]!;
    const target = this.players[targetSeat];
    const exp = target?.exposures[exposureIndex];
    if (!exp || exp.tiles.length < 3) {
      throw new Error("Invalid target exposure for Joker swap");
    }
    const jokerIdx = exp.tiles.findIndex(isAmericanJoker);
    if (jokerIdx < 0) {
      throw new Error("Target exposure contains no Joker");
    }
    const naturalIdx = actor.rack.findIndex((t) => t.type === exp.tileType);
    if (naturalIdx < 0) {
      throw new Error(`Seat ${seat} does not hold a matching natural tile for swap`);
    }
    const natural = actor.rack.splice(naturalIdx, 1)[0]!;
    const nextTiles = [...exp.tiles];
    const takenJoker = nextTiles.splice(jokerIdx, 1, natural)[0]!;
    target.exposures[exposureIndex] = { tileType: exp.tileType, tiles: nextTiles };
    actor.rack.push(takenJoker);
    return takenJoker;
  }

  private proposedExposure(
    seat: number,
    fromRackIds: readonly number[],
  ): AmericanExposure {
    if (this.phase !== "playing" || this.turnStage !== "claims" || !this.lastDiscard) {
      throw new Error("No discard available to claim");
    }
    if (seat === this.lastDiscard.seat) {
      throw new Error("Cannot claim own discard");
    }
    const discard = this.lastDiscard.tile;
    if (isAmericanJoker(discard)) {
      throw new Error("Jokers cannot be claimed from discards");
    }
    const actor = this.players[seat]!;
    const ids = new Set(fromRackIds);
    if (ids.size !== fromRackIds.length || fromRackIds.length < 2 || fromRackIds.length > 5) {
      throw new Error("Exposure claim must use two to five distinct rack tiles");
    }
    const taken: AmericanTile[] = [];
    for (const id of fromRackIds) {
      const tile = actor.rack.find((t) => t.id === id);
      if (!tile) throw new Error(`Claim tile ${id} not in rack`);
      if (!isAmericanJoker(tile) && tile.type !== discard.type) {
        throw new Error("Exposure tiles must match claimed tile type or be Jokers");
      }
      taken.push(tile);
    }
    const exposure = { tileType: discard.type, tiles: [discard, ...taken] };
    if (analyzeOpponentExposures([...actor.exposures, exposure], this.compiled, 1).length === 0) {
      throw new Error("Exposure does not match an open card line");
    }
    return exposure;
  }

  legalExposureClaims(seat: number): readonly (readonly number[])[] {
    const discard = this.lastDiscard;
    const actor = this.players[seat];
    if (this.phase !== "playing" || this.turnStage !== "claims" || !discard
        || discard.seat === seat || isAmericanJoker(discard.tile) || !actor) return [];
    const naturals = actor.rack.filter((t) => t.type === discard.tile.type);
    const jokers = actor.rack.filter(isAmericanJoker);
    const options: number[][] = [];
    for (let count = 2; count <= 5; count++) {
      for (let natural = Math.min(count, naturals.length); natural >= Math.max(0, count - jokers.length); natural--) {
        const selected = [...naturals.slice(0, natural), ...jokers.slice(0, count - natural)].map((t) => t.id);
        const tiles = [discard.tile, ...actor.rack.filter((t) => selected.includes(t.id))];
        if (analyzeOpponentExposures([...actor.exposures, { tileType: discard.tile.type, tiles }], this.compiled, 1).length) {
          options.push(selected);
        }
      }
    }
    return options;
  }

  claimExposure(seat: number, fromRackIds: readonly number[]): AmericanExposure {
    const exposure = this.proposedExposure(seat, fromRackIds);
    const actor = this.players[seat]!;
    const used = new Set(fromRackIds);
    actor.rack = actor.rack.filter((tile) => !used.has(tile.id));
    actor.exposures.push(exposure);
    this.consumeDiscard();
    this.currentTurn = seat;
    this.turnStage = "discard";
    return exposure;
  }

  private consumeDiscard(): void {
    const discard = this.lastDiscard!;
    this.players[discard.seat]!.discards.pop();
    this.lastDiscard = null;
  }

  /** Resolve one discard window. Mahjong takes priority over all exposures. */
  resolveClaims(claims: readonly AmericanClaim[]): AmericanWinResult | AmericanExposure | null {
    if (this.phase !== "playing" || this.turnStage !== "claims" || !this.lastDiscard)
      throw new Error("No open discard claim window");
    const from = this.lastDiscard.seat;
    for (const claim of claims) {
      if (claim.type === "exposure") this.proposedExposure(claim.seat, claim.tileIds);
      else if (!this.winningHandsFor(claim.seat, true).length) throw new Error("Invalid Mahjong claim");
    }
    const selected = [...claims].sort((a, b) => {
      const priority = Number(b.type === "mahjong") - Number(a.type === "mahjong");
      return priority || (a.seat - from + 4) % 4 - (b.seat - from + 4) % 4;
    })[0];
    if (!selected) {
      this.lastDiscard = null;
      this.turnStage = "draw";
      return null;
    }
    return selected.type === "exposure"
      ? this.claimExposure(selected.seat, selected.tileIds)
      : this.declareMahjong(selected.seat, { fromDiscard: true, ...(selected.isBot ? { isBot: true } : {}) });
  }

  discard(seat: number, tileId: number): AmericanTile {
    if (this.phase !== "playing" || this.turnStage !== "discard" || seat !== this.currentTurn) {
      throw new Error(`Seat ${seat} cannot discard out of turn`);
    }
    const actor = this.players[seat]!;
    const idx = actor.rack.findIndex((t) => t.id === tileId);
    if (idx < 0) throw new Error(`Discard tile ${tileId} not in rack`);
    const tile = actor.rack.splice(idx, 1)[0]!;
    actor.discards.push(tile);
    this.lastDiscard = { seat, tile };
    this.currentTurn = (seat + 1) % 4;
    this.turnStage = "claims";
    return tile;
  }

  /** Check whether `seat` can declare Mahjong now (self-draw or on last discard). */
  winningHandsFor(seat: number, includeLastDiscard = false): HandSuggestion[] {
    const p = this.players[seat];
    if (this.phase !== "playing" || !p || p.wonInPractice) return [];
    let rack = p.rack;
    if (includeLastDiscard) {
      if (this.turnStage !== "claims" || !this.lastDiscard || this.lastDiscard.seat === seat
          || isAmericanJoker(this.lastDiscard.tile)) return [];
      rack = [...rack, this.lastDiscard.tile];
    } else if (this.turnStage !== "discard" || seat !== this.currentTurn) {
      return [];
    }
    return rankSuggestedHands(rack, p.exposures, this.compiled, 5).filter((s) => s.isWin);
  }

  /** Declare Mahjong for `seat`. In practice mode, a bot win can allow play to continue. */
  declareMahjong(
    seat: number,
    options: { readonly isBot?: boolean; readonly fromDiscard?: boolean } = {},
  ): AmericanWinResult {
    const fromDiscard = options.fromDiscard === true;
    const wins = this.winningHandsFor(seat, fromDiscard);
    if (wins.length === 0) {
      throw new Error(`Seat ${seat} does not have a valid Mahjong hand`);
    }
    const best = wins[0]!;
    const p = this.players[seat]!;
    const allTiles = [
      ...p.rack,
      ...(fromDiscard && this.lastDiscard ? [this.lastDiscard.tile] : []),
      ...p.exposures.flatMap((e) => e.tiles),
    ];
    const hasJoker = allTiles.some((t) => t.type === AMERICAN_JOKER_TYPE);
    const jokerless = !hasJoker && best.hand.section !== "singles-and-pairs";
    const unitValue = best.hand.value * (jokerless ? 2 : 1);
    const selfDraw = !fromDiscard;
    const fromSeat = fromDiscard ? (this.lastDiscard?.seat ?? null) : null;

    const payments = [0, 1, 2, 3]
      .filter((s) => s !== seat)
      .map((s) => ({
        seat: s,
        amount: selfDraw ? unitValue * 2 : s === fromSeat ? unitValue * 2 : unitValue,
      }));

    for (const pay of payments) {
      this.players[pay.seat]!.score -= pay.amount;
      this.players[seat]!.score += pay.amount;
    }

    const result: AmericanWinResult = {
      winner: seat,
      hand: best.hand,
      selfDraw,
      fromSeat,
      jokerless,
      baseValue: best.hand.value,
      payments,
    };
    this.wins.push(result);

    if (options.isBot && this.continueAfterBotWin) {
      p.wonInPractice = true;
      if (fromDiscard) {
        this.lastDiscard = null;
        this.turnStage = "draw";
      }
    } else {
      this.phase = "finished";
    }
    return result;
  }

  /** Real-time suggested hands helper for a player's current rack. */
  suggestHands(seat: number, limit = 6): HandSuggestion[] {
    const p = this.players[seat]!;
    const rack = this.phase === "charleston" ? this.charleston.hands[seat]! : p.rack;
    return rankSuggestedHands(rack, p.exposures, this.compiled, limit);
  }

  /** Host-toggleable opponent-exposure analysis helper. */
  inspectOpponentExposures(targetSeat: number, limit = 8): readonly AmericanCardHand[] {
    if (!this.allowExposureAnalysis) return [];
    return analyzeOpponentExposures(this.players[targetSeat]!.exposures, this.compiled, limit);
  }
}
