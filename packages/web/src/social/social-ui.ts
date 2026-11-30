/**
 * Social table & accessibility UI components (#118):
 * - `mountRoomInviteCard`: inline SVG QR code + join URL + native/web/clipboard Share button
 * - `mountWinningHandSharePanel`: preview & download/share winning-hand SVG summary card
 * - `mountVoiceSettingsPanel`: spoken voice toggle + Player / Opponents / Bots verbosity controls
 * - `mountRoomMediaBar`: custom-room audio-first / opt-in low-bitrate video & per-seat mute bar
 */

import { DEFAULT_VOICE_VERBOSITY, type VoiceVerbosity } from "../voice.js";
import { buildRoomInviteUrl, renderQrSvg } from "./qr.js";
import { shareContent, type ShareEnvironment } from "./share.js";
import {
  renderWinningHandCardDataUrl,
  renderWinningHandCardSvg,
  type WinningHandCardData,
} from "./hand-card.js";
import {
  createInitialMediaSessionState,
  isRoomMediaAllowed,
  toggleSeatMute,
  type RoomMediaMode,
  type RoomMediaSessionState,
} from "./media-client.js";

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

export interface RoomInviteCardOptions {
  readonly origin: string;
  readonly inviteCode: string;
  readonly pathname?: string;
  readonly roomTitle?: string;
  readonly qrSize?: number;
  readonly shareEnv?: ShareEnvironment;
}

/** Mounts a custom-room invite card with an inline SVG QR code and Share button. */
export function mountRoomInviteCard(
  container: HTMLElement,
  options: RoomInviteCardOptions,
): { readonly inviteUrl: string; destroy(): void } {
  const inviteUrl = buildRoomInviteUrl(
    options.origin,
    options.inviteCode,
    options.pathname ?? "/",
  );

  const card = el("div", "social-invite-card");
  card.append(el("h3", "social-card-title", options.roomTitle ?? "Invite Players"));

  const qrWrap = el("div", "social-qr-wrap");
  try {
    qrWrap.innerHTML = renderQrSvg(inviteUrl, {
      size: options.qrSize ?? 180,
      ariaLabel: "Scan to join this Mahjong room",
    });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    qrWrap.textContent = "Use the invite link below.";
  }
  card.append(qrWrap);

  const urlEl = el("code", "social-invite-url", inviteUrl);
  const statusEl = el("div", "social-share-status");
  statusEl.setAttribute("role", "status");

  const shareBtn = el("button", "social-btn primary", "Share Invite");
  shareBtn.type = "button";
  shareBtn.addEventListener("click", async () => {
    const res = await shareContent(
      {
        title: options.roomTitle ?? "Join my OpenMahjong table",
        text: "Join my private Mahjong room:",
        url: inviteUrl,
      },
      options.shareEnv,
    );
    if (res.shared) {
      statusEl.textContent =
        res.method === "clipboard" ? "Invite link copied to clipboard." : "Invite shared.";
    } else if (res.cancelled) {
      statusEl.textContent = "Share cancelled.";
    } else {
      statusEl.textContent = "Copy the invite link above to share.";
    }
  });

  card.append(urlEl, shareBtn, statusEl);
  container.replaceChildren(card);

  return {
    inviteUrl,
    destroy() {
      container.replaceChildren();
    },
  };
}

export interface WinningHandShareOptions {
  readonly hand: WinningHandCardData;
  readonly shareUrl?: string;
  readonly shareEnv?: ShareEnvironment;
}

/** Mounts a winning-hand SVG card preview with Download SVG and Share controls. */
export function mountWinningHandSharePanel(
  container: HTMLElement,
  options: WinningHandShareOptions,
): { readonly dataUrl: string; destroy(): void } {
  const svg = renderWinningHandCardSvg(options.hand);
  const dataUrl = renderWinningHandCardDataUrl(options.hand);

  const panel = el("div", "social-hand-panel");
  const preview = el("div", "social-hand-preview");
  preview.innerHTML = svg;

  const actions = el("div", "social-hand-actions");
  const downloadLink = el("a", "social-btn", "Download Card (SVG)");
  downloadLink.href = dataUrl;
  downloadLink.download = `openmahjong-win-${options.hand.variantLabel.toLowerCase()}.svg`;

  const statusEl = el("div", "social-share-status");
  statusEl.setAttribute("role", "status");

  const shareBtn = el("button", "social-btn primary", "Share Hand");
  shareBtn.type = "button";
  shareBtn.addEventListener("click", async () => {
    const res = await shareContent(
      {
        title: `${options.hand.winnerName} · ${options.hand.scoreHeadline}`,
        text: `${options.hand.variantLabel}: ${options.hand.patterns.join(", ")} — ${options.hand.scoreHeadline}`,
        ...(options.shareUrl ? { url: options.shareUrl } : {}),
      },
      options.shareEnv,
    );
    statusEl.textContent = res.shared
      ? res.method === "clipboard"
        ? "Hand summary copied to clipboard."
        : "Winning hand shared."
      : "Download the SVG card to share.";
  });

  actions.append(shareBtn, downloadLink);
  panel.append(preview, actions, statusEl);
  container.replaceChildren(panel);

  return {
    dataUrl,
    destroy() {
      container.replaceChildren();
    },
  };
}

export interface VoiceSettingsPanelOptions {
  readonly initial?: Partial<VoiceVerbosity>;
  readonly onChange: (next: VoiceVerbosity) => void;
}

/** Mounts spoken voice announcement verbosity controls (Player / Opponents / Bots). */
export function mountVoiceSettingsPanel(
  container: HTMLElement,
  options: VoiceSettingsPanelOptions,
): { getValue(): VoiceVerbosity; destroy(): void } {
  let state: VoiceVerbosity = {
    ...DEFAULT_VOICE_VERBOSITY,
    ...options.initial,
  };

  const fieldset = el("fieldset", "social-voice-panel");
  fieldset.append(el("legend", "social-voice-legend", "Spoken Announcements"));

  const makeToggle = (
    labelText: string,
    checked: boolean,
    onToggle: (val: boolean) => void,
    name: string,
  ): HTMLLabelElement => {
    const label = el("label", "social-voice-row");
    const input = el("input", "social-voice-check");
    input.type = "checkbox";
    input.name = name;
    input.checked = checked;
    input.addEventListener("change", () => {
      onToggle(input.checked);
      options.onChange({ ...state });
    });
    label.append(input, el("span", undefined, labelText));
    return label;
  };

  fieldset.append(
    makeToggle("Enable spoken announcements", state.enabled, (v) => {
      state = { ...state, enabled: v };
    }, "voice-enabled"),
    makeToggle("Announce my calls & discards", state.player, (v) => {
      state = { ...state, player: v };
    }, "voice-player"),
    makeToggle("Announce human opponents", state.opponents, (v) => {
      state = { ...state, opponents: v };
    }, "voice-opponents"),
    makeToggle("Announce bot players", state.bots, (v) => {
      state = { ...state, bots: v };
    }, "voice-bots"),
  );

  container.replaceChildren(fieldset);

  return {
    getValue: () => ({ ...state }),
    destroy() {
      container.replaceChildren();
    },
  };
}

export interface RoomMediaBarOptions {
  readonly origin: string;
  readonly pace: string;
  readonly seats: readonly { readonly seat: number; readonly name: string }[];
  readonly enabled?: boolean;
  readonly onMicMuted?: (muted: boolean) => Promise<void> | void;
  readonly onSeatMuted?: (seat: number, muted: boolean) => void;
  readonly onJoinMedia?: (mode: RoomMediaMode) => Promise<void> | void;
  readonly onLeaveMedia?: () => void;
  readonly onStateChange?: (state: RoomMediaSessionState) => void;
}

/**
 * Mounts the private/custom room audio/video chat bar (automatically disabled
 * in Ranked and Correspondence rooms per #118 guardrails).
 */
export function mountRoomMediaBar(
  container: HTMLElement,
  options: RoomMediaBarOptions,
): { getState(): RoomMediaSessionState; disconnected(): void; destroy(): void } {
  const allowed = isRoomMediaAllowed(options.origin, options.pace) && options.enabled !== false;
  let busy = false;
  let destroyed = false;
  let status = "";
  let state = createInitialMediaSessionState(allowed);
  const root = el("div", "social-media-bar");
  container.replaceChildren(root);

  function emit(): void {
    options.onStateChange?.(state);
    render();
  }

  async function join(mode: RoomMediaMode): Promise<void> {
    if (busy || !options.onJoinMedia) return;
    busy = true;
    status = "";
    render();
    try {
      await options.onJoinMedia(mode);
      if (destroyed) { options.onLeaveMedia?.(); return; }
      state = { ...state, joined: true, mode, cameraEnabled: mode === "audio-video" };
    } catch (error) {
      status = error instanceof Error ? error.message : "Could not connect to table media.";
    } finally {
      busy = false;
      if (!destroyed) emit();
    }
  }

  function render(): void {
    root.replaceChildren();
    if (status) {
      const notice = el("p", "social-media-status", status);
      notice.setAttribute("role", "status");
      root.append(notice);
    }
    if (!allowed) {
      root.append(
        el(
          "span",
          "social-media-disabled",
          "Table voice & video chat is only available in live or relaxed custom rooms.",
        ),
      );
      return;
    }

    if (!state.joined) {
      const joinAudioBtn = el("button", "social-btn primary", "Join Voice");
      joinAudioBtn.type = "button";
      joinAudioBtn.disabled = busy || !options.onJoinMedia;
      joinAudioBtn.addEventListener("click", () => void join("audio"));

      const joinVideoBtn = el("button", "social-btn", "Join Voice + Video");
      joinVideoBtn.type = "button";
      joinVideoBtn.disabled = busy || !options.onJoinMedia;
      joinVideoBtn.addEventListener("click", () => void join("audio-video"));

      root.append(joinAudioBtn, joinVideoBtn);
      return;
    }

    const muteSelfBtn = el("button", "social-btn", state.selfMuted ? "Unmute Mic" : "Mute Mic");
    muteSelfBtn.type = "button";
    muteSelfBtn.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      const muted = !state.selfMuted;
      try {
        await options.onMicMuted?.(muted);
        if (state.joined) state = { ...state, selfMuted: muted };
      } catch { status = "Could not change microphone state."; }
      finally { busy = false; if (!destroyed) emit(); }
    });

    const leaveBtn = el("button", "social-btn secondary", "Leave Voice");
    leaveBtn.type = "button";
    leaveBtn.addEventListener("click", () => {
      options.onLeaveMedia?.();
      state = createInitialMediaSessionState(allowed);
      emit();
    });

    root.append(muteSelfBtn, leaveBtn);

    const seatList = el("div", "social-media-seats");
    for (const s of options.seats) {
      const muted = state.mutedSeats.has(s.seat);
      const seatBtn = el(
        "button",
        muted ? "social-seat-mute muted" : "social-seat-mute",
        `${muted ? "Unmute" : "Mute"} ${s.name}`,
      );
      seatBtn.type = "button";
      seatBtn.dataset["seat"] = String(s.seat);
      seatBtn.addEventListener("click", () => {
        state = toggleSeatMute(state, s.seat);
        options.onSeatMuted?.(s.seat, state.mutedSeats.has(s.seat));
        emit();
      });
      seatList.append(seatBtn);
    }
    root.append(seatList);
  }

  render();

  return {
    getState: () => state,
    disconnected() {
      if (!destroyed && state.joined) {
        state = createInitialMediaSessionState(allowed);
        emit();
      }
    },
    destroy() {
      destroyed = true;
      if (state.joined) options.onLeaveMedia?.();
      container.replaceChildren();
    },
  };
}
