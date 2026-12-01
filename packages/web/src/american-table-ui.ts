import {
  AMERICAN_FLOWER, AMERICAN_JOKER, AMERICAN_MATCH_HANDS, AMERICAN_TILES, PRACTICE_CARD,
  americanStandings, compatibleAmericanExposures,
  type AmericanAction, type AmericanHandResult, type AmericanView, type Tile,
} from "@openmahjong/engine";
import { getCurrentLocale, tx } from "./i18n/index.js";
import { handNotationSpans } from "./education/american-card.js";
import type { AmericanRunner } from "./american-runner.js";

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}

function button(text: string, action: () => void, cls = "pillbtn"): HTMLButtonElement {
  const el = node("button", cls, text);
  el.type = "button";
  el.addEventListener("click", action);
  return el;
}

export function americanSeatName(seat: number, human: number): string {
  return seat === human ? tx("ui.app.you-3", "You") : tx("american.cpu", "CPU {0}", (seat - human + 4) % 4);
}

function tileName(tile: Tile): string {
  if (tile.type < 27) {
    const suits = [tx("american.craks", "Craks"), tx("american.dots", "Dots"), tx("american.bams", "Bams")];
    return tx("american.number-tile", "{0} of {1}", (tile.type % 9) + 1, suits[Math.floor(tile.type / 9)]);
  }
  return [
    tx("american.east-wind", "East wind"), tx("american.south-wind", "South wind"),
    tx("american.west-wind", "West wind"), tx("american.north-wind", "North wind"),
    tx("american.white-dragon", "White dragon"), tx("american.green-dragon", "Green dragon"),
    tx("american.red-dragon", "Red dragon"), tx("american.flower", "Flower"), tx("american.joker", "Joker"),
  ][tile.type - 27]!;
}

export type AmericanTileRenderer = (tile: Tile) => HTMLElement;

function face(id: number, renderTile: AmericanTileRenderer): HTMLElement {
  const tile = AMERICAN_TILES[id]!;
  const wrapper = node("span", "american-face");
  const drawing = tile.type === AMERICAN_JOKER
    ? node("span", "american-joker", "J")
    : renderTile(tile.type === AMERICAN_FLOWER ? { ...tile, type: 34 + tile.id - 136 } : tile);
  drawing.setAttribute("aria-hidden", "true");
  wrapper.setAttribute("role", "img");
  wrapper.setAttribute("aria-label", tileName(tile));
  wrapper.append(drawing);
  return wrapper;
}

function cash(points: number): string { return new Intl.NumberFormat(getCurrentLocale()).format(points); }

function americanHandDetails(result: AmericanHandResult, human: number, renderTile: AmericanTileRenderer): HTMLElement {
  const block = node("section", "american-panel american-hand-result");
  const heading = tx("american.hand", "Hand {0} of {1}", result.number, AMERICAN_MATCH_HANDS);
  block.append(node("h3", "", heading));
  if (!result.win) {
    block.append(node("p", "american-dim", tx("american.wall-game", "Wall game. No payments.")));
    return block;
  }
  const win = result.win;
  const hand = PRACTICE_CARD.hands.find(line => line.id === win.hand)!;
  block.append(node("p", "", win.discarder === null
    ? tx("american.won-self-pick", "{0} won by self-pick.", americanSeatName(win.winner, human))
    : tx("american.won-discard", "{0} won on a discard from {1}.", americanSeatName(win.winner, human), americanSeatName(win.discarder, human))));
  const code = node("div", "american-notation");
  code.append(node("span", "", hand.id));
  for (const { text, ink } of handNotationSpans(hand)) code.append(node("span", ink, text));
  block.append(code);
  const tiles = node("div", "american-result-tiles");
  for (const exposure of win.exposures) {
    const group = node("span", "american-exposure");
    group.append(...exposure.tiles.map(id => face(id, renderTile)));
    tiles.append(group);
  }
  tiles.append(...win.tiles.map(id => face(id, renderTile)));
  block.append(tiles);
  block.append(node("p", "american-dim", win.score.base === win.score.value
    ? tx("american.base-value", "Card value {0}", cash(win.score.base))
    : tx("american.jokerless-value", "Card value {0} · Jokerless value {1}", cash(win.score.base), cash(win.score.value))));
  const payments = node("dl", "american-payments");
  for (const payer of win.score.payments) {
    payments.append(node("dt", "", americanSeatName(payer.from, human)), node("dd", "", cash(-payer.amount)));
  }
  const gain = win.score.payments.reduce((sum, payer) => sum + payer.amount, 0);
  payments.append(node("dt", "", americanSeatName(win.winner, human)), node("dd", "", new Intl.NumberFormat(getCurrentLocale(), { signDisplay: "always" }).format(gain)));
  block.append(payments);
  return block;
}

function americanMatchDetails(results: readonly AmericanHandResult[], human: number, renderTile: AmericanTileRenderer): HTMLElement {
  const panel = node("div", "american-match-details");
  const last = results.at(-1);
  if (!last) return panel;
  const standings = node("section", "american-panel");
  standings.append(node("h3", "", tx("american.final-standings", "Final standings")));
  const list = node("ol", "american-standings");
  for (const player of americanStandings(last)) {
    const row = node("li");
    row.append(node("span", "american-rank", String(player.rank)), node("span", "", americanSeatName(player.seat, human)), node("strong", "", cash(player.points)));
    list.append(row);
  }
  standings.append(list);
  panel.append(standings, ...results.map(result => americanHandDetails(result, human, renderTile)));
  return panel;
}

function heading(onBack: () => void, onCard?: () => void): HTMLElement {
  const head = node("header", "american-heading");
  head.append(button(tx("american.back", "Back"), onBack, "pillbtn american-back"));
  head.append(node("h2", "", tx("learn.american.section-title", "American")));
  if (onCard) head.append(button(tx("ui.app.practice-card", "Practice Card"), onCard, "pillbtn american-card-link"));
  return head;
}

export function renderAmericanHistory(
  screen: HTMLElement, results: readonly AmericanHandResult[], human: number,
  renderTile: AmericanTileRenderer, onBack: () => void,
): void {
  const page = node("div", "american-page");
  page.append(heading(onBack), americanMatchDetails(results, human, renderTile));
  screen.replaceChildren(page);
}

interface Options {
  runner: AmericanRunner;
  renderTile: AmericanTileRenderer;
  onBack(): void;
  onCard(): void;
  onSave(): void;
  onGames(): void;
}

export function mountAmericanTable(screen: HTMLElement, options: Options): { destroy(): void } {
  const { runner, renderTile, onBack, onCard, onSave, onGames } = options;
  const page = node("div", "american-page");
  let selection: number[] = [];
  let current = runner.view();
  const human = runner.humanSeat;
  let view = node("div", "american-live");
  page.append(heading(onBack, onCard), view);
  screen.replaceChildren(page);

  function commit(action: AmericanAction): void {
    runner.act(action);
    current = runner.view();
    selection = [];
    onSave();
    paint();
    view.querySelector<HTMLElement>("[data-american-phase]")?.focus();
  }

  function phaseHeading(current: AmericanView): string {
    switch (current.phase.kind) {
      case "pass": {
        const second = current.phase.index > 2;
        switch (current.phase.direction) {
          case "right": return second ? tx("american.last-right", "Last Right") : tx("american.first-right", "First Right");
          case "left": return second ? tx("american.second-left", "Second Left") : tx("american.first-left", "First Left");
          case "across": return second ? tx("american.second-across", "Second Across") : tx("american.first-across", "First Across");
        }
        break;
      }
      case "vote": return tx("american.second-charleston", "Second Charleston");
      case "courtesy": return tx("american.courtesy-pass", "Courtesy pass");
      case "turn": return tx("american.your-turn", "Your turn");
      case "claim": return tx("american.claim-window", "Discard available");
      case "hand-end": return tx("american.hand-complete", "Hand complete");
      case "finished": return tx("american.match-complete", "Match complete");
    }
  }

  function playArea(): HTMLDivElement {
    const live = node("div", "american-live");
    const title = node("h3", "american-phase", phaseHeading(current));
    title.dataset["americanPhase"] = current.phase.kind;
    title.tabIndex = -1;
    live.append(title);
    if (current.phase.kind === "finished") {
      live.append(button(tx("ui.app.games", "Games"), onGames), americanMatchDetails(current.results, human, renderTile));
      return live;
    }
    if (current.phase.kind === "hand-end") {
      if (current.players[human]!.dead) live.append(node("p", "american-dim", tx("american.your-hand-dead", "Your hand was declared dead.")));
      live.append(americanHandDetails(current.results.at(-1)!, human, renderTile),
        button(current.results.length === AMERICAN_MATCH_HANDS ? tx("american.match-results", "Match results") : tx("american.next-hand", "Next hand"),
          () => commit({ type: "next-hand" })));
      return live;
    }
    const meta = node("p", "american-meta", tx("american.hand", "Hand {0} of {1}", current.hand, AMERICAN_MATCH_HANDS));
    meta.append(node("span", "", tx("american.wall-count", "Wall {0}", current.wall)));
    live.append(meta, publicTable());
    const rack = node("div", "american-rack");
    const phase = current.phase;
    rack.setAttribute("role", "group");
    rack.setAttribute("aria-label", tx("american.your-rack", "Your rack"));
    const pass = phase.kind === "pass" || phase.kind === "courtesy";
    const allowedTiles = new Set(current.actions.flatMap(action => action.type === "claim" ? action.tiles : []));
    for (const id of [...current.rack].sort((a, b) => a - b)) {
      const drawing = face(id, renderTile);
      const isSelected = selection.includes(id);
      const selectable = pass ? AMERICAN_TILES[id]!.type !== AMERICAN_JOKER : phase.kind === "turn" || (phase.kind === "claim" && allowedTiles.has(id));
      if (!selectable) { rack.append(drawing); continue; }
      const tile = button("", () => {
        if (isSelected) selection = selection.filter(value => value !== id);
        else if (phase.kind === "turn") selection = [id];
        else if (selection.length < (pass ? 3 : 4)) selection = [...selection, id];
        paint();
        view.querySelector<HTMLElement>(`[data-american-tile="${id}"]`)?.focus();
      }, "american-tile-control");
      tile.dataset["americanTile"] = String(id);
      tile.setAttribute("aria-label", tileName(AMERICAN_TILES[id]!));
      tile.setAttribute("aria-pressed", String(isSelected));
      drawing.setAttribute("aria-hidden", "true");
      tile.append(drawing);
      rack.append(tile);
    }
    live.append(rack, controls());
    return live;
  }

  function publicTable(): HTMLElement {
    const box = node("div", "american-public");
    for (const [seat, player] of current.players.entries()) {
      const row = node("section", "american-player");
      const label = americanSeatName(seat, human);
      row.append(node("h4", "", seat === current.dealer ? tx("american.dealer", "{0} · East", label) : label));
      row.append(node("span", "american-score", cash(player.points)));
      if (player.dead) row.append(node("p", "american-dead", tx("american.dead-hand", "Dead hand")));
      if (player.exposures.length) {
        const groups = node("div", "american-exposures");
        for (const exposure of player.exposures) {
          const group = node("span", "american-exposure");
          group.append(...exposure.tiles.map(id => face(id, renderTile)));
          groups.append(group);
        }
        row.append(groups);
      }
      box.append(row);
    }
    if (current.liveDiscard) {
      const discard = node("div", "american-live-discard");
      discard.append(node("p", "", tx("american.latest-discard", "{0} discarded", americanSeatName(current.liveDiscard.seat, human))),
        face(current.liveDiscard.tile, renderTile));
      box.append(discard);
    }
    if (current.discards.length > 0) {
      const old = node("details", "american-discards");
      old.append(node("summary", "", tx("american.discards", "Discards")));
      const discarded = node("div", "american-discard-tiles");
      discarded.append(...current.discards.map(discard => face(discard.tile, renderTile)));
      old.append(discarded);
      box.append(old);
    }
    return box;
  }

  function controls(): HTMLElement {
    const area = node("section", "american-controls");
    const actions = node("div", "american-actions");
    const note = node("p", "american-dim");
    area.append(note, actions);
    const phase = current.phase;
    if (phase.kind === "pass") {
      note.textContent = phase.blind
        ? tx("american.blind-help", "Choose up to 3 tiles. Any remaining tiles are passed blind.")
        : tx("american.pass-help", "Choose 3 tiles to pass. Jokers stay on your rack.");
      const control = button(phase.blind
        ? tx("american.pass-blind", "Pass {0} · {1} blind", selection.length, 3 - selection.length)
        : tx("american.pass-selected", "Pass selected tiles ({0}/3)", selection.length),
        () => commit({ type: "pass-tiles", tiles: selection }));
      control.disabled = !phase.blind && selection.length !== 3;
      actions.append(control);
    } else if (phase.kind === "vote") {
      note.textContent = tx("american.vote-help", "The second Charleston needs all four players to agree.");
      actions.append(button(tx("american.continue-charleston", "Continue Charleston"), () => commit({ type: "second-charleston", proceed: true })),
        button(tx("american.stop-charleston", "Stop Charleston"), () => commit({ type: "second-charleston", proceed: false })));
    } else if (phase.kind === "courtesy") {
      note.textContent = tx("american.courtesy-help", "Offer up to 3 tiles across the table. Both players exchange the smaller number.");
      actions.append(button(selection.length ? tx("american.offer", "Offer {0}", selection.length) : tx("american.skip-courtesy", "Skip courtesy pass"),
        () => commit({ type: "courtesy", tiles: selection })));
    } else {
      const wins = current.actions.filter(action => action.type === "mahjong");
      for (const action of wins) actions.append(button(tx("american.mahjong-line", "Mahjong · {0}", action.hand), () => commit(action)));
      if (phase.kind === "claim") {
        note.textContent = tx("american.claim-help", "Choose matching tiles for an exposure, or pass.");
        const claim = current.actions.find(action => action.type === "claim" && action.tiles.length === selection.length && action.tiles.every(id => selection.includes(id)));
        if (claim?.type === "claim" && current.liveDiscard) {
          const id = current.liveDiscard.tile;
          const exposure = { face: AMERICAN_TILES[id]!.type, tiles: [id, ...claim.tiles] };
          const valid = compatibleAmericanExposures([...current.players[human]!.exposures, exposure]);
          actions.append(button(valid ? tx("american.claim-exposure", "Claim exposure")
            : tx("american.claim-dead", "Claim and end your hand"), () => commit(claim)));
          if (!valid) note.textContent = tx("american.dead-explanation", "This exposure matches no remaining card line. Claiming it makes your hand dead.");
        }
        actions.append(button(tx("ui.app.pass", "Pass"), () => commit({ type: "skip" })));
      } else {
        note.textContent = tx("american.discard-help", "Select a tile to discard or exchange.");
        const discard = current.actions.find(action => action.type === "discard" && action.tile === selection[0]);
        const discardButton = button(tx("american.discard", "Discard"), () => { if (discard) commit(discard); });
        discardButton.disabled = !discard;
        actions.append(discardButton);
        const targets = new Set<string>();
        for (const action of current.actions) {
          if (action.type !== "exchange" || action.natural !== selection[0]) continue;
          const target = `${action.owner}/${action.group}`;
          if (targets.has(target)) continue;
          targets.add(target);
          actions.append(button(tx("american.exchange-joker", "Exchange joker · {0} · group {1}",
            americanSeatName(action.owner, human), action.group + 1), () => commit(action)));
        }
      }
    }
    return area;
  }

  function paint(): void {
    const expanded = view.querySelector("details")?.open === true;
    const next = playArea();
    const discards = next.querySelector("details");
    if (expanded && discards) discards.open = true;
    view.replaceWith(next);
    view = next;
  }

  paint();
  return { destroy: () => page.remove() };
}
