import { describe, expect, it } from "vitest";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  DEFAULT_MEDIA_CONSTRAINTS,
  createLiveKitMediaToken,
  verifyLiveKitMediaToken,
  type MediaTokenConfig,
} from "../src/online/media-token.js";
import { OnlineHttp } from "../src/online/http.js";
import { livekitMediaConfig, loadConfig } from "../src/config.js";
import type { OnlineTables } from "../src/online/service.js";

const TEST_CONFIG: MediaTokenConfig = {
  url: "wss://livekit.openmahjong.test",
  apiKey: "lk_test_key",
  apiSecret: "super-secret-signing-key-for-tests",
  ttlSeconds: 900,
};

const ROOM_ID = "11111111-2222-3333-4444-555555555555";
const PLAYER_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

function makeMockResponse() {
  let statusCode = 0;
  let rawBody = "";
  const res = {
    writeHead(code: number) {
      statusCode = code;
      return res;
    },
    end(chunk?: string) {
      if (chunk) rawBody += chunk;
    },
  } as unknown as ServerResponse;
  return {
    res,
    status: () => statusCode,
    json: () => JSON.parse(rawBody) as Record<string, unknown>,
  };
}

function makeMockTables(
  membershipRow: { origin: string; pace: string; state: string; seat: number; media_enabled?: boolean } | null,
): OnlineTables {
  return {
    db: {
      async query(sql: string) {
        if (sql.includes("FROM online_players")) {
          return {
            rows: [{ id: PLAYER_ID, name: "Michael", user_id: "user-1" }],
            rowCount: 1,
          };
        }
        if (sql.includes("FROM online_rooms")) {
          return {
            rows: membershipRow ? [{ media_enabled: true, media_epoch: 1, ...membershipRow }] : [],
            rowCount: membershipRow ? 1 : 0,
          };
        }
        return { rows: [], rowCount: 0 };
      },
    },
  } as unknown as OnlineTables;
}

function makeRequest(): IncomingMessage {
  return {
    method: "POST",
    headers: {
      origin: "https://openmahjong.app",
      "x-csrf-token": "csrf-ok",
    },
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as IncomingMessage;
}

describe("LiveKit media-token minting & HTTP guardrails (#118)", () => {
  it("mints a signed HS256 JWT defaulting to audio-only with mobile bitrate caps", () => {
    const grant = createLiveKitMediaToken(TEST_CONFIG, {
      roomId: ROOM_ID,
      identity: PLAYER_ID,
      name: "Michael",
      seat: 2,
      nowSeconds: 1_700_000_000,
    });

    expect(grant.url).toBe(TEST_CONFIG.url);
    expect(grant.roomName).toBe(`om-room-${ROOM_ID}`);
    expect(grant.audioOnly).toBe(true);
    expect(grant.constraints).toEqual(DEFAULT_MEDIA_CONSTRAINTS);

    const claims = verifyLiveKitMediaToken(grant.token, TEST_CONFIG.apiSecret);
    expect(claims).not.toBeNull();
    expect(claims!["iss"]).toBe(TEST_CONFIG.apiKey);
    expect(claims!["sub"]).toBe(PLAYER_ID);
    expect(claims!["exp"]).toBe(1_700_000_900);
    expect((claims!["video"] as Record<string, unknown>)["canPublishSources"]).toEqual([
      "microphone",
    ]);
    expect(verifyLiveKitMediaToken(grant.token, "wrong-secret")).toBeNull();
  });

  it("enables camera publish source only when caller opts into audio-video", () => {
    const grant = createLiveKitMediaToken(TEST_CONFIG, {
      roomId: ROOM_ID,
      identity: PLAYER_ID,
      name: "Michael",
      seat: 0,
      mode: "audio-video",
    });

    expect(grant.audioOnly).toBe(false);
    const claims = verifyLiveKitMediaToken(grant.token, TEST_CONFIG.apiSecret);
    expect((claims!["video"] as Record<string, unknown>)["canPublishSources"]).toEqual([
      "microphone",
      "camera",
    ]);
  });

  it("loads LiveKit config from env only when all three variables are set", () => {
    expect(livekitMediaConfig(loadConfig({}))).toBeNull();
    expect(
      livekitMediaConfig(
        loadConfig({
          LIVEKIT_URL: "wss://sfu.example.com",
          LIVEKIT_API_KEY: "key",
        }),
      ),
    ).toBeNull();
    expect(
      livekitMediaConfig(
        loadConfig({
          LIVEKIT_URL: "wss://sfu.example.com",
          LIVEKIT_API_KEY: "key",
          LIVEKIT_API_SECRET: "secret",
        }),
      ),
    ).toEqual({
      url: "wss://sfu.example.com",
      apiKey: "key",
      apiSecret: "secret",
    });
  });

  it("returns 503 when LiveKit is not configured on the server", async () => {
    const http = new OnlineHttp(
      makeMockTables({ origin: "custom", pace: "live", state: "waiting", seat: 0 }),
      null,
    );
    const { res } = makeMockResponse();
    await expect(
      http.handle(
        makeRequest(),
        res,
        new URL(`https://api.openmahjong.app/api/online/rooms/${ROOM_ID}/media-token`),
        "https://openmahjong.app",
        async () => ({ user: { id: "user-1", name: "Michael" }, session: { csrfToken: "csrf-ok" } }),
        async () => ({ mode: "audio" }),
      ),
    ).rejects.toMatchObject({ status: 503 });
  });

  it("rejects unseated players, ranked rooms, correspondence rooms, and finished rooms", async () => {
    const cases = [
      { row: null, expectedStatus: 403 },
      { row: { origin: "custom", pace: "live", state: "playing", seat: 1, media_enabled: false }, expectedStatus: 403 },
      { row: { origin: "ranked", pace: "live", state: "playing", seat: 1 }, expectedStatus: 403 },
      { row: { origin: "custom", pace: "correspondence", state: "playing", seat: 1 }, expectedStatus: 403 },
      { row: { origin: "custom", pace: "live", state: "finished", seat: 1 }, expectedStatus: 409 },
    ];

    for (const c of cases) {
      const http = new OnlineHttp(makeMockTables(c.row), TEST_CONFIG);
      const { res } = makeMockResponse();
      await expect(
        http.handle(
          makeRequest(),
          res,
          new URL(`https://api.openmahjong.app/api/online/rooms/${ROOM_ID}/media-token`),
          "https://openmahjong.app",
          async () => ({ user: { id: "user-1", name: "Michael" }, session: { csrfToken: "csrf-ok" } }),
          async () => ({ mode: "audio" }),
        ),
      ).rejects.toMatchObject({ status: c.expectedStatus });
    }
  });

  it("issues a valid media token for a seated player in a live custom room", async () => {
    const http = new OnlineHttp(
      makeMockTables({ origin: "custom", pace: "live", state: "playing", seat: 3 }),
      TEST_CONFIG,
    );
    const mockRes = makeMockResponse();
    await http.handle(
      makeRequest(),
      mockRes.res,
      new URL(`https://api.openmahjong.app/api/online/rooms/${ROOM_ID}/media-token`),
      "https://openmahjong.app",
      async () => ({ user: { id: "user-1", name: "Michael" }, session: { csrfToken: "csrf-ok" } }),
      async () => ({ mode: "audio" }),
    );

    expect(mockRes.status()).toBe(200);
    const body = mockRes.json();
    expect(body["seat"]).toBe(3);
    expect(body["audioOnly"]).toBe(true);
    expect(
      verifyLiveKitMediaToken(String(body["token"]), TEST_CONFIG.apiSecret),
    ).not.toBeNull();
  });
});
