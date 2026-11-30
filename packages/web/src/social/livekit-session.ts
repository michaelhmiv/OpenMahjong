import { Room, RoomEvent, Track, type RemoteParticipant, type RemoteTrack, type RemoteTrackPublication } from "livekit-client";
import type { RoomMediaTokenResponse } from "./media-client.js";

export interface TableMediaSession {
  mount(container: HTMLElement): void;
  setMicMuted(muted: boolean): Promise<void>;
  setSeatMuted(seat: number, muted: boolean): void;
  disconnect(): Promise<void>;
}

export async function connectTableMedia(
  grant: RoomMediaTokenResponse,
  onDisconnect: () => void,
): Promise<TableMediaSession> {
  const constraints = grant.constraints;
  const room = new Room({
    adaptiveStream: true,
    dynacast: true,
    publishDefaults: {
      audioPreset: { maxBitrate: constraints.audioBitrateBps },
      videoEncoding: { maxBitrate: constraints.maxVideoBitrateBps, maxFramerate: constraints.maxVideoFps },
      simulcast: false,
    },
  });
  const media = document.createElement("div");
  media.className = "social-media-streams";
  const mutedSeats = new Set<number>();
  const seatOf = (participant: RemoteParticipant): number | undefined => {
    try { return (JSON.parse(participant.metadata ?? "{}") as { seat?: number }).seat; }
    catch { return undefined; }
  };
  function subscribe(publication: RemoteTrackPublication) {
    if (publication.kind === Track.Kind.Audio || (!grant.audioOnly && publication.kind === Track.Kind.Video)) {
      publication.setSubscribed(true);
    }
  }
  room.on(RoomEvent.TrackPublished, subscribe);
  room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _publication, participant) => {
    const element = track.attach();
    element.autoplay = true;
    if (element instanceof HTMLVideoElement) element.playsInline = true;
    const seat = seatOf(participant);
    if (track.kind === Track.Kind.Audio && seat !== undefined) element.muted = mutedSeats.has(seat);
    if (seat !== undefined) element.dataset["seat"] = String(seat);
    media.append(element);
  });
  room.on(RoomEvent.TrackUnsubscribed, (track) => {
    for (const node of track.detach()) node.remove();
  });
  room.on(RoomEvent.Disconnected, () => {
    media.replaceChildren();
    onDisconnect();
  });
  try {
    await room.connect(grant.url, grant.token, { autoSubscribe: false });
    for (const participant of room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) subscribe(publication);
    }
    await room.startAudio();
    await room.localParticipant.setMicrophoneEnabled(true);
    if (!grant.audioOnly) {
      await room.localParticipant.setCameraEnabled(true, { resolution: {
        width: constraints.maxVideoWidth,
        height: constraints.maxVideoHeight,
        frameRate: constraints.maxVideoFps,
      } });
    }
  } catch (error) {
    await room.disconnect();
    throw error;
  }
  return {
    mount: (container) => { container.append(media); },
    setMicMuted: async (muted) => { await room.localParticipant.setMicrophoneEnabled(!muted); },
    setSeatMuted: (seat, muted) => {
      if (muted) mutedSeats.add(seat);
      else mutedSeats.delete(seat);
      for (const element of media.querySelectorAll<HTMLAudioElement>("audio")) {
        if (element.dataset["seat"] === String(seat)) element.muted = muted;
      }
    },
    disconnect: () => room.disconnect(),
  };
}
