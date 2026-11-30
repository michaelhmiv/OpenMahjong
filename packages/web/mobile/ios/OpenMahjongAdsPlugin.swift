import AppTrackingTransparency
import Capacitor
import GoogleMobileAds
import UIKit
import UserMessagingPlatform

/// OpenMahjongAds — first-party AdMob plugin (iOS program step 5,
/// brief-ios-v1 program step 4), on the Munch MunchAdsPlugin pattern.
///
/// JS bridge surface (called through src/mobile-ads.ts):
/// setBannerVisible({visible, adFree, adsEnabled, demoTestAds,
/// slotRect}) and showPrivacyOptions(). The web layer owns placement:
/// it forwards the banner slot's viewport rect as slotRect with every
/// sync, and ADMOB_CONFIG in src/mobile-ads.ts is the only product
/// switch — it ships EMPTY, so no shipping build ever requests a
/// banner and this plugin stays inert.
///
/// Ads are NON-PERSONALIZED ONLY (settled decision, brief open
/// decision 1; the published privacy page promises the same): every
/// request carries the "npa" = "1" extra, pinned by
/// test/mobile-ads-policy.test.ts and grepped by
/// scripts/configure-mobile-ios.mjs.
///
/// Distribution decides the identifiers, and both are receipt-gated:
/// - Ad unit: DEBUG builds and TestFlight (sandbox) receipts ALWAYS
///   use Google's official TEST banner unit, so real ads can never
///   serve in TestFlight. Only a production App Store receipt selects
///   the store unit — which is EMPTY in this PR: the real unit is
///   created only after the App Store listing is public and the app
///   is linked in AdMob (brief step 5), so a store build currently
///   fails closed and loads nothing.
/// - App ID: Info.plist's GADApplicationIdentifier is Google's
///   official SAMPLE app ID (placeholder, marked there) because no
///   real Open Mahjong AdMob app exists yet. In store distribution
///   the plugin refuses to initialize the SDK at all until
///   storeAppID below is filled in alongside the plist value.
@objc(OpenMahjongAdsPlugin)
public class OpenMahjongAdsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OpenMahjongAdsPlugin"
    public let jsName = "OpenMahjongAds"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setBannerVisible", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showPrivacyOptions", returnType: CAPPluginReturnPromise),
    ]

    /// Real store unit — EMPTY until the AdMob app link + unit exist
    /// (post-listing step). An empty resolved unit fails closed.
    private static let storeBannerAdUnitID = ""
    /// Google's official iOS test banner unit — dev and TestFlight.
    private static let testBannerAdUnitID = "ca-app-pub-3940256099942544/2934735716"

    /// Real AdMob app ID — EMPTY until the app is linked in AdMob
    /// after the App Store listing is public. While empty, store
    /// builds never initialize the SDK (see appIDGateOpen).
    private static let storeAppID = ""
    /// Google's official sample app ID — the placeholder that
    /// Info.plist carries as GADApplicationIdentifier in this PR.
    private static let sampleAppID = "ca-app-pub-3940256099942544~1458002511"

    private var bannerView: BannerView?
    /// The web layer measures the banner slot's viewport rect in CSS
    /// pixels — points, in WKWebView terms — and forwards it as
    /// slotRect with every placement sync. The banner is glued to
    /// exactly that rect; it is never bottom-anchored. Until the
    /// first rect arrives the banner is held back entirely.
    private var slotRect: CGRect?
    private var bannerRequested = false
    private var consentRefreshStarted = false
    private var consentRefreshComplete = false
    private var consentFormActive = false
    private var adsInitialized = false

    /// TestFlight installs carry a sandbox receipt; App Store installs
    /// carry a production receipt ("receipt"). DEBUG covers dev/simulator.
    private var isNonStoreDistribution: Bool {
        #if DEBUG
            return true
        #else
            guard let receiptURL = Bundle.main.appStoreReceiptURL else {
                return false
            }
            return receiptURL.lastPathComponent == "sandboxReceipt"
        #endif
    }

    /// The app ID this distribution may initialize the SDK with:
    /// non-store builds use the sample ID (test ads only); a store
    /// build uses the real app ID once it exists.
    private var adMobAppID: String {
        return isNonStoreDistribution
            ? OpenMahjongAdsPlugin.sampleAppID
            : OpenMahjongAdsPlugin.storeAppID
    }

    /// Store distribution stays dark until the real AdMob app ID is
    /// wired in: the plist still carries the sample placeholder, and
    /// initializing a production build against it would be wrong.
    private var appIDGateOpen: Bool {
        return !adMobAppID.isEmpty
    }

    private var bannerAdUnitID: String {
        return isNonStoreDistribution
            ? OpenMahjongAdsPlugin.testBannerAdUnitID
            : OpenMahjongAdsPlugin.storeBannerAdUnitID
    }

    /// Deliberately INERT — the dark law at the native layer. While
    /// the shipped config is dark, this plugin does nothing at
    /// launch: no UMP consent refresh, no SDK initialization, no
    /// network activity of any kind (a dark build making consent
    /// calls at launch would contradict the brief's dark posture on
    /// privacy grounds alone). All consent machinery starts lazily
    /// at the first genuine banner request — see
    /// startConsentRefreshIfNeeded, called from setBannerVisible.
    /// A dark build is therefore indistinguishable from a build
    /// without the plugin.
    override public func load() {
    }

    /// One-shot UMP consent refresh, started lazily by the first
    /// setBannerVisible call that genuinely requests a banner. On
    /// completion it re-enters the banner flow if the request is
    /// still live.
    private func startConsentRefreshIfNeeded() {
        guard !consentRefreshStarted else { return }
        consentRefreshStarted = true
        let parameters = RequestParameters()
        ConsentInformation.shared.requestConsentInfoUpdate(with: parameters) {
            [weak self] error in
            guard let self = self else { return }
            self.consentRefreshComplete = true
            guard self.bannerRequested else { return }
            if error == nil {
                DispatchQueue.main.async { self.showConsentThenBanner() }
            } else if ConsentInformation.shared.canRequestAds {
                self.requestTrackingThenInitialize()
            }
        }
    }

    @objc func setBannerVisible(_ call: CAPPluginCall) {
        let visible = call.getBool("visible", false)
        // Fail closed when entitlement state is absent, exactly as
        // the Munch plugin does. Open Mahjong has no ad-free tier, so
        // the web layer forwards adFree = false; the default stays
        // true so a malformed call can never surface a banner.
        let adFree = call.getBool("adFree", true)
        let adsEnabled = call.getBool("adsEnabled", false)
        let demoTestAds = call.getBool("demoTestAds", false)
        // The slot rect rides the same call. A rect-less sync never
        // clears a known rect, but a fresh rect repositions a live
        // banner immediately (see layoutBanner).
        let rectObject = call.getObject("slotRect")
        if let rectObject = rectObject,
            let x = (rectObject["x"] as? NSNumber)?.doubleValue,
            let y = (rectObject["y"] as? NSNumber)?.doubleValue,
            let width = (rectObject["width"] as? NSNumber)?.doubleValue,
            let height = (rectObject["height"] as? NSNumber)?.doubleValue
        {
            slotRect = CGRect(x: x, y: y, width: width, height: height)
        }
        // Demo override (brief step 4): a dispatch-flagged demo build
        // may show the TEST banner even with the product config dark,
        // so placement can be judged on TestFlight. Honored only in
        // non-store distributions — a production App Store receipt
        // closes this gate, and the unit stays the test unit.
        let demoActive = demoTestAds && isNonStoreDistribution
        bannerRequested = visible && appIDGateOpen
            && (demoActive || (adsEnabled && !adFree))
        if !bannerRequested {
            DispatchQueue.main.async { self.hideBanner() }
            call.resolve()
            return
        }
        call.resolve()
        if bannerView != nil {
            DispatchQueue.main.async { self.layoutBanner() }
        }
        if consentRefreshComplete {
            DispatchQueue.main.async { self.showConsentThenBanner() }
        } else {
            // First genuine request: start the consent machinery
            // now (never at load). Its completion handler re-enters
            // the banner flow while the request is live.
            startConsentRefreshIfNeeded()
        }
    }

    @objc func showPrivacyOptions(_ call: CAPPluginCall) {
        guard ConsentInformation.shared.privacyOptionsRequirementStatus == .required,
            let viewController = bridge?.viewController
        else {
            call.reject("ad_privacy_options_unavailable")
            return
        }
        DispatchQueue.main.async {
            // UMP 3.x: the privacy options form is presented by
            // ConsentForm (it was an instance method on
            // ConsentInformation in 2.x).
            ConsentForm.presentPrivacyOptionsForm(from: viewController) {
                [weak self] error in
                guard let self = self else {
                    call.resolve(["available": error == nil])
                    return
                }
                if self.bannerRequested && ConsentInformation.shared.canRequestAds {
                    self.requestTrackingThenInitialize()
                } else if self.bannerRequested {
                    DispatchQueue.main.async { self.hideBanner() }
                }
                call.resolve(["available": error == nil])
            }
        }
    }

    /// UMP form first (when required), then — before any ad load —
    /// the AppTrackingTransparency prompt. Order matches Google's
    /// own consent-manager guidance: gather UMP consent, then ATT,
    /// then ads.
    private func showConsentThenBanner() {
        guard bannerRequested, !consentFormActive,
            let viewController = bridge?.viewController
        else { return }
        consentFormActive = true
        ConsentForm.loadAndPresentIfRequired(from: viewController) { [weak self] _ in
            guard let self = self else { return }
            self.consentFormActive = false
            guard self.bannerRequested else { return }
            if ConsentInformation.shared.canRequestAds {
                self.requestTrackingThenInitialize()
            } else {
                DispatchQueue.main.async { self.hideBanner() }
            }
        }
    }

    private func requestTrackingThenInitialize() {
        DispatchQueue.main.async {
            if ATTrackingManager.trackingAuthorizationStatus == .notDetermined {
                ATTrackingManager.requestTrackingAuthorization { [weak self] _ in
                    DispatchQueue.main.async { self?.initializeAndLoadBanner() }
                }
            } else {
                self.initializeAndLoadBanner()
            }
        }
    }

    private func initializeAndLoadBanner() {
        DispatchQueue.main.async {
            guard self.bannerRequested, ConsentInformation.shared.canRequestAds else {
                self.hideBanner()
                return
            }
            if self.adsInitialized {
                self.loadBannerView()
                return
            }
            self.adsInitialized = true
            MobileAds.shared.start { [weak self] _ in
                DispatchQueue.main.async {
                    guard let self = self, self.bannerRequested,
                        ConsentInformation.shared.canRequestAds
                    else { return }
                    self.loadBannerView()
                }
            }
        }
    }

    /// Must run on the main queue.
    private func loadBannerView() {
        guard let viewController = bridge?.viewController,
            bridge?.webView != nil
        else { return }
        // Fail closed on an empty resolved unit: in store
        // distribution the real unit does not exist yet, so no banner
        // is ever created there in this PR.
        let unitID = bannerAdUnitID
        guard !unitID.isEmpty else {
            bannerView?.isHidden = true
            return
        }
        // No slot rect yet: the banner is created only once its home
        // is known — never at a guessed position. A later sync
        // carrying the rect re-enters through setBannerVisible.
        guard slotRect != nil else {
            bannerView?.isHidden = true
            return
        }
        if bannerView == nil {
            let banner = BannerView(adSize: AdSizeBanner)
            banner.adUnitID = unitID
            banner.rootViewController = viewController
            bannerView = banner
            viewController.view.addSubview(banner)
        }
        layoutBanner()
        // Non-personalized ONLY: the "npa" = "1" extra rides every
        // request (settled decision 1; pinned by the policy test).
        let request = Request()
        let extras = Extras()
        extras.additionalParameters = ["npa": "1"]
        request.register(extras)
        bannerView?.load(request)
    }

    /// Glues the banner to the web layer's slot rect: the fixed-size
    /// banner centers inside the slot, offset by the WebView's own
    /// origin in the host view. The banner shows only while the slot
    /// is FULLY inside the WebView viewport — a partially visible
    /// slot hides it rather than letting it paint over app chrome
    /// (above all the bottom navigation).
    private func layoutBanner() {
        guard let bannerView = bannerView,
            let webView = bridge?.webView
        else { return }
        guard let rect = slotRect else {
            bannerView.isHidden = true
            return
        }
        let size = AdSizeBanner.size
        bannerView.frame = CGRect(
            x: webView.frame.minX + rect.minX
                + max(0, (rect.width - size.width) / 2),
            y: webView.frame.minY + rect.minY
                + max(0, (rect.height - size.height) / 2),
            width: size.width,
            height: size.height
        )
        let slotFullyVisible =
            rect.minX >= 0 && rect.minY >= 0
            && rect.maxX <= webView.bounds.width
            && rect.maxY <= webView.bounds.height
        bannerView.isHidden = !slotFullyVisible
    }

    /// Must run on the main queue.
    private func hideBanner() {
        bannerView?.removeFromSuperview()
        bannerView = nil
    }
}
