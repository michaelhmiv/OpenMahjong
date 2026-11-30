import { AmericanGame, type AmericanGameOptions } from "@openmahjong/engine";

type Charleston = AmericanGame["charleston"];
export type LocalAmericanAction =
  | { type: "tiles"; choices: Parameters<Charleston["submitPass"]>[0] }
  | { type: "vote"; votes: Parameters<Charleston["submitStopVote"]>[0] }
  | { type: "courtesy"; offers: Parameters<Charleston["submitCourtesyPass"]>[0] }
  | { type: "skip" }
  | { type: "draw"; seat: number }
  | { type: "discard"; seat: number; tile: number }
  | { type: "swap"; seat: number; target: number; exposure: number }
  | { type: "mahjong"; seat: number; isBot: boolean }
  | { type: "claims"; claims: Parameters<AmericanGame["resolveClaims"]>[0] };

export class LocalAmericanRecord {
  readonly game: AmericanGame;
  private readonly actions: LocalAmericanAction[] = [];

  constructor(private readonly options: AmericanGameOptions, private readonly key?: string) {
    this.game = this.restore() ?? new AmericanGame(options);
  }

  private restore(): AmericanGame | null {
    if (!this.key) return null;
    try {
      const raw = localStorage.getItem(this.key);
      if (!raw || raw.length > 100_000) return null;
      const record = JSON.parse(raw) as { version?: number; seed?: string; actions?: LocalAmericanAction[] };
      if (record.version !== 1 || typeof record.seed !== "string" || record.seed.length > 128
          || !Array.isArray(record.actions) || record.actions.length > 600) return null;
      const game = new AmericanGame({ ...this.options, seed: record.seed });
      for (const action of record.actions) this.apply(game, action);
      this.actions.push(...record.actions);
      return game;
    } catch { return null; }
  }

  private apply(game: AmericanGame, action: LocalAmericanAction) {
    switch (action.type) {
      case "tiles": return game.charleston.submitPass(action.choices);
      case "vote": return game.charleston.submitStopVote(action.votes);
      case "courtesy":
        game.charleston.submitCourtesyPass(action.offers);
        return game.finishCharleston();
      case "skip": return game.skipCharleston();
      case "draw": return game.draw(action.seat);
      case "discard": return game.discard(action.seat, action.tile);
      case "swap": return game.swapJoker(action.seat, action.target, action.exposure);
      case "mahjong": return game.declareMahjong(action.seat, { isBot: action.isBot });
      case "claims": return game.resolveClaims(action.claims);
      default: throw new Error("Unknown American replay action");
    }
  }

  act(action: LocalAmericanAction) {
    const result = this.apply(this.game, action);
    this.actions.push(action);
    if (this.key) {
      try {
        localStorage.setItem(this.key, JSON.stringify({ version: 1, seed: this.game.seed, actions: this.actions }));
      } catch { /* A locally mounted hand can still be played without storage. */ }
    }
    return result;
  }
}
