import "./american-table.css";
import { LocalAmericanRecord } from "./american-local-record.js";
/**
 * Playable 152-tile American Mahjong table UI (#116).
 *
 * Mounts an interactive single-player American Mahjong table backed by
 * `AmericanGame` (@openmahjong/engine) and `createAmericanAiPolicy`
 * (@openmahjong/ai):
 * - Full Charleston pass UI (3-tile selection, no-Joker guard, stop vote, courtesy pass, skip)
 * - Active play table (human rack, draw/discard, on-turn Joker swap, discard claims, Mahjong)
 * - Live Practice Card suggestions sidebar (`tilesAway`, notation, points, X/C)
 * - Host-toggleable opponent exposure analyzer & `continueAfterBotWin` practice mode
 */

import {
  AmericanGame,
  isAmericanJoker,
  type AmericanCardDefinition,
  type AmericanClaim,
  type AmericanTile,
} from "@openmahjong/engine";
import {
  createAmericanAiPolicy,
  type AmericanBotDifficulty,
  type AmericanBotPolicy,
  type AmericanPlayerView,
} from "@openmahjong/ai";

export interface AmericanTableOptions {
  readonly card: AmericanCardDefinition;
  readonly seed?: string | number;
  readonly difficulty?: AmericanBotDifficulty;
  readonly continueAfterBotWin?: boolean;
  readonly allowExposureAnalysis?: boolean;
  readonly onExit?: () => void;
  readonly resumeKey?: string;
}

export interface AmericanTableController {
  readonly game: AmericanGame;
  rerender(): void;
  destroy(): void;
}

const SEAT_LABELS = ["You (East)", "Bot South", "Bot West", "Bot North"] as const;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function viewForSeat(game: AmericanGame, seat: number): AmericanPlayerView {
  const actor = game.players[seat]!;
  return {
    seat,
    rack: actor.rack,
    exposures: actor.exposures,
    players: game.players.map((p) => ({
      seat: p.seat,
      exposures: p.exposures,
      discards: p.discards,
      rackCount: p.rack.length,
    })),
    wallRemaining: game.wallRemaining,
    compiledCard: game.compiled,
    legalJokerSwaps: game.legalJokerSwaps(seat),
  };
}

function charlestonViewForSeat(game: AmericanGame, seat: number): AmericanPlayerView {
  return {
    seat,
    rack: game.charleston.hands[seat]!,
    exposures: [],
    players: [0, 1, 2, 3].map((p) => ({
      seat: p,
      exposures: [],
      discards: [],
      rackCount: game.charleston.hands[p]!.length,
    })),
    wallRemaining: game.wallRemaining,
    compiledCard: game.compiled,
  };
}

const HONOR_LABELS = ["E", "S", "W", "N", "Soap", "Green", "Red"] as const;

function tileLabel(tile: AmericanTile): string {
  if (isAmericanJoker(tile)) return "JK";
  if (tile.type === 34) return "Fl";
  if (tile.type < 9) return `${tile.type + 1}C`;
  if (tile.type < 18) return `${tile.type - 8}D`;
  if (tile.type < 27) return `${tile.type - 17}B`;
  return HONOR_LABELS[tile.type - 27] ?? `T${tile.type}`;
}

function tileToneClass(tile: AmericanTile): string {
  if (isAmericanJoker(tile)) return "am-tile joker";
  if (tile.type === 34) return "am-tile flower";
  if (tile.type < 9) return "am-tile suit-c";
  if (tile.type < 18) return "am-tile suit-d";
  if (tile.type < 27) return "am-tile suit-b";
  return "am-tile honor";
}

export function mountAmericanTable(
  container: HTMLElement,
  options: AmericanTableOptions,
): AmericanTableController {
  let difficulty: AmericanBotDifficulty = options.difficulty ?? "strong";
  let continueAfterBotWin = options.continueAfterBotWin ?? true;
  let allowExposureAnalysis = options.allowExposureAnalysis ?? true;
  let record = new LocalAmericanRecord({
    seed: options.seed ?? `am-${Date.now().toString(36)}`,
    card: options.card,
    continueAfterBotWin,
    allowExposureAnalysis,
  }, options.resumeKey);
  let game = record.game;

  const makeBots = (): [AmericanBotPolicy, AmericanBotPolicy, AmericanBotPolicy] => [
    createAmericanAiPolicy({ difficulty }),
    createAmericanAiPolicy({ difficulty }),
    createAmericanAiPolicy({ difficulty }),
  ];
  let bots = makeBots();

  const selectedIds = new Set<number>();
  let statusMessage = "Select 3 non-Joker tiles for the First Charleston pass, or skip to play.";
  let destroyed = false;

  const root = el("section", "am-table-root");
  root.setAttribute("aria-label", "American Mahjong Table");
  container.replaceChildren(root);

  function botForSeat(seat: number): AmericanBotPolicy {
    return bots[Math.max(0, Math.min(2, seat - 1))]!;
  }

  function resolveWindow(humanClaim?: AmericanClaim): void {
    const discard = game.lastDiscard;
    if (!discard) return;
    const claims: AmericanClaim[] = humanClaim ? [humanClaim] : [];
    for (let seat = 1; seat <= 3; seat++) {
      if (seat === discard.seat) continue;
      const choice = botForSeat(seat).chooseClaimAction(viewForSeat(game, seat), discard.tile, discard.seat);
      if (choice.type === "mahjong" && game.winningHandsFor(seat, true).length) {
        claims.push({ type: "mahjong", seat, isBot: true });
      } else if (choice.type === "claim" && game.legalExposureClaims(seat).some(
        (ids) => ids.length === choice.tileIds.length && ids.every((id) => choice.tileIds.includes(id)),
      )) {
        claims.push({ type: "exposure", seat, tileIds: choice.tileIds });
      }
    }
    const result = record.act({ type: "claims", claims });
    if (result && typeof result === "object" && "winner" in result) {
      statusMessage = `${SEAT_LABELS[result.winner]} declared Mahjong (${result.hand.notation}).`;
    } else if (result && typeof result === "object" && "tiles" in result) {
      statusMessage = `${SEAT_LABELS[game.currentTurn]} exposed ${result.tiles.length} tiles.`;
    }
  }

  function stepBotsUntilHumanTurn(): void {
    let guard = 0;
    while (game.phase === "playing" && guard++ < 100) {
      if (game.turnStage === "claims") {
        if (game.winningHandsFor(0, true).length || game.legalExposureClaims(0).length) {
          statusMessage = `Choose whether to claim ${tileLabel(game.lastDiscard!.tile)}.`;
          return;
        }
        resolveWindow();
        continue;
      }
      const seat = game.currentTurn;
      if (game.turnStage === "draw") {
        const drawn = record.act({ type: "draw", seat });
        if (!drawn) {
          statusMessage = "Wall exhausted — hand ended in a draw.";
          return;
        }
        if (seat === 0 && typeof drawn === "object" && "id" in drawn) {
          statusMessage = `Drew ${tileLabel(drawn)}. Choose a tile to discard.`;
        }
      }
      if (seat === 0) return;

      const actor = game.players[seat]!;
      const decision = botForSeat(seat).chooseTurnAction(viewForSeat(game, seat));
      if (decision.type === "joker-swap") {
        record.act({ type: "swap", seat, target: decision.swap.targetSeat, exposure: decision.swap.exposureIndex });
        continue;
      }
      if (decision.type === "mahjong" && game.winningHandsFor(seat).length) {
        const result = record.act({ type: "mahjong", seat, isBot: true });
        if (result && typeof result === "object" && "hand" in result)
          statusMessage = `${SEAT_LABELS[seat]} declared Mahjong (${result.hand.notation}).`;
        if (game.phase !== "playing") return;
      }
      record.act({ type: "discard", seat, tile: decision.type === "discard" ? decision.tileId : actor.rack.at(-1)!.id });
    }
  }

  function answerClaim(claim?: AmericanClaim): void {
    resolveWindow(claim);
    stepBotsUntilHumanTurn();
    rerender();
  }

  function submitCharlestonHumanPass(): void {
    const phase = game.charleston.phase;
    if (phase === "stop-vote" || phase === "courtesy-pass" || phase === "complete") return;
    const allowBlind = phase === "first-left" || phase === "second-right";
    const humanIds = [...selectedIds];
    const blindCount = allowBlind ? Math.max(0, 3 - humanIds.length) : 0;
    if (humanIds.length + blindCount !== 3) {
      statusMessage = "Select 3 non-Joker tiles to pass.";
      rerender();
      return;
    }

    const subs = [0, 1, 2, 3].map((seat) => {
      if (seat === 0) return { tileIds: humanIds, blindCount };
      const d = botForSeat(seat).chooseCharlestonPass(
        charlestonViewForSeat(game, seat),
        3,
        allowBlind,
      );
      return { tileIds: d.tileIds, blindCount: d.blindCount };
    }) as [
      { tileIds: readonly number[]; blindCount: number },
      { tileIds: readonly number[]; blindCount: number },
      { tileIds: readonly number[]; blindCount: number },
      { tileIds: readonly number[]; blindCount: number },
    ];

    try {
      record.act({ type: "tiles", choices: subs });
    } catch (error) {
      statusMessage = error instanceof Error ? error.message : "This pass is unavailable.";
      rerender();
      return;
    }
    selectedIds.clear();
    if (game.charleston.phase === "complete") {
      game.finishCharleston();
      statusMessage = "Charleston complete — your turn to discard.";
    } else {
      statusMessage = `Advanced Charleston to ${game.charleston.phase}.`;
    }
    rerender();
  }

  function submitStopVote(continueSecond: boolean): void {
    const votes = [0, 1, 2, 3].map((seat) =>
      seat === 0
        ? continueSecond
        : !botForSeat(seat).shouldStopSecondCharleston(charlestonViewForSeat(game, seat)),
    ) as [boolean, boolean, boolean, boolean];
    record.act({ type: "vote", votes });
    selectedIds.clear();
    statusMessage = `Charleston moved to ${game.charleston.phase}.`;
    rerender();
  }

  function submitCourtesyPass(): void {
    const humanIds = [...selectedIds].slice(0, 3);
    const acrossView = charlestonViewForSeat(game, 2);
    const acrossMax = botForSeat(2).chooseCourtesyPassCount(acrossView);
    const agreed02 = Math.min(humanIds.length, acrossMax);
    const seat0Tiles = humanIds.slice(0, agreed02);
    const seat2Tiles = botForSeat(2).chooseCharlestonPass(acrossView, agreed02, false).tileIds;

    const v1 = charlestonViewForSeat(game, 1);
    const v3 = charlestonViewForSeat(game, 3);
    const agreed13 = Math.min(
      botForSeat(1).chooseCourtesyPassCount(v1),
      botForSeat(3).chooseCourtesyPassCount(v3),
    );
    const seat1Tiles = botForSeat(1).chooseCharlestonPass(v1, agreed13, false).tileIds;
    const seat3Tiles = botForSeat(3).chooseCharlestonPass(v3, agreed13, false).tileIds;

    record.act({ type: "courtesy", offers: [seat0Tiles, seat1Tiles, seat2Tiles, seat3Tiles] });
    selectedIds.clear();
    statusMessage = "Courtesy pass complete — East discards first.";
    rerender();
  }

  function restartGame(): void {
    if (options.resumeKey) {
      try { localStorage.removeItem(options.resumeKey); } catch { /* Play remains available. */ }
    }
    record = new LocalAmericanRecord({
      seed: `am-${Date.now().toString(36)}`,
      card: options.card,
      continueAfterBotWin,
      allowExposureAnalysis,
    }, options.resumeKey);
    game = record.game;
    bots = makeBots();
    selectedIds.clear();
    statusMessage = "New 152-tile hand dealt. Complete Charleston or skip to play.";
    rerender();
  }

  function rerender(): void {
    if (destroyed) return;
    root.replaceChildren();

    const header = el("header", "am-header");
    const titleWrap = el("div", "am-title-wrap");
    titleWrap.append(
      el("h2", "am-title", `American Mahjong · ${options.card.label}`),
      el(
        "span",
        "am-meta",
        `Phase: ${game.phase === "charleston" ? `Charleston (${game.charleston.phase})` : game.phase} · Wall: ${game.wallRemaining}`,
      ),
    );

    const controls = el("div", "am-controls");
    const diffSelect = el("select", "am-select");
    diffSelect.setAttribute("aria-label", "Bot difficulty");
    for (const d of ["beginner", "medium", "strong", "expert"] as const) {
      const opt = el("option", undefined, `Bots: ${d[0]!.toUpperCase()}${d.slice(1)}`);
      opt.value = d;
      if (d === difficulty) opt.selected = true;
      diffSelect.append(opt);
    }
    diffSelect.addEventListener("change", () => {
      difficulty = diffSelect.value as AmericanBotDifficulty;
      bots = makeBots();
    });

    const newHandBtn = el("button", "am-btn", "New Hand");
    newHandBtn.type = "button";
    newHandBtn.addEventListener("click", restartGame);
    controls.append(diffSelect, newHandBtn);

    if (options.onExit) {
      const backBtn = el("button", "am-btn secondary", "Back");
      backBtn.type = "button";
      backBtn.addEventListener("click", options.onExit);
      controls.append(backBtn);
    }

    header.append(titleWrap, controls);
    root.append(header);

    const statusBar = el("div", "am-status", statusMessage);
    statusBar.setAttribute("role", "status");
    root.append(statusBar);

    const body = el("div", "am-layout");
    const main = el("div", "am-main");

    const opponents = el("div", "am-opponents");
    for (let seat = 1; seat <= 3; seat++) {
      const p = game.players[seat]!;
      const card = el("div", "am-seat-card");
      card.append(
        el(
          "div",
          "am-seat-head",
          `${SEAT_LABELS[seat]} · ${p.rack.length} tiles · Score ${p.score}`,
        ),
      );
      if (p.exposures.length > 0) {
        const expRow = el("div", "am-exposures");
        for (const exp of p.exposures) {
          expRow.append(
            el("span", "am-exp-chip", exp.tiles.map((t) => tileLabel(t)).join(" ")),
          );
        }
        card.append(expRow);
        if (allowExposureAnalysis) {
          const possible = game.inspectOpponentExposures(seat, 3);
          if (possible.length > 0) {
            card.append(
              el(
                "div",
                "am-exp-hint",
                `Possible lines: ${possible.map((h) => h.notation).join(" | ")}`,
              ),
            );
          }
        }
      }
      if (p.discards.length > 0) {
        const disc = el(
          "div",
          "am-discards",
          `Discards: ${p.discards.slice(-6).map((t) => tileLabel(t)).join(" ")}`,
        );
        card.append(disc);
      }
      opponents.append(card);
    }
    main.append(opponents);

    const actions = el("div", "am-actions");
    if (game.phase === "charleston") {
      const cPhase = game.charleston.phase;
      if (cPhase === "stop-vote") {
        const contBtn = el("button", "am-btn primary", "Continue to 2nd Charleston");
        contBtn.type = "button";
        contBtn.addEventListener("click", () => submitStopVote(true));
        const stopBtn = el("button", "am-btn", "Vote Stop Charleston");
        stopBtn.type = "button";
        stopBtn.addEventListener("click", () => submitStopVote(false));
        actions.append(contBtn, stopBtn);
      } else if (cPhase === "courtesy-pass") {
        const passBtn = el(
          "button",
          "am-btn primary",
          `Submit Courtesy Pass (${selectedIds.size}/3)`,
        );
        passBtn.type = "button";
        passBtn.addEventListener("click", submitCourtesyPass);
        actions.append(passBtn);
      } else {
        const passBtn = el(
          "button",
          "am-btn primary",
          `Pass ${cPhase} (${selectedIds.size}/3)`,
        );
        passBtn.type = "button";
        passBtn.addEventListener("click", submitCharlestonHumanPass);
        actions.append(passBtn);
      }
      const skipBtn = el("button", "am-btn secondary", "Skip Charleston");
      skipBtn.type = "button";
      skipBtn.addEventListener("click", () => {
        record.act({ type: "skip" });
        selectedIds.clear();
        statusMessage = "Charleston skipped — select a tile from your rack to discard.";
        rerender();
      });
      actions.append(skipBtn);
    } else if (game.phase === "playing") {
      const selfWins = game.winningHandsFor(0, false);
      const discardWins =
        game.lastDiscard && game.lastDiscard.seat !== 0
          ? game.winningHandsFor(0, true)
          : [];

      if (selfWins.length > 0) {
        const mjBtn = el("button", "am-btn primary", `Declare Mahjong (${selfWins[0]!.hand.notation})`);
        mjBtn.type = "button";
        mjBtn.addEventListener("click", () => {
          const res = record.act({ type: "mahjong", seat: 0, isBot: false });
          if (res && typeof res === "object" && "hand" in res)
            statusMessage = `Mahjong! Won ${res.baseValue} pts (${res.hand.notation}).`;
          rerender();
        });
        actions.append(mjBtn);
      }
      const exposures = game.legalExposureClaims(0);
      if (discardWins.length || exposures.length) {
        if (discardWins.length) {
          const callBtn = el("button", "am-btn primary", `Call Mahjong on ${tileLabel(game.lastDiscard!.tile)}`);
          callBtn.type = "button";
          callBtn.addEventListener("click", () => answerClaim({ type: "mahjong", seat: 0 }));
          actions.append(callBtn);
        }
        for (const tileIds of exposures) {
          const selected = game.players[0]!.rack.filter((tile) => tileIds.includes(tile.id));
          const claimBtn = el("button", "am-btn", `Expose ${selected.map(tileLabel).join(" ")}`);
          claimBtn.type = "button";
          claimBtn.addEventListener("click", () => answerClaim({ type: "exposure", seat: 0, tileIds }));
          actions.append(claimBtn);
        }
        const passBtn = el("button", "am-btn secondary", "Pass");
        passBtn.type = "button";
        passBtn.addEventListener("click", () => answerClaim());
        actions.append(passBtn);
      }

      const swaps = game.legalJokerSwaps(0);
      for (const swap of swaps) {
        const swapBtn = el(
          "button",
          "am-btn accent",
          `Swap Joker from ${SEAT_LABELS[swap.targetSeat]}`,
        );
        swapBtn.type = "button";
        swapBtn.addEventListener("click", () => {
          record.act({ type: "swap", seat: 0, target: swap.targetSeat, exposure: swap.exposureIndex });
          statusMessage = `Swapped natural tile for a Joker from ${SEAT_LABELS[swap.targetSeat]}!`;
          rerender();
        });
        actions.append(swapBtn);
      }
    }
    main.append(actions);

    const rackTiles =
      game.phase === "charleston" ? game.charleston.hands[0]! : game.players[0]!.rack;
    const rackSection = el("div", "am-rack-section");
    rackSection.append(
      el("div", "am-rack-label", `${SEAT_LABELS[0]} · ${rackTiles.length} tiles · Score ${game.players[0]!.score}`),
    );
    const rackRow = el("div", "am-rack");
    for (const tile of rackTiles) {
      const btn = el("button", tileToneClass(tile), tileLabel(tile));
      btn.type = "button";
      btn.dataset["tileId"] = String(tile.id);

      if (game.phase === "charleston") {
        if (isAmericanJoker(tile)) {
          btn.disabled = true;
          btn.title = "Jokers cannot be passed in Charleston";
        } else {
          if (selectedIds.has(tile.id)) btn.classList.add("selected");
          btn.addEventListener("click", () => {
            if (selectedIds.has(tile.id)) selectedIds.delete(tile.id);
            else if (selectedIds.size < 3) selectedIds.add(tile.id);
            rerender();
          });
        }
      } else if (game.phase === "playing" && game.turnStage === "discard" && game.currentTurn === 0) {
        btn.addEventListener("click", () => {
          record.act({ type: "discard", seat: 0, tile: tile.id });
          statusMessage = `Discarded ${tileLabel(tile)}.`;
          stepBotsUntilHumanTurn();
          rerender();
        });
      } else {
        btn.disabled = true;
      }
      rackRow.append(btn);
    }
    rackSection.append(rackRow);
    main.append(rackSection);

    const sidebar = el("aside", "am-sidebar");
    sidebar.append(el("h3", "am-sidebar-title", "Closest Card Hands"));
    const suggestions = game.suggestHands(0, 6);
    const list = el("ul", "am-suggestions");
    for (const s of suggestions) {
      const item = el("li", "am-suggestion");
      item.append(
        el("div", "am-sug-notation", `${s.hand.notation} (${s.hand.exposure})`),
        el(
          "div",
          "am-sug-meta",
          `${s.tilesAway === 0 ? "READY / WIN" : `${s.tilesAway} away`} · ${s.hand.value} pts`,
        ),
      );
      list.append(item);
    }
    sidebar.append(list);

    body.append(main, sidebar);
    root.append(body);
  }

  if (game.phase === "playing") stepBotsUntilHumanTurn();
  rerender();

  return {
    get game() {
      return game;
    },
    rerender,
    destroy() {
      destroyed = true;
      container.replaceChildren();
    },
  };
}
