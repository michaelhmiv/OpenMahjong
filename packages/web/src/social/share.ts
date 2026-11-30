/**
 * Native share sheet helper (#118):
 * 1. `@capacitor/share` plugin when running in iOS/Android Capacitor shells
 * 2. `navigator.share` on mobile web / browsers supporting Web Share API
 * 3. `navigator.clipboard.writeText` fallback on desktop browsers
 */

export interface SharePayload {
  title?: string;
  text?: string;
  url?: string;
  dialogTitle?: string;
}

export type ShareMethod = "capacitor" | "web-share" | "clipboard" | "unsupported";

export interface ShareResult {
  shared: boolean;
  method: ShareMethod;
  cancelled?: boolean;
}

export interface CapacitorSharePlugin {
  share(options: {
    title?: string;
    text?: string;
    url?: string;
    dialogTitle?: string;
  }): Promise<unknown>;
}

export interface ShareEnvironment {
  capacitorShare?: CapacitorSharePlugin | null;
  webShare?: ((data: ShareData) => Promise<void>) | null;
  writeClipboard?: ((text: string) => Promise<void>) | null;
}

function defaultEnv(): ShareEnvironment {
  const cap =
    typeof window !== "undefined"
      ? (
          window as unknown as {
            Capacitor?: { Plugins?: { Share?: CapacitorSharePlugin } };
          }
        ).Capacitor?.Plugins?.Share ?? null
      : null;

  const nav = typeof navigator !== "undefined" ? navigator : null;
  const webShare =
    nav && typeof nav.share === "function"
      ? (data: ShareData) => nav.share(data)
      : null;
  const writeClipboard =
    nav?.clipboard && typeof nav.clipboard.writeText === "function"
      ? (text: string) => nav.clipboard.writeText(text)
      : null;

  return { capacitorShare: cap, webShare, writeClipboard };
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === "AbortError" || /cancel/i.test(err.message))
  );
}

/** Shares a room invite or winning-hand link using the best available platform sheet. */
export async function shareContent(
  payload: SharePayload,
  env: ShareEnvironment = defaultEnv(),
): Promise<ShareResult> {
  if (env.capacitorShare) {
    try {
      await env.capacitorShare.share(payload);
      return { shared: true, method: "capacitor" };
    } catch (err) {
      if (isAbortError(err)) {
        return { shared: false, method: "capacitor", cancelled: true };
      }
    }
  }

  if (env.webShare) {
    try {
      const data: ShareData = {};
      if (payload.title !== undefined) data.title = payload.title;
      if (payload.text !== undefined) data.text = payload.text;
      if (payload.url !== undefined) data.url = payload.url;
      await env.webShare(data);
      return { shared: true, method: "web-share" };
    } catch (err) {
      if (isAbortError(err)) {
        return { shared: false, method: "web-share", cancelled: true };
      }
    }
  }

  const fallbackText = [payload.text, payload.url].filter(Boolean).join(" ").trim();
  if (env.writeClipboard && fallbackText) {
    try {
      await env.writeClipboard(fallbackText);
      return { shared: true, method: "clipboard" };
    } catch {
      return { shared: false, method: "clipboard" };
    }
  }

  return { shared: false, method: "unsupported" };
}
