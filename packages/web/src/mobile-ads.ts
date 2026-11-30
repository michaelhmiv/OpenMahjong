/**
 * Mobile (AdMob) banner — iOS program step 5, shipped DARK.
 *
 * The packaged-app counterpart of the AdSense slot in ads.ts: one
 * config constant gates everything, on the same pattern. The shipped
 * config is empty, so the packaged app renders exactly the pre-ads
 * shell — buildShell() gets NO banner element, reserves NO space,
 * and the Play screen layout is pixel-identical to the web.
 *
 * When configured (a later, deliberate step — only after the App
 * Store listing is public, the app is linked in AdMob, and Michael
 * gives the go-live word), the banner mount is a sibling element in
 * the stage directly before nav.tabbar, visible only while the Play
 * (home) root is showing, and the first-party native plugin
 * (mobile/ios/OpenMahjongAdsPlugin.swift) glues the native banner to
 * the slot rect this layer forwards. The slot follows the ads.ts
 * ad-block grammar: an "AD" disclosure label over a fixed 320x50
 * creative; the slot can never grow.
 *
 * Ads are non-personalized only (settled decision): the native
 * plugin sends the "npa": "1" extra on every request, pinned by
 * test/mobile-ads-policy.test.ts. On the web (not the packaged
 * shell) every export here is inert, exactly like native-auth.ts.
 */

import { Capacitor, registerPlugin } from "@capacitor/core";
import { isNativeShell } from "./native-auth.js";

// -- Config: the only product switch ------------------------------------

export interface AdmobConfig {
  /** AdMob app id, e.g. "ca-app-pub-…~…". Empty = dark. */
  readonly appId: string;
  /** Banner ad unit id for the Play-screen banner. Empty = dark. */
  readonly bannerUnitId: string;
}

/**
 * The single gate for the mobile banner. Empty = dark (no slot, no
 * element, no reserved space). Go-live fills BOTH fields in one
 * deliberate change, after the AdMob app link exists (the app is
 * linked only once the App Store listing is public) and Michael
 * gives the word. The native plugin independently receipt-gates its
 * unit/app-ID selection, so even a filled config can never serve
 * real ads in DEBUG or TestFlight builds.
 */
export const ADMOB_CONFIG: AdmobConfig = {
  appId: "",
  bannerUnitId: "",
};

export function mobileAdsConfigured(config: AdmobConfig = ADMOB_CONFIG): boolean {
  return config.appId.trim() !== "" && config.bannerUnitId.trim() !== "";
}

// -- Placement policy ------------------------------------------------------

export interface MobileBannerState {
  readonly config: AdmobConfig;
  readonly nativeShell: boolean;
  /** True only while the Play (home) root is the showing screen. */
  readonly onPlayRoot: boolean;
}

/** The banner may exist only in the packaged shell, only when
 *  configured, and only on the Play root. Everything else is dark. */
export function shouldShowMobileBanner(state: MobileBannerState): boolean {
  return state.nativeShell && state.onPlayRoot && mobileAdsConfigured(state.config);
}

// -- Native bridge contract (mirrors OpenMahjongAdsPlugin.swift) ----------

export interface SlotRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface BannerVisibleOptions {
  readonly visible: boolean;
  /** Open Mahjong has no ad-free tier; forwarded for contract parity
   *  with the Munch plugin shape. Always false from this layer. */
  readonly adFree: boolean;
  readonly adsEnabled: boolean;
  readonly demoTestAds: boolean;
  readonly slotRect: SlotRect | null;
}

export interface OpenMahjongAdsPlugin {
  setBannerVisible(options: BannerVisibleOptions): Promise<void>;
  showPrivacyOptions(): Promise<{ available: boolean }>;
}

const OpenMahjongAds = registerPlugin<OpenMahjongAdsPlugin>("OpenMahjongAds");

type DemoWindow = Window & { __OPENMAHJONG_ADS_DEMO_TEST_BUILD__?: unknown };

/**
 * Demo builds (brief step 4: the dispatch-flagged TestFlight proof)
 * bake `window.__OPENMAHJONG_ADS_DEMO_TEST_BUILD__ = true` into the
 * packaged bundle; every shipped bundle leaves it unset. The native
 * plugin honors the flag only in non-store distributions and only
 * with Google's test unit, so a demo build can never serve real ads.
 */
export function isDemoTestBuild(win: Window = window): boolean {
  return (win as DemoWindow).__OPENMAHJONG_ADS_DEMO_TEST_BUILD__ === true;
}

// -- Slot element ------------------------------------------------------------

/**
 * Build the banner slot element, or null while unconfigured — the
 * dark guarantee: with the shipped config, buildShell() inserts
 * nothing and reserves nothing. The element carries the "AD"
 * disclosure label and the fixed creative box the native banner is
 * glued to; its rect is what syncMobileBanner() forwards.
 */
export function mobileBannerSlotEl(
  config: AdmobConfig = ADMOB_CONFIG,
  doc: Document = document,
): HTMLElement | null {
  if (!mobileAdsConfigured(config)) return null;

  const slot = doc.createElement("div");
  slot.className = "nadslot";
  slot.setAttribute("role", "complementary");
  slot.setAttribute("aria-label", "Advertisement");

  const label = doc.createElement("div");
  label.className = "nadlab";
  label.textContent = "AD";
  slot.append(label);

  const creative = doc.createElement("div");
  creative.className = "nadcreative";
  slot.append(creative);
  return slot;
}

/** The creative box's viewport rect, in CSS pixels — the rect the
 *  native banner is glued to. Null when there is no slot to measure. */
export function measureSlotRect(slot: HTMLElement | null): SlotRect | null {
  const creative = slot?.querySelector(".nadcreative") ?? slot;
  if (!creative) return null;
  const r = creative.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

// -- Placement sync ------------------------------------------------------------

/**
 * Forward the current placement state to the native plugin. No-ops
 * outside the packaged shell, and — while the config is dark — the
 * only call ever made is the fail-closed hide (visible: false,
 * adsEnabled: false), so the plugin can never load anything.
 */
export async function syncMobileBanner(args: {
  readonly slot: HTMLElement | null;
  readonly onPlayRoot: boolean;
  readonly config?: AdmobConfig;
  readonly win?: Window;
}): Promise<void> {
  if (!isNativeShell()) return;
  const config = args.config ?? ADMOB_CONFIG;
  const visible = shouldShowMobileBanner({
    config,
    nativeShell: true,
    onPlayRoot: args.onPlayRoot,
  });
  try {
    await OpenMahjongAds.setBannerVisible({
      visible,
      adFree: false,
      adsEnabled: mobileAdsConfigured(config),
      demoTestAds: isDemoTestBuild(args.win ?? window),
      slotRect: visible ? measureSlotRect(args.slot) : null,
    });
  } catch {
    // A missing/failed ads plugin must never break navigation; the
    // native side fails closed (no request without a sync).
  }
}

/** Surface the UMP privacy-options form (Settings entry point for a
 *  later go-live step). Resolves false when unavailable. */
export async function showAdsPrivacyOptions(): Promise<boolean> {
  if (!isNativeShell()) return false;
  try {
    const { available } = await OpenMahjongAds.showPrivacyOptions();
    return available;
  } catch {
    return false;
  }
}
