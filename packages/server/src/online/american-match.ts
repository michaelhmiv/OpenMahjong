import { randomUUID } from "node:crypto";
import { createAmericanAiPolicy, type AmericanPlayerView } from "@openmahjong/ai";
import {
  AmericanGame,
  OPEN_PRACTICE_CARD,
  OPEN_PRACTICE_CARD_VERSION,
  isAmericanJoker,
  type AmericanClaim,
  type CharlestonPassSubmission,
} from "@openmahjong/engine";

type Decision =
  | { type: "tiles"; ids: number[]; blind: number }
  | { type: "vote"; proceed: boolean }
  | { type: "discard"; id: number }
  | { type: "swap"; target: number; exposure: number }
  | { type: "mahjong" }
  | { type: "claim"; ids: number[] }
  | { type: "pass" };

export type AmericanJournal = {
  version: 1;
  cardVersion: typeof OPEN_PRACTICE_CARD_VERSION;
  seed: string;
  steps: Record<number, Decision>[];
  pending: Record<number, Decision>;
  deadline: number | null;
};

export function newAmericanJournal(): AmericanJournal {
  return { version: 1, cardVersion: OPEN_PRACTICE_CARD_VERSION, seed: randomUUID(), steps: [], pending: {}, deadline: null };
}

const SEATS = [0, 1, 2, 3] as const;

export class AmericanOnlineMatch {
  readonly game: AmericanGame;
  private readonly bot = createAmericanAiPolicy();

  constructor(readonly journal: AmericanJournal) {
    if (journal.version !== 1 || journal.cardVersion !== OPEN_PRACTICE_CARD_VERSION) {
      throw new Error("Unsupported American match version");
    }
    this.game = new AmericanGame({ seed: journal.seed, card: OPEN_PRACTICE_CARD });
    for (const decisions of journal.steps) this.apply(decisions);
  }

  private apply(decisions: Record<number, Decision>): void {
    const game = this.game;
    if (game.phase === "charleston") {
      const first = decisions[0]!;
      if (first.type === "vote") {
        game.charleston.submitStopVote(SEATS.map((seat) => (decisions[seat] as typeof first).proceed) as [boolean, boolean, boolean, boolean]);
      } else {
        const pass = (seat: number) => decisions[seat] as Extract<Decision, { type: "tiles" }>;
        const passes = [pass(0), pass(1), pass(2), pass(3)] as const;
        if (game.charleston.phase === "courtesy-pass") {
          game.charleston.submitCourtesyPass(passes.map((pass) => pass.ids) as [number[], number[], number[], number[]]);
          game.finishCharleston();
        } else {
          const choice = ({ ids, blind }: typeof passes[number]): CharlestonPassSubmission => ({ tileIds: ids, blindCount: blind });
          game.charleston.submitPass([choice(passes[0]), choice(passes[1]), choice(passes[2]), choice(passes[3])]);
        }
      }
    } else if (game.turnStage === "claims") {
      const claims: AmericanClaim[] = [];
      for (const seat of SEATS) {
        const decision = decisions[seat];
        if (decision?.type === "mahjong") claims.push({ seat, type: "mahjong" });
        if (decision?.type === "claim") claims.push({ seat, type: "exposure", tileIds: decision.ids });
      }
      game.resolveClaims(claims);
    } else {
      const seat = game.currentTurn;
      const decision = decisions[seat]!;
      if (decision.type === "discard") game.discard(seat, decision.id);
      else if (decision.type === "swap") game.swapJoker(seat, decision.target, decision.exposure);
      else if (decision.type === "mahjong") game.declareMahjong(seat);
    }
    if (game.phase === "playing" && game.turnStage === "draw") game.draw(game.currentTurn);
  }

  private required(): readonly number[] {
    const game = this.game;
    if (game.phase === "finished") return [];
    if (game.phase === "charleston") return SEATS;
    if (game.turnStage !== "claims") return [game.currentTurn];
    return SEATS.filter((seat) => game.winningHandsFor(seat, true).length || game.legalExposureClaims(seat).length);
  }

  accept(seat: number, input: unknown): boolean {
    if (!this.required().includes(seat) || this.journal.pending[seat]
        || !input || typeof input !== "object" || Array.isArray(input)) return false;
    const raw = input as Record<string, unknown>;
    const game = this.game;
    const ids = (limit: number): number[] | null =>
      Array.isArray(raw.ids) && raw.ids.length <= limit && raw.ids.every((id) => Number.isInteger(id) && id >= 0 && id < 152)
        && new Set(raw.ids).size === raw.ids.length ? [...raw.ids] : null;
    let choice: Decision | undefined;
    if (game.phase === "charleston") {
      const phase = game.charleston.phase;
      if (phase === "stop-vote") {
        if (raw.type === "vote" && typeof raw.proceed === "boolean") choice = { type: "vote", proceed: raw.proceed };
      } else if (raw.type === "tiles") {
        const selected = ids(3);
        const blind = Number(raw.blind ?? 0);
        const validBlind = Number.isInteger(blind) && blind >= 0 && blind <= 3
          && (!blind || phase === "first-left" || phase === "second-right");
        if (selected && validBlind && (phase === "courtesy-pass" || selected.length + blind === 3)
            && selected.every((id) => game.charleston.hands[seat]!.some((tile) => tile.id === id && !isAmericanJoker(tile)))) {
          const otherPasses = Object.values(this.journal.pending);
          if (blind !== 3 || otherPasses.length < 3 || otherPasses.some((pass) => pass.type === "tiles" && pass.blind !== 3)) {
            choice = { type: "tiles", ids: selected, blind };
          }
        }
      }
    } else if (game.turnStage === "claims") {
      const selected = ids(5);
      if (raw.type === "pass") choice = { type: "pass" };
      else if (raw.type === "mahjong" && game.winningHandsFor(seat, true).length) choice = { type: "mahjong" };
      else if (raw.type === "claim" && selected && game.legalExposureClaims(seat).some(
        (legal) => legal.length === selected.length && selected.every((id) => legal.includes(id)),
      )) choice = { type: "claim", ids: selected };
    } else if (raw.type === "mahjong" && game.winningHandsFor(seat).length) choice = { type: "mahjong" };
    else if (raw.type === "discard" && game.players[seat]!.rack.some((tile) => tile.id === raw.id)) {
      choice = { type: "discard", id: Number(raw.id) };
    } else if (raw.type === "swap" && game.legalJokerSwaps(seat).some(
      (swap) => swap.targetSeat === raw.target && swap.exposureIndex === raw.exposure,
    )) choice = { type: "swap", target: Number(raw.target), exposure: Number(raw.exposure) };

    if (!choice) return false;
    this.journal.pending[seat] = choice;
    return true;
  }

  private botView(seat: number): AmericanPlayerView {
    const game = this.game;
    return {
      seat,
      rack: game.phase === "charleston" ? game.charleston.hands[seat]! : game.players[seat]!.rack,
      exposures: game.players[seat]!.exposures,
      players: game.players.map((p) => ({
        seat: p.seat, exposures: p.exposures, discards: p.discards,
        rackCount: game.phase === "charleston" ? game.charleston.hands[p.seat]!.length : p.rack.length,
      })),
      wallRemaining: game.wallRemaining,
      compiledCard: game.compiled,
      legalJokerSwaps: game.legalJokerSwaps(seat),
    };
  }

  private automatic(seat: number): Decision {
    const game = this.game;
    const view = this.botView(seat);
    if (game.phase === "charleston") {
      if (game.charleston.phase === "stop-vote") return { type: "vote", proceed: !this.bot.shouldStopSecondCharleston(view) };
      const count = game.charleston.phase === "courtesy-pass" ? this.bot.chooseCourtesyPassCount(view) : 3;
      return { type: "tiles", ids: [...this.bot.chooseCharlestonPass(view, count, false).tileIds], blind: 0 };
    }
    if (game.turnStage === "claims") {
      const discard = game.lastDiscard!;
      const action = this.bot.chooseClaimAction(view, discard.tile, discard.seat);
      if (action.type === "mahjong" && game.winningHandsFor(seat, true).length) return { type: "mahjong" };
      if (action.type === "claim" && game.legalExposureClaims(seat).some(
        (ids) => ids.length === action.tileIds.length && ids.every((id) => action.tileIds.includes(id)),
      )) return { type: "claim", ids: [...action.tileIds] };
      return { type: "pass" };
    }
    const decision = this.bot.chooseTurnAction(view);
    if (decision.type === "mahjong") return { type: "mahjong" };
    if (decision.type === "joker-swap") return { type: "swap", target: decision.swap.targetSeat, exposure: decision.swap.exposureIndex };
    return { type: "discard", id: decision.tileId };
  }

  advance(bots: ReadonlySet<number>, now: number, turnMs: number | null): void {
    const j = this.journal;
    while (this.game.phase !== "finished") {
      const required = this.required();
      if (j.deadline === null && turnMs !== null) {
        const duration = this.game.phase === "charleston" ? 45000 : this.game.turnStage === "claims" ? 5000 : turnMs;
        j.deadline = now + duration;
      }
      const expired = j.deadline !== null && j.deadline <= now;
      for (const seat of required) {
        if (!j.pending[seat] && (bots.has(seat) || expired)) {
          j.pending[seat] = expired && this.game.turnStage === "claims" && this.game.phase === "playing"
            ? { type: "pass" } : this.automatic(seat);
        }
      }
      if (required.some((seat) => !j.pending[seat])) return;
      this.apply(j.pending);
      j.steps.push(j.pending);
      j.pending = {};
      j.deadline = null;
    }
  }

  view(seat: number, controlling: boolean) {
    const { compiledCard: _privateCard, ...view } = this.botView(seat);
    const game = this.game;
    const canAct = controlling && this.required().includes(seat) && !this.journal.pending[seat];
    return {
      ...view,
      phase: game.phase,
      charleston: game.charleston.phase,
      turnStage: game.turnStage,
      turn: game.currentTurn,
      lastDiscard: game.lastDiscard,
      revision: this.journal.steps.length,
      deadline: this.journal.deadline,
      canAct,
      canWin: canAct && game.winningHandsFor(seat, game.turnStage === "claims").length > 0,
      claims: canAct ? game.legalExposureClaims(seat) : [],
      wins: game.wins,
    };
  }
}
