/**
 * Environment configuration. Every value has a production-shaped
 * default except secrets; missing Google credentials are NOT fatal —
 * the server boots and /auth/google/start answers 503, so deployment
 * can precede the Google Cloud setup (brief §5).
 */

import type { MediaTokenConfig } from "./online/media-token.js";

export interface Config {
  port: number;
  /** Web app origin: the only CORS origin, and the post-sign-in redirect. */
  appOrigin: string;
  databaseUrl: string | null;
  googleClientId: string | null;
  googleClientSecret: string | null;
  /**
   * Optional Google OAuth client ID for the native iOS app. Native
   * Google ID tokens may carry this audience (or the web client ID).
   * Optional on the interface so existing literal configs keep
   * compiling; `loadConfig` always populates it.
   */
  googleIosClientId?: string | null;
  /**
   * Optional Google OAuth client ID for the native Android app (#120).
   * Accepted alongside the web and iOS client IDs on /auth/google/native.
   */
  googleAndroidClientId?: string | null;
  /**
   * Audience expected in Apple identity tokens: the app bundle ID.
   * Optional for the same reason as above; defaults to
   * `app.openmahjong` via `appleAudience()`.
   */
  appleAudience?: string;
  /** This server's public origin; the OAuth redirect URI hangs off it. */
  apiOrigin: string;
  cookieDomain: string;
  /**
   * Optional external SFU (LiveKit) settings for private/custom room
   * audio/video chat. When omitted, `POST /api/online/rooms/:id/media-token`
   * answers 503 so deployment can precede SFU setup.
   */
  livekitUrl?: string | null;
  livekitApiKey?: string | null;
  livekitApiSecret?: string | null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env["PORT"] ?? 8080),
    appOrigin: env["APP_ORIGIN"] ?? "https://openmahjong.app",
    databaseUrl: env["DATABASE_URL"] ?? null,
    googleClientId: env["GOOGLE_CLIENT_ID"] ?? null,
    googleClientSecret: env["GOOGLE_CLIENT_SECRET"] ?? null,
    googleIosClientId: env["GOOGLE_IOS_CLIENT_ID"] ?? null,
    googleAndroidClientId: env["GOOGLE_ANDROID_CLIENT_ID"] ?? null,
    appleAudience: env["APPLE_AUDIENCE"] ?? "app.openmahjong",
    apiOrigin: env["API_ORIGIN"] ?? "https://api.openmahjong.app",
    cookieDomain: env["COOKIE_DOMAIN"] ?? ".openmahjong.app",
    livekitUrl: env["LIVEKIT_URL"] ?? null,
    livekitApiKey: env["LIVEKIT_API_KEY"] ?? null,
    livekitApiSecret: env["LIVEKIT_API_SECRET"] ?? null,
  };
}

export function googleRedirectUri(config: Config): string {
  return `${config.apiOrigin}/auth/google/callback`;
}

/** Every Google client ID a native ID token may be addressed to. */
export function googleAudienceClientIds(config: Config): string[] {
  return [
    config.googleClientId,
    config.googleIosClientId ?? null,
    config.googleAndroidClientId ?? null,
  ].filter((id): id is string => typeof id === "string" && id.length > 0);
}

/** The audience Apple identity tokens must carry (the bundle ID). */
export function appleAudience(config: Config): string {
  return config.appleAudience ?? "app.openmahjong";
}

/** Returns complete external SFU config when all three LiveKit env vars are set. */
export function livekitMediaConfig(config: Config): MediaTokenConfig | null {
  if (config.livekitUrl && config.livekitApiKey && config.livekitApiSecret) {
    return {
      url: config.livekitUrl,
      apiKey: config.livekitApiKey,
      apiSecret: config.livekitApiSecret,
    };
  }
  return null;
}
