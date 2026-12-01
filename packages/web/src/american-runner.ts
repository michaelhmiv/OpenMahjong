import { chooseAmericanAction } from "@openmahjong/ai";
import {
  AMERICAN_RULESET, AmericanGame, PRACTICE_CARD_VERSION, normalizeAmericanAction, restoreAmericanGame,
  validateAmericanReplay, type AmericanAction, type AmericanReplay,
} from "@openmahjong/engine";
import { newGameId } from "./records.js";

export class AmericanRunner {
  private constructor(private readonly game: AmericanGame, private readonly replay: AmericanReplay,
    private readonly decisions: AmericanAction[]) {}

  static start(seed: string, id = newGameId()): AmericanRunner {
    const replay = validateAmericanReplay({
      v: 4, engineVersion: 1, aiVersion: 1, cardVersion: PRACTICE_CARD_VERSION, variant: "american",
      ruleset: { id: AMERICAN_RULESET, version: 1 }, length: "east", seed, id, humanSeat: 0, decisions: [],
    });
    const runner = new AmericanRunner(new AmericanGame(seed), replay, []);
    runner.advance();
    return runner;
  }

  static restore(input: unknown): AmericanRunner {
    const replay = validateAmericanReplay(input);
    const runner = new AmericanRunner(restoreAmericanGame(replay), replay, [...replay.decisions]);
    runner.advance();
    return runner;
  }

  get id(): string { return this.replay.id; }
  get humanSeat(): number { return this.replay.humanSeat; }
  view() { return this.game.view(); }

  act(input: AmericanAction): void {
    const action = normalizeAmericanAction(input);
    this.apply(action);
    this.advance();
  }

  serialize(): AmericanReplay {
    return { ...this.replay, decisions: [...this.decisions] };
  }

  private apply(action: AmericanAction): void {
    this.game.act(action);
    this.decisions.push(action);
  }

  private advance(): void {
    for (let view = this.game.view(); view.actor !== this.humanSeat && view.phase.kind !== "finished"; view = this.game.view()) {
      this.apply(chooseAmericanAction(view));
    }
  }
}
