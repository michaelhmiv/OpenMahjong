/**
 * External SFU (LiveKit-compatible) media token minting for private/custom rooms.
 *
 * Keeps all real-time WebRTC audio/video relay traffic off the Railway API server:
 * this module only signs short-lived HS256 JWT room grants using Node's built-in
 * `node:crypto` (zero external dependencies) and returns mobile-safe bitrate caps
 * so WebViews avoid thermal throttling.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export type MediaMode = "audio" | "audio-video";

export interface MediaTokenConfig {
  /** External SFU WebSocket URL (e.g. `wss://livekit.example.com`). */
  url: string;
  /** SFU API key (JWT `iss`). */
  apiKey: string;
  /** SFU API secret used for HS256 signing. */
  apiSecret: string;
  /** Token lifetime in seconds (default 900 = 15 minutes). */
  ttlSeconds?: number;
}

export interface MediaClientConstraints {
  audioBitrateBps: number;
  maxVideoBitrateBps: number;
  maxVideoWidth: number;
  maxVideoHeight: number;
  maxVideoFps: number;
}

/**
 * Audio-first, low-bitrate video constraints designed to keep mobile WebViews
 * cool and responsive while playing Mahjong.
 */
export const DEFAULT_MEDIA_CONSTRAINTS: MediaClientConstraints = {
  audioBitrateBps: 32_000,
  maxVideoBitrateBps: 400_000,
  maxVideoWidth: 640,
  maxVideoHeight: 360,
  maxVideoFps: 15,
};

export interface MediaTokenRequest {
  roomId: string;
  roomEpoch?: number;
  identity: string;
  name: string;
  seat: number;
  mode?: MediaMode;
  nowSeconds?: number;
}

export interface MediaTokenGrant {
  url: string;
  token: string;
  roomName: string;
  identity: string;
  name: string;
  seat: number;
  audioOnly: boolean;
  expiresAt: string;
  constraints: MediaClientConstraints;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function signHs256(signingInput: string, secret: string): string {
  return base64UrlEncode(
    createHmac("sha256", secret).update(signingInput).digest(),
  );
}

/**
 * Mints a LiveKit-compatible HS256 AccessToken JWT scoped to a single custom room
 * and seated player identity. Defaults to audio-only (`microphone` publish grant)
 * unless the caller opts into `"audio-video"`.
 */
export function createLiveKitMediaToken(
  config: MediaTokenConfig,
  req: MediaTokenRequest,
): MediaTokenGrant {
  const mode: MediaMode = req.mode === "audio-video" ? "audio-video" : "audio";
  const audioOnly = mode === "audio";
  const now = Math.floor(req.nowSeconds ?? Date.now() / 1000);
  const ttl = Math.max(60, Math.min(3600, Math.floor(config.ttlSeconds ?? 900)));
  const exp = now + ttl;
  const roomName = `om-room-${req.roomId}${req.roomEpoch === undefined ? "" : `-${req.roomEpoch}`}`;

  const header = { alg: "HS256", typ: "JWT" };
  const payload = {
    iss: config.apiKey,
    sub: req.identity,
    name: req.name,
    metadata: JSON.stringify({ seat: req.seat, audioOnly }),
    nbf: now - 5,
    iat: now,
    exp,
    video: {
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      canPublishSources: audioOnly ? ["microphone"] : ["microphone", "camera"],
    },
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = signHs256(signingInput, config.apiSecret);

  return {
    url: config.url,
    token: `${signingInput}.${signature}`,
    roomName,
    identity: req.identity,
    name: req.name,
    seat: req.seat,
    audioOnly,
    expiresAt: new Date(exp * 1000).toISOString(),
    constraints: { ...DEFAULT_MEDIA_CONSTRAINTS },
  };
}

/**
 * Verifies an HS256 JWT signature and decodes its JSON payload.
 * Returns `null` if malformed or signature verification fails.
 */
export function verifyLiveKitMediaToken(
  token: string,
  apiSecret: string,
): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [encodedHeader, encodedPayload, encodedSig] = parts as [
    string,
    string,
    string,
  ];
  const expected = signHs256(`${encodedHeader}.${encodedPayload}`, apiSecret);
  const a = Buffer.from(encodedSig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const padded = encodedPayload.replace(/-/g, "+").replace(/_/g, "/");
    const json = Buffer.from(padded, "base64").toString("utf8");
    const parsed: unknown = JSON.parse(json);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
