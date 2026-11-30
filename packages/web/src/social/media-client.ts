import { API_BASE } from "../api.js";

/**
 * Client-side state & API contract for private/custom room audio/video chat (#118).
 *
 * Defaults to audio-first with opt-in low-bitrate video, per-seat mute controls,
 * and a table-level toggle disabled in Ranked and Correspondence rooms.
 */

export type RoomMediaMode = "audio" | "audio-video";

export interface RoomMediaConstraints {
  audioBitrateBps: number;
  maxVideoBitrateBps: number;
  maxVideoWidth: number;
  maxVideoHeight: number;
  maxVideoFps: number;
}

export interface RoomMediaTokenResponse {
  url: string;
  token: string;
  roomName: string;
  identity: string;
  name: string;
  seat: number;
  audioOnly: boolean;
  expiresAt: string;
  constraints: RoomMediaConstraints;
}

export interface RoomMediaSessionState {
  tableEnabled: boolean;
  joined: boolean;
  mode: RoomMediaMode;
  selfMuted: boolean;
  cameraEnabled: boolean;
  mutedSeats: ReadonlySet<number>;
}

/** Returns whether table audio/video chat is allowed for the given room origin & pace. */
export function isRoomMediaAllowed(origin: string, pace: string): boolean {
  return origin === "custom" && (pace === "live" || pace === "relaxed");
}

export function createInitialMediaSessionState(tableEnabled = false): RoomMediaSessionState {
  return {
    tableEnabled,
    joined: false,
    mode: "audio",
    selfMuted: false,
    cameraEnabled: false,
    mutedSeats: new Set<number>(),
  };
}

export function toggleSeatMute(
  state: RoomMediaSessionState,
  seat: number,
): RoomMediaSessionState {
  const next = new Set(state.mutedSeats);
  if (next.has(seat)) next.delete(seat);
  else next.add(seat);
  return { ...state, mutedSeats: next };
}

export async function requestRoomMediaToken(
  roomId: string,
  csrfToken: string,
  mode: RoomMediaMode = "audio",
  fetchFn: typeof fetch = fetch,
  apiOrigin = (import.meta as ImportMeta & { env?: { VITE_ONLINE_API_ORIGIN?: string } })
    .env?.VITE_ONLINE_API_ORIGIN ?? API_BASE,
): Promise<RoomMediaTokenResponse> {
  const res = await fetchFn(`${apiOrigin}/api/online/rooms/${encodeURIComponent(roomId)}/media-token`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": csrfToken,
    },
    body: JSON.stringify({ mode }),
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error ?? `Media token request failed (${res.status})`);
  }
  return (await res.json()) as RoomMediaTokenResponse;
}
