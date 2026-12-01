import {
  AMERICAN_JOKER, AMERICAN_TILES, americanDistance, americanTargets, americanTileCounts,
  compatibleAmericanExposures, PRACTICE_CARD, scoreAmericanWin,
  type AmericanAction, type AmericanView,
} from "@openmahjong/engine";

const face = (tile: number) => AMERICAN_TILES[tile]!.type;

/** Card-aware first solo policy. It can see its own tiles and public exposures. */
export function chooseAmericanAction(view: AmericanView): AmericanAction {
  const { actor, actions, rack, phase, liveDiscard } = view;
  const exposures = view.players[actor]!.exposures;
  const targets = americanTargets(exposures);
  const counts = americanTileCounts(rack);
  const wins = actions.filter(action => action.type === "mahjong");
  if (wins.length) {
    const jokerless = [...rack, ...exposures.flatMap(exposure => exposure.tiles)].every(id => face(id) !== AMERICAN_JOKER);
    const points = (id: string) =>
      scoreAmericanWin(PRACTICE_CARD.hands.find(hand => hand.id === id)!, actor, liveDiscard?.seat ?? null, jokerless).value;
    return wins.reduce((best, candidate) => points(candidate.hand) > points(best.hand) ? candidate : best);
  }
  const evaluate = (patterns = targets) => {
    let fewest = Infinity, choices = 0;
    for (const { needs } of patterns) {
      const distance = americanDistance(counts, needs);
      if (distance < fewest) { fewest = distance; choices = 1; }
      else if (distance === fewest) choices++;
    }
    return fewest * 1000 - choices;
  };
  const worthRemoving = (tile: number) => {
    const type = face(tile);
    counts[type] = counts[type]! - 1;
    const score = evaluate();
    counts[type] = counts[type]! + 1;
    return score;
  };
  const orderedPass = (count: number) => {
    const available = rack.filter(tile => face(tile) !== AMERICAN_JOKER);
    const tiles: number[] = [];
    while (tiles.length < count) {
      const best = available.reduce((a, b) => worthRemoving(b) < worthRemoving(a) ? b : a);
      tiles.push(best);
      available.splice(available.indexOf(best), 1);
      counts[face(best)] = counts[face(best)]! - 1;
    }
    return tiles;
  };
  switch (phase.kind) {
    case "pass": return { type: "pass-tiles", tiles: orderedPass(phase.blind && evaluate() < 2000 ? 1 : 3) };
    case "vote": return { type: "second-charleston", proceed: evaluate() >= 2000 };
    case "courtesy": return { type: "courtesy", tiles: orderedPass(evaluate() < 2000 ? 0 : 2) };
    case "claim": {
      let best: AmericanAction = { type: "skip" };
      let bestDistance = Math.ceil(evaluate() / 1000);
      for (const action of actions) {
        if (action.type !== "claim") continue;
        const proposed = [...exposures, { face: face(liveDiscard!.tile), tiles: [liveDiscard!.tile, ...action.tiles] }];
        if (!compatibleAmericanExposures(proposed)) continue;
        for (const tile of action.tiles) counts[face(tile)] = counts[face(tile)]! - 1;
        const distance = Math.ceil(evaluate(americanTargets(proposed)) / 1000);
        for (const tile of action.tiles) counts[face(tile)] = counts[face(tile)]! + 1;
        if (distance < bestDistance) { best = action; bestDistance = distance; }
      }
      return best;
    }
    case "turn": {
      const exchange = actions.find(action => action.type === "exchange");
      if (exchange) return exchange;
      return actions.filter(action => action.type === "discard")
        .reduce((best, candidate) => worthRemoving(candidate.tile) < worthRemoving(best.tile) ? candidate : best);
    }
    case "hand-end": return { type: "next-hand" };
    case "finished": throw new Error("American match already finished");
  }
}
