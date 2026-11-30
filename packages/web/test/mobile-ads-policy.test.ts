// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADMOB_CONFIG,
  isDemoTestBuild,
  mobileAdsConfigured,
  mobileBannerSlotEl,
  shouldShowMobileBanner,
} from "../src/mobile-ads.js";
import { App } from "../src/app.js";

/**
 * Mobile AdMob policy (iOS step 5, Munch's mobile-ads-policy.test.ts
 * pattern): the banner ships DARK and non-personalized ONLY, and
 * every load-bearing pin — the empty config, the "npa" extra, the
 * receipt-gated identifiers, the SPM/plist wiring — fails CI if it
 * ever regresses.
 */

const WEB = "packages/web";

function readRepoFile(rel: string): string {
  return readFileSync(resolve(process.cwd(), `${WEB}/${rel}`), "utf8");
}

const FILLED = { appId: "ca-app-pub-0000000000000000~0000000000", bannerUnitId: "1234567890" };

describe("dark config — the only product switch ships empty", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("the shipped config is empty, so the slot does not exist", () => {
    expect(ADMOB_CONFIG).toEqual({ appId: "", bannerUnitId: "" });
    expect(mobileAdsConfigured()).toBe(false);
    expect(mobileBannerSlotEl()).toBeNull();
  });

  it("either id alone is not enough", () => {
    expect(mobileAdsConfigured({ appId: FILLED.appId, bannerUnitId: "" })).toBe(false);
    expect(mobileAdsConfigured({ appId: "", bannerUnitId: FILLED.bannerUnitId })).toBe(false);
    expect(mobileBannerSlotEl({ appId: FILLED.appId, bannerUnitId: "" })).toBeNull();
  });

  it("with both ids, builds the approved slot grammar", () => {
    const el = mobileBannerSlotEl(FILLED);
    expect(el).not.toBeNull();
    expect(el!.className).toBe("nadslot");
    expect(el!.getAttribute("aria-label")).toBe("Advertisement");
    expect(el!.querySelector(".nadlab")?.textContent).toBe("AD");
    const creative = el!.querySelector(".nadcreative") as HTMLElement | null;
    expect(creative).not.toBeNull();
  });
});

describe("placement policy — Play root, packaged shell, configured", () => {
  const base = { config: FILLED, nativeShell: true, onPlayRoot: true };

  it("shows only when all three hold", () => {
    expect(shouldShowMobileBanner(base)).toBe(true);
    expect(shouldShowMobileBanner({ ...base, config: ADMOB_CONFIG })).toBe(false);
    expect(shouldShowMobileBanner({ ...base, nativeShell: false })).toBe(false);
    expect(shouldShowMobileBanner({ ...base, onPlayRoot: false })).toBe(false);
  });

  it("the demo flag is unset in shipped bundles", () => {
    expect(isDemoTestBuild(window)).toBe(false);
  });
});

describe("shell mount (dark)", () => {
  let root: HTMLElement;

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
    root = document.createElement("div");
    document.body.append(root);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function settle(): Promise<void> {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  }

  it("renders no banner element and reserves no space on any screen", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    new App(root);
    await settle();
    expect(root.querySelector(".nadslot")).toBeNull();
    expect(root.querySelector(".nadcreative")).toBeNull();
    // The tab bar is still the stage's last element — nothing was
    // inserted before it.
    const stage = root.querySelector("#stage")!;
    expect(stage.lastElementChild?.classList.contains("tabbar")).toBe(true);
    // Other roots are equally clean.
    root.querySelector<HTMLButtonElement>('.tabbtn[data-tab="learn"]')?.click();
    await settle();
    expect(root.querySelector(".nadslot")).toBeNull();
  });

  it("app.ts mounts the slot as a stage sibling directly before nav.tabbar", () => {
    const src = readRepoFile("src/app.ts");
    expect(src).toContain("this.stage.insertBefore(this.adBannerSlot, this.tabbar)");
    expect(src).toContain('syncMobileBanner({ slot: this.adBannerSlot, onPlayRoot: name === "home" })');
  });
});

describe("native plugin — bridge surface and fail-closed defaults", () => {
  const source = readRepoFile("mobile/ios/OpenMahjongAdsPlugin.swift");

  it("exposes the OpenMahjongAds bridge with the Munch-shaped contract", () => {
    expect(source).toContain("@objc(OpenMahjongAdsPlugin)");
    expect(source).toContain("CAPPlugin, CAPBridgedPlugin");
    expect(source).toContain('public let jsName = "OpenMahjongAds"');
    expect(source).toContain('CAPPluginMethod(name: "setBannerVisible"');
    expect(source).toContain('CAPPluginMethod(name: "showPrivacyOptions"');
    expect(source).toContain('call.getBool("visible", false)');
    expect(source).toContain('call.getBool("adFree", true)');
    expect(source).toContain('call.getBool("adsEnabled", false)');
    expect(source).toContain("ad_privacy_options_unavailable");
    expect(source).toContain('call.getObject("slotRect")');
  });

  it("is registered in the bridge view controller", () => {
    const bridge = readRepoFile("mobile/ios/OpenMahjongBridgeViewController.swift");
    expect(bridge).toContain("registerPluginInstance(OpenMahjongAdsPlugin())");
  });

  it("the committed ios/ copy is the canonical mobile/ios/ source", () => {
    const committed = readRepoFile("ios/App/App/OpenMahjongAdsPlugin.swift");
    expect(committed).toBe(source);
  });
});

describe("inert at load — the dark law at the native layer", () => {
  const source = readRepoFile("mobile/ios/OpenMahjongAdsPlugin.swift");

  it("load() fires no consent refresh, no SDK start, no network activity", () => {
    const loadStart = source.indexOf("override public func load()");
    const loadEnd = source.indexOf("startConsentRefreshIfNeeded", loadStart);
    expect(loadStart).toBeGreaterThan(-1);
    expect(loadEnd).toBeGreaterThan(loadStart);
    const loadBody = source.slice(loadStart, loadEnd);
    expect(loadBody).not.toContain("ConsentInformation");
    expect(loadBody).not.toContain("requestConsentInfoUpdate");
    expect(loadBody).not.toContain("MobileAds.shared");
    expect(loadBody).not.toContain("ATTrackingManager");
  });

  it("the consent refresh starts lazily at the first genuine banner request", () => {
    expect(source).toContain("private func startConsentRefreshIfNeeded()");
    expect(source).toContain("guard !consentRefreshStarted");
    const callStart = source.indexOf("func setBannerVisible");
    const callEnd = source.indexOf("func showPrivacyOptions", callStart);
    expect(callStart).toBeGreaterThan(-1);
    expect(callEnd).toBeGreaterThan(callStart);
    expect(source.slice(callStart, callEnd)).toContain("startConsentRefreshIfNeeded()");
  });
});

describe("ad request privacy (settled decision: non-personalized only)", () => {
  const source = readRepoFile("mobile/ios/OpenMahjongAdsPlugin.swift");

  it("every request carries the non-personalized extra", () => {
    expect(source).toContain('extras.additionalParameters = ["npa": "1"]');
    expect(source).toContain("request.register(extras)");
    expect(source).toContain("bannerView?.load(request)");
    // No bare request may ever reach the banner view.
    expect(source).not.toContain(".load(Request())");
  });

  it("UMP consent and the ATT prompt both precede any ad load", () => {
    expect(source).toContain("requestConsentInfoUpdate");
    expect(source).toContain("loadAndPresentIfRequired");
    expect(source).toContain("ConsentInformation.shared.canRequestAds");
    expect(source).toContain("ATTrackingManager.requestTrackingAuthorization");
    expect(source).toContain("MobileAds.shared.start");
    expect(source.indexOf("requestConsentInfoUpdate")).toBeLessThan(
      source.indexOf("MobileAds.shared.start"),
    );
    expect(source.indexOf("requestTrackingAuthorization")).toBeLessThan(
      source.indexOf("MobileAds.shared.start"),
    );
  });

  it("agrees with the published privacy page", () => {
    const privacy = readRepoFile("public/privacy/index.html");
    expect(privacy).toContain("non-personalized");
    expect(source).toContain('["npa": "1"]');
  });
});

describe("identifiers — receipt-gated, test in non-store, dark in store", () => {
  const source = readRepoFile("mobile/ios/OpenMahjongAdsPlugin.swift");

  it("unit selection keys off the App Store receipt", () => {
    expect(source).toContain("#if DEBUG");
    expect(source).toContain("appStoreReceiptURL");
    expect(source).toContain('"sandboxReceipt"');
    // Google's official iOS test banner unit for dev/TestFlight.
    expect(source).toContain("ca-app-pub-3940256099942544/2934735716");
    expect(source).toContain("? OpenMahjongAdsPlugin.testBannerAdUnitID");
    // No real unit exists yet: the store unit is empty and an empty
    // resolved unit fails closed instead of loading.
    expect(source).toContain('private static let storeBannerAdUnitID = ""');
    expect(source).toContain("guard !unitID.isEmpty");
  });

  it("the app ID is the sample placeholder until the post-listing link", () => {
    expect(source).toContain('private static let storeAppID = ""');
    expect(source).toContain("ca-app-pub-3940256099942544~1458002511");
    // Store builds never initialize against the placeholder.
    expect(source).toContain("appIDGateOpen");
    expect(source).toContain("bannerRequested = visible && appIDGateOpen");
  });

  it("Info.plist carries the sample app ID, the ATT string, and SKAdNetwork items", () => {
    const plist = readRepoFile("ios/App/App/Info.plist");
    expect(plist).toContain("<key>GADApplicationIdentifier</key>");
    expect(plist).toContain("<string>ca-app-pub-3940256099942544~1458002511</string>");
    expect(plist).toContain("<key>NSUserTrackingUsageDescription</key>");
    expect(plist).toContain("only requests non-personalized ads");
    expect(plist).toContain("<key>SKAdNetworkItems</key>");
    expect(plist).toContain("cstr6suwn9.skadnetwork");
    expect(plist.split(".skadnetwork").length - 1).toBeGreaterThanOrEqual(50);
    // No invented real Open Mahjong AdMob app ID anywhere in the plist.
    expect(plist).not.toContain("ca-app-pub-2708638041809482~");
  });

  it("the demo override is non-store only and never widens unit selection", () => {
    expect(source).toContain('call.getBool("demoTestAds", false)');
    expect(source).toContain("let demoActive = demoTestAds && isNonStoreDistribution");
    expect(source).not.toContain("demoActive ? OpenMahjongAdsPlugin.store");
  });
});

describe("project + configure wiring", () => {
  it("the Xcode project links Google Mobile Ads + UMP via SPM and compiles the plugin", () => {
    const project = readRepoFile("ios/App/App.xcodeproj/project.pbxproj");
    expect(project).toContain("OpenMahjongAdsPlugin.swift");
    expect(project).toContain(
      "https://github.com/googleads/swift-package-manager-google-mobile-ads.git",
    );
    expect(project).toContain(
      "https://github.com/googleads/swift-package-manager-google-user-messaging-platform.git",
    );
    expect(project).toContain("productName = GoogleMobileAds;");
    expect(project).toContain("productName = GoogleUserMessagingPlatform;");
    expect(project).toContain("version = 13.11.0;");
  });

  it("the configure script copies the plugin and greps the pins", () => {
    const configure = readRepoFile("scripts/configure-mobile-ios.mjs");
    expect(configure).toContain('"OpenMahjongAdsPlugin.swift"');
    expect(configure).toContain('extras.additionalParameters = ["npa": "1"]');
    expect(configure).toContain("ca-app-pub-3940256099942544~1458002511");
  });
});
