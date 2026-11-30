import type { Pool } from "pg";
import { RoomServiceClient } from "livekit-server-sdk";
import type { MediaTokenConfig } from "./media-token.js";

export function createMediaCleanup(db: Pool, config: MediaTokenConfig): () => Promise<void> {
  const url = new URL(config.url);
  if (url.protocol === "wss:") url.protocol = "https:";
  else if (url.protocol === "ws:") url.protocol = "http:";
  const client = new RoomServiceClient(url.origin, config.apiKey, config.apiSecret, { requestTimeout: 5 });
  return async () => {
    const transaction = await db.connect();
    try {
      await transaction.query("BEGIN");
      const { rows } = await transaction.query<{ id: string; room_name: string; participant: string | null }>(
        `SELECT id, room_name, participant FROM online_media_cleanup
         WHERE available_at <= now() ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`,
      );
      const job = rows[0];
      if (job) {
        let retry = false;
        try {
          if (job.participant) await client.removeParticipant(job.room_name, job.participant);
          else await client.deleteRoom(job.room_name);
        } catch (error) {
          const cause = error as { status?: number; code?: string };
          retry = cause.status !== 404 && cause.code !== "not_found";
        }
        if (retry) await transaction.query(
          `UPDATE online_media_cleanup SET attempts=attempts+1,
            available_at=now()+make_interval(secs=>least(300, 2^(least(attempts,8)+1))) WHERE id=$1`,
          [job.id],
        );
        else await transaction.query("DELETE FROM online_media_cleanup WHERE id=$1", [job.id]);
      }
      await transaction.query("COMMIT");
    } catch (error) {
      await transaction.query("ROLLBACK");
      throw error;
    } finally {
      transaction.release();
    }
  };
}
