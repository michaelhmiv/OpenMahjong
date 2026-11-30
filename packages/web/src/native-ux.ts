/**
 * Native UX controls bridge (#120): in-app screen orientation lock
 * (Auto / Portrait / Landscape) and haptic feedback on tile interactions.
 *
 * Follows the same pattern as `native-auth.ts`: inside a packaged
 * Capacitor shell (iOS or Android), delegates to Capacitor's native
 * ScreenOrientation and Haptics plugins; on the web / PWA, falls back
 * gracefully to the Screen Orientation API and `navigator.vibrate`
 * without ever throwing on unsupported browsers.
 */

import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";
import { ScreenOrientation } from "@capacitor/screen-orientation";
import { isNativeShell } from "./native-auth.js";

export const ORIENTATION_MODES = ["auto", "portrait", "landscape"] as const;
export type OrientationLockMode = (typeof ORIENTATION_MODES)[number];
export const DEFAULT_ORIENTATION_MODE: OrientationLockMode = "auto";

export type HapticKind = "select" | "discard" | "call" | "win" | "error";

export interface ScreenOrientationPlugin {
  lock(options: { orientation: "portrait" | "landscape" }): Promise<void>;
  unlock(): Promise<void>;
}

export interface HapticsPlugin {
  impact(options: { style: "LIGHT" | "MEDIUM" | "HEAVY" }): Promise<void>;
  notification(options: { type: "SUCCESS" | "WARNING" | "ERROR" }): Promise<void>;
}

const impactStyles = { LIGHT: ImpactStyle.Light, MEDIUM: ImpactStyle.Medium, HEAVY: ImpactStyle.Heavy };
const notificationTypes = {
  SUCCESS: NotificationType.Success,
  WARNING: NotificationType.Warning,
  ERROR: NotificationType.Error,
};
const nativeHaptics: HapticsPlugin = {
  impact: ({ style }) => Haptics.impact({ style: impactStyles[style] }),
  notification: ({ type }) => Haptics.notification({ type: notificationTypes[type] }),
};

export function normalizeOrientationMode(value: unknown): OrientationLockMode {
  return typeof value === "string" &&
    (ORIENTATION_MODES as readonly string[]).includes(value)
    ? (value as OrientationLockMode)
    : DEFAULT_ORIENTATION_MODE;
}

const WEB_VIBRATE_PATTERNS: Readonly<Record<HapticKind, number | number[]>> = {
  select: 8,
  discard: 12,
  call: [15, 30, 15],
  win: [20, 40, 20, 40, 35],
  error: [30, 30, 30],
};

export interface NativeUxDeps {
  readonly isNative?: () => boolean;
  readonly orientationPlugin?: ScreenOrientationPlugin;
  readonly hapticsPlugin?: HapticsPlugin;
  readonly webScreenOrientation?: {
    lock?: (orientation: string) => Promise<void>;
    unlock?: () => void;
  };
  readonly webVibrate?: (pattern: number | number[]) => boolean;
}

/**
 * Apply the user's preferred screen orientation lock. Returns true if an
 * underlying native or browser API handled the request, false otherwise.
 */
export async function applyOrientationLock(
  mode: OrientationLockMode,
  deps: NativeUxDeps = {},
): Promise<boolean> {
  const native = (deps.isNative ?? isNativeShell)();
  if (native) {
    const plugin = deps.orientationPlugin ?? ScreenOrientation;
    try {
      if (mode === "auto") {
        await plugin.unlock();
      } else {
        await plugin.lock({ orientation: mode });
      }
      return true;
    } catch {
      return false;
    }
  }

  const webOrientation =
    deps.webScreenOrientation ??
    (typeof screen !== "undefined"
      ? (screen.orientation as unknown as NativeUxDeps["webScreenOrientation"])
      : undefined);
  if (!webOrientation) return false;
  try {
    if (mode === "auto") {
      if (typeof webOrientation.unlock === "function") {
        webOrientation.unlock();
        return true;
      }
      return false;
    }
    if (typeof webOrientation.lock === "function") {
      await webOrientation.lock(mode);
      return true;
    }
  } catch {
    // Browsers frequently reject orientation.lock outside fullscreen/PWA.
  }
  return false;
}

/**
 * Trigger tactile haptic feedback for tile interactions when enabled.
 * Silent no-op when disabled or unsupported.
 */
export async function triggerHaptic(
  kind: HapticKind,
  enabled = true,
  deps: NativeUxDeps = {},
): Promise<boolean> {
  if (!enabled) return false;
  const native = (deps.isNative ?? isNativeShell)();
  if (native) {
    const plugin = deps.hapticsPlugin ?? nativeHaptics;
    try {
      switch (kind) {
        case "select":
        case "discard":
          await plugin.impact({ style: "LIGHT" });
          return true;
        case "call":
          await plugin.impact({ style: "MEDIUM" });
          return true;
        case "win":
          await plugin.notification({ type: "SUCCESS" });
          return true;
        case "error":
          await plugin.notification({ type: "ERROR" });
          return true;
      }
    } catch {
      return false;
    }
  }

  const vibrate =
    deps.webVibrate ??
    (typeof navigator !== "undefined" && typeof navigator.vibrate === "function"
      ? (pattern: number | number[]) => navigator.vibrate(pattern)
      : undefined);
  if (!vibrate) return false;
  try {
    return Boolean(vibrate(WEB_VIBRATE_PATTERNS[kind]));
  } catch {
    return false;
  }
}
