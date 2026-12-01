import { createRng } from "../rng.js";
import { AMERICAN_JOKER, AMERICAN_TILES, compatibleAmericanExposures, matchAmericanHand, type AmericanExposure } from "./match.js";
import { scoreAmericanWin } from "./scoring.js";

export type AmericanDirection = "right" | "across" | "left";
type Four<T> = [T, T, T, T];

export type AmericanAction =
  | { readonly type: "pass-tiles" | "courtesy"; readonly tiles: readonly number[] }
  | { readonly type: "second-charleston"; readonly proceed: boolean }
  | { readonly type: "discard"; readonly tile: number }
  | { readonly type: "claim"; readonly tiles: readonly number[] }
  | { readonly type: "exchange"; readonly natural: number; readonly owner: number; readonly group: number; readonly joker: number }
  | { readonly type: "mahjong"; readonly hand: string }
  | { readonly type: "skip" | "next-hand" | "end-session" };

export type AmericanPhase =
  | { readonly kind: "pass"; readonly index: number; readonly direction: AmericanDirection; readonly blind: boolean }
  | { readonly kind: "vote" | "courtesy" | "turn" | "claim" | "hand-end" | "finished" };

export interface AmericanHandResult {
  readonly number: number;
  readonly dealer: number;
  readonly win: null | {
    readonly winner: number;
    readonly discarder: number | null;
    readonly hand: string;
    readonly tiles: readonly number[];
    readonly exposures: readonly AmericanExposure[];
    readonly jokerless: boolean;
    readonly score: ReturnType<typeof scoreAmericanWin>;
  };
  readonly totals: readonly number[];
}

interface Player {
  rack: number[];
  exposures: AmericanExposure[];
  dead: boolean;
}

interface Discard {
  readonly seat: number;
  readonly tile: number;
}

export interface AmericanView {
  readonly phase: AmericanPhase;
  readonly actor: number;
  readonly hand: number;
  readonly dealer: number;
  readonly wall: number;
  readonly rack: readonly number[];
  readonly players: readonly { readonly count: number; readonly exposures: readonly AmericanExposure[]; readonly dead: boolean; readonly points: number }[];
  readonly discards: readonly Discard[];
  readonly liveDiscard: Discard | null;
  readonly results: readonly AmericanHandResult[];
  readonly actions: readonly AmericanAction[];
}

const PASSES = ["right", "across", "left", "left", "across", "right"] as const;
const SHIFT = { right: 1, across: 2, left: 3 } as const;
const seats = [0, 1, 2, 3] as const;
const four = <T>(make: (seat: number) => T): Four<T> => [make(0), make(1), make(2), make(3)];
const face = (id: number) => AMERICAN_TILES[id]?.type;
const nextSeat = (seat: number, step = 1) => (seat + step) % 4;

function selections(items: readonly number[], count: number): number[][] {
  if (count === 0) return [[]];
  return items.flatMap((id, index) => selections(items.slice(index + 1), count - 1).map(rest => [id, ...rest]));
}

function passPhase(index: number): AmericanPhase {
  return { kind: "pass", index, direction: PASSES[index]!, blind: index === 2 || index === 5 };
}

/** Forward empty slots around the table until they reach a committed tile.
 * A slot with four blind passes exchanges nothing. No incoming tile is read
 * or exposed during selection, and each physical tile moves at most once. */
export function routeAmericanPass(packets: readonly (readonly number[])[], direction: AmericanDirection): number[][] {
  const shift = SHIFT[direction];
  return seats.map(receiver => {
    const received: number[] = [];
    for (let slot = 0; slot < packets[receiver]!.length; slot++) {
      for (let hops = 1; hops <= 4; hops++) {
        const sender = nextSeat(receiver, (4 - shift) * hops);
        const tile = packets[sender]![slot];
        if (tile === undefined) continue;
        received.push(tile);
        break;
      }
    }
    return received;
  });
}

export class AmericanGame {
  private players = four<Player>(() => ({ rack: [], exposures: [], dead: false }));
  private wall: number[] = [];
  private discards: Discard[] = [];
  private liveDiscard: Discard | null = null;
  private responses = new Map<number, AmericanAction>();
  private points = four(() => 0);
  private results: AmericanHandResult[] = [];
  private hand = 0;
  private dealer = 0;
  private actor = 0;
  private phase: AmericanPhase = passPhase(0);

  constructor(readonly seed: string, readonly humanSeat = 0) {
    if (!Number.isInteger(humanSeat) || humanSeat < 0 || humanSeat > 3) throw new Error("Invalid American seat");
    this.dealer = createRng(seed).nextInt(4);
    this.deal();
  }

  view(): AmericanView {
    const actions = this.legalActions();
    return {
      phase: this.phase, actor: this.actor, hand: this.hand + 1, dealer: this.dealer, wall: this.wall.length,
      rack: [...this.players[this.actor]!.rack],
      players: this.players.map((player, seat) => ({
        count: player.rack.length, exposures: [...player.exposures], dead: player.dead, points: this.points[seat]!,
      })),
      discards: [...this.discards], liveDiscard: this.liveDiscard, results: [...this.results], actions,
    };
  }

  private deal(): void {
    this.players = four(() => ({ rack: [], exposures: [], dead: false }));
    this.wall = createRng(`${this.seed}:american:${this.hand}`).shuffle(AMERICAN_TILES.map(tile => tile.id));
    for (let round = 0; round < 13; round++) {
      for (const seat of seats) this.players[nextSeat(this.dealer, seat)]!.rack.push(this.wall.pop()!);
    }
    this.players[this.dealer]!.rack.push(this.wall.pop()!);
    this.discards = [];
    this.liveDiscard = null;
    this.startSimultaneous(passPhase(0));
  }

  private startSimultaneous(phase: AmericanPhase): void {
    this.phase = phase;
    this.actor = 0;
    this.responses.clear();
  }

  private legalActions(): AmericanAction[] {
    const { rack, exposures } = this.players[this.actor]!;
    switch (this.phase.kind) {
      case "pass": case "courtesy": case "finished": return [];
      case "vote": return [{ type: "second-charleston", proceed: false }, { type: "second-charleston", proceed: true }];
      case "hand-end": return [{ type: "next-hand" }, { type: "end-session" }];
      case "turn": {
        const wins: AmericanAction[] = matchAmericanHand(rack, exposures).map(hand => ({ type: "mahjong", hand: hand.id }));
        const exchanges: AmericanAction[] = [];
        for (const [owner, player] of this.players.entries()) {
          if (player.dead) continue;
          player.exposures.forEach((exposure, group) => {
            const matches = rack.filter(id => face(id) === exposure.face);
            for (const joker of exposure.tiles.filter(id => face(id) === AMERICAN_JOKER)) {
              for (const natural of matches) exchanges.push({ type: "exchange", natural, owner, group, joker });
            }
          });
        }
        return [...wins, ...exchanges, ...rack.map(tile => ({ type: "discard" as const, tile }))];
      }
      case "claim": {
        const tile = this.liveDiscard!.tile;
        const type = face(tile)!;
        const matchable = rack.filter(id => face(id) === type || face(id) === AMERICAN_JOKER);
        const wins: AmericanAction[] = matchAmericanHand([...rack, tile], exposures).map(hand => ({ type: "mahjong", hand: hand.id }));
        const groups = [2, 3, 4].flatMap(count => selections(matchable, count));
        return [
          ...wins, ...groups.map(tiles => ({ type: "claim" as const, tiles: [...tiles].sort((a, b) => a - b) })),
          { type: "skip" },
        ];
      }
    }
  }

  act(input: AmericanAction): void {
    const action = normalizeAmericanAction(input);
    if (this.phase.kind === "pass" || this.phase.kind === "courtesy") {
      const rack = this.players[this.actor]!.rack;
      const courtesy = this.phase.kind === "courtesy";
      const min = this.phase.kind === "pass" && !this.phase.blind ? 3 : 0;
      if (action.type !== (courtesy ? "courtesy" : "pass-tiles") ||
          action.tiles.length < min || action.tiles.length > 3 ||
          action.tiles.some(id => !rack.includes(id) || face(id) === AMERICAN_JOKER)) {
        throw new Error("Illegal Charleston selection");
      }
      this.applySimultaneous(action);
      return;
    }
    const key = JSON.stringify(action);
    if (!this.legalActions().some(option => JSON.stringify(option) === key)) throw new Error("Illegal American action");
    switch (this.phase.kind) {
      case "vote": this.applySimultaneous(action); break;
      case "turn": this.applyTurn(action); break;
      case "claim": this.applyClaim(action); break;
      case "hand-end":
        if (action.type === "end-session") this.phase = { kind: "finished" };
        else {
          this.hand++;
          this.dealer = nextSeat(this.dealer);
          this.deal();
        }
        break;
    }
  }

  private applySimultaneous(action: AmericanAction): void {
    this.responses.set(this.actor, action);
    if (this.actor < 3) { this.actor++; return; }
    if (this.phase.kind === "vote") {
      const proceed = [...this.responses.values()].every(value => value.type === "second-charleston" && value.proceed);
      this.startSimultaneous(proceed ? passPhase(3) : { kind: "courtesy" });
      return;
    }
    const packets = seats.map(seat => {
      const value = this.responses.get(seat)!;
      if (value.type !== "pass-tiles" && value.type !== "courtesy") throw new Error("Invalid pass");
      return [...value.tiles];
    });
    if (this.phase.kind === "courtesy") {
      for (const seat of [0, 1]) {
        const count = Math.min(packets[seat]!.length, packets[seat + 2]!.length);
        packets[seat]!.length = count;
        packets[seat + 2]!.length = count;
      }
      this.movePackets(packets, routeAmericanPass(packets, "across"));
      this.responses.clear();
      this.actor = this.dealer;
      this.phase = { kind: "turn" };
      return;
    }
    if (this.phase.kind !== "pass") throw new Error("Invalid pass phase");
    const { index, direction } = this.phase;
    this.movePackets(packets, routeAmericanPass(packets, direction));
    this.startSimultaneous(index === 2 ? { kind: "vote" } : index === 5 ? { kind: "courtesy" } : passPhase(index + 1));
  }

  private movePackets(sent: readonly (readonly number[])[], received: readonly (readonly number[])[]): void {
    for (const seat of seats) {
      const player = this.players[seat]!;
      player.rack = player.rack.filter(tile => !sent[seat]!.includes(tile)).concat(received[seat]!);
    }
  }

  private applyTurn(action: AmericanAction): void {
    const player = this.players[this.actor]!;
    if (action.type === "mahjong") {
      this.win(action.hand, null);
    } else if (action.type === "exchange") {
      const owner = this.players[action.owner]!;
      const group = owner.exposures[action.group]!;
      owner.exposures[action.group] = {
        face: group.face, tiles: group.tiles.map(tile => tile === action.joker ? action.natural : tile),
      };
      player.rack = player.rack.map(tile => tile === action.natural ? action.joker : tile);
    } else if (action.type === "discard") {
      player.rack = player.rack.filter(tile => tile !== action.tile);
      this.liveDiscard = { seat: this.actor, tile: action.tile };
      this.responses.clear();
      this.phase = { kind: "claim" };
      this.advanceClaims(this.actor);
    }
  }

  private advanceClaims(after: number): void {
    const discard = this.liveDiscard!;
    if (face(discard.tile) !== AMERICAN_JOKER) {
      for (let seat = nextSeat(after); seat !== discard.seat; seat = nextSeat(seat)) {
        if (this.players[seat]!.dead) continue;
        this.actor = seat;
        if (this.legalActions().some(action => action.type !== "skip")) return;
      }
    }
    for (const [seat, action] of this.responses) {
      if (action.type === "mahjong") { this.actor = seat; this.win(action.hand, discard); return; }
    }
    for (const [seat, action] of this.responses) {
      if (action.type !== "claim") continue;
      const player = this.players[seat]!;
      player.rack = player.rack.filter(tile => !action.tiles.includes(tile));
      player.exposures.push({ face: face(discard.tile)!, tiles: [discard.tile, ...action.tiles] });
      this.liveDiscard = null;
      if (!compatibleAmericanExposures(player.exposures)) {
        player.dead = true;
        this.drawAfter(seat);
      } else {
        this.actor = seat;
        this.phase = { kind: "turn" };
      }
      return;
    }
    this.discards.push(discard);
    this.liveDiscard = null;
    this.drawAfter(discard.seat);
  }

  private applyClaim(action: AmericanAction): void {
    this.responses.set(this.actor, action);
    this.advanceClaims(this.actor);
  }

  private drawAfter(seat: number): void {
    if (!this.wall.length || this.players.every(player => player.dead)) { this.finishHand(null); return; }
    do { seat = nextSeat(seat); } while (this.players[seat]!.dead);
    this.actor = seat;
    this.players[seat]!.rack.push(this.wall.pop()!);
    this.phase = { kind: "turn" };
  }

  private win(id: string, discard: Discard | null): void {
    const player = this.players[this.actor]!;
    const tiles = discard ? [...player.rack, discard.tile] : [...player.rack];
    const hand = matchAmericanHand(tiles, player.exposures).find(value => value.id === id)!;
    if (discard) player.rack.push(discard.tile);
    const jokerless = [...tiles, ...player.exposures.flatMap(exposure => exposure.tiles)].every(tile => face(tile) !== AMERICAN_JOKER);
    const score = scoreAmericanWin(hand, this.actor, discard?.seat ?? null, jokerless);
    for (const { from, to, amount } of score.payments) {
      this.points[from] = this.points[from]! - amount;
      this.points[to] = this.points[to]! + amount;
    }
    this.finishHand({ winner: this.actor, discarder: discard?.seat ?? null, hand: id, tiles, exposures: [...player.exposures], jokerless, score });
  }

  private finishHand(win: AmericanHandResult["win"]): void {
    this.liveDiscard = null;
    this.results.push({ number: this.hand + 1, dealer: this.dealer, win, totals: [...this.points] });
    this.phase = { kind: "hand-end" };
    this.actor = this.humanSeat;
  }
}

function actionInt(value: unknown, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) throw new Error("Invalid American action field");
  return value;
}

export function normalizeAmericanAction(input: unknown): AmericanAction {
  if (!input || typeof input !== "object" || !("type" in input)) throw new Error("Invalid American action");
  const value = input as Record<string, unknown>;
  switch (value["type"]) {
    case "pass-tiles": case "courtesy": case "claim": {
      const max = value["type"] === "claim" ? 4 : 3;
      if (!Array.isArray(value["tiles"]) || value["tiles"].length > max) throw new Error("Invalid American selection");
      const tiles = Array.from(value["tiles"], tile => actionInt(tile, 151));
      if (new Set(tiles).size !== tiles.length) throw new Error("Repeated American tile");
      return { type: value["type"], tiles: value["type"] === "claim" ? tiles.sort((a, b) => a - b) : tiles };
    }
    case "second-charleston":
      if (typeof value["proceed"] !== "boolean") throw new Error("Invalid Charleston vote");
      return { type: "second-charleston", proceed: value["proceed"] };
    case "discard": return { type: "discard", tile: actionInt(value["tile"], 151) };
    case "exchange":
      return { type: "exchange", natural: actionInt(value["natural"], 151), owner: actionInt(value["owner"], 3),
        group: actionInt(value["group"], 3), joker: actionInt(value["joker"], 151) };
    case "mahjong":
      if (typeof value["hand"] !== "string" || !/^[A-Z]{2}-[1-9]$/.test(value["hand"])) throw new Error("Invalid American hand ID");
      return { type: "mahjong", hand: value["hand"] };
    case "skip": case "next-hand": case "end-session": return { type: value["type"] };
    default: throw new Error("Unknown American action");
  }
}
