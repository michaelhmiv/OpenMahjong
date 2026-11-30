import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ORIENTATION_MODE,
  ORIENTATION_MODES,
  applyOrientationLock,
  normalizeOrientationMode,
  triggerHaptic,
} from "../src/native-ux.js";

describe("native UX controls (#120)", () => {
  it("normalizes orientation modes safely", () => {
    expect(DEFAULT_ORIENTATION_MODE).toBe("auto");
    expect(normalizeOrientationMode(undefined)).toBe("auto");
    expect(normalizeOrientationMode("upside-down")).toBe("auto");
    for (const mode of ORIENTATION_MODES) {
      expect(normalizeOrientationMode(mode)).toBe(mode);
    }
  });

  it("delegates orientation lock to the native plugin inside Capacitor", async () => {
    const lock = vi.fn().mockResolvedValue(undefined);
    const unlock = vi.fn().mockResolvedValue(undefined);
    const deps = { isNative: () => true, orientationPlugin: { lock, unlock } };

    expect(await applyOrientationLock("portrait", deps)).toBe(true);
    expect(lock).toHaveBeenCalledWith({ orientation: "portrait" });

    expect(await applyOrientationLock("landscape", deps)).toBe(true);
    expect(lock).toHaveBeenCalledWith({ orientation: "landscape" });

    expect(await applyOrientationLock("auto", deps)).toBe(true);
    expect(unlock).toHaveBeenCalledTimes(1);
  });

  it("falls back to web Screen Orientation API and swallows rejections", async () => {
    const lock = vi.fn().mockRejectedValue(new Error("not fullscreen"));
    const unlock = vi.fn();
    const deps = { isNative: () => false, webScreenOrientation: { lock, unlock } };

    expect(await applyOrientationLock("landscape", deps)).toBe(false);
    expect(await applyOrientationLock("auto", deps)).toBe(true);
    expect(unlock).toHaveBeenCalledTimes(1);
  });

  it("triggers native haptics for all interaction kinds and respects disabled toggle", async () => {
    const impact = vi.fn().mockResolvedValue(undefined);
    const notification = vi.fn().mockResolvedValue(undefined);
    const deps = { isNative: () => true, hapticsPlugin: { impact, notification } };

    expect(await triggerHaptic("select", false, deps)).toBe(false);
    expect(impact).not.toHaveBeenCalled();

    expect(await triggerHaptic("select", true, deps)).toBe(true);
    expect(impact).toHaveBeenLastCalledWith({ style: "LIGHT" });

    expect(await triggerHaptic("call", true, deps)).toBe(true);
    expect(impact).toHaveBeenLastCalledWith({ style: "MEDIUM" });

    expect(await triggerHaptic("win", true, deps)).toBe(true);
    expect(notification).toHaveBeenLastCalledWith({ type: "SUCCESS" });

    expect(await triggerHaptic("error", true, deps)).toBe(true);
    expect(notification).toHaveBeenLastCalledWith({ type: "ERROR" });
  });

  it("falls back to navigator.vibrate on web when available", async () => {
    const webVibrate = vi.fn().mockReturnValue(true);
    const deps = { isNative: () => false, webVibrate };

    expect(await triggerHaptic("discard", true, deps)).toBe(true);
    expect(webVibrate).toHaveBeenCalledWith(12);
    expect(await triggerHaptic("win", true, deps)).toBe(true);
    expect(webVibrate).toHaveBeenCalledWith([20, 40, 20, 40, 35]);
  });
});
