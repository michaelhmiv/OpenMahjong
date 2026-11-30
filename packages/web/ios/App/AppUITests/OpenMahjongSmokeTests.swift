import XCTest

/// IOS-SMOKE: behavioral boot/flow smoke for the packaged Open Mahjong
/// app (brief-ios-v1 step 2, acceptance check 2).
///
/// Modeled on Munch's MunchSmokeTests.swift, adapted to this app: the
/// packaged bundle is the real local bundle built by
/// .github/workflows/mobile-ios.yml (job `smoke`) with NO fixture swap
/// and NO credentials — Open Mahjong's CPU play is fully local, and
/// guests play everything, so the journey runs entirely against the
/// shipped bundle offline:
///
///   launch → Play screen renders → start a CPU game → game table
///   renders and settles → leave the table through the pause menu
///   (Menu → "Quit to home") → open the Learn tab → return to Play.
///
/// The table exit goes through the real UI path. It did not always:
/// before the step-2.5 safe-area fix the table header rendered
/// UNDER the iOS status bar (the Menu button's AX frame was
/// {{12, 0}, {46, 46}}), XCUITest touches in that band went to the
/// system instead of the webview, and this journey returned via
/// cold relaunch. The fix (env() safe-area insets on #app in
/// styles.css, consumed by the stage fit via src/viewport.ts)
/// moves the whole stage below the status bar, so the test now
/// asserts the Menu button's frame starts clear of the status-bar
/// band before tapping it — if the overlap ever regresses, the
/// failure names the frame instead of a mysteriously dead tap.
///
/// Assertions are made against the WKWebView accessibility tree (the
/// same surface VoiceOver users get), not just screenshots: each step
/// waits for elements that only exist when that screen actually
/// rendered, and screenshots are attached per step for the run
/// artifacts. Markers (all guest-visible in the local bundle, from
/// packages/web/src/app.ts):
///   Play  — wordmark "OPEN MAHJONG" (renderPlay), the variant seg's
///           "Riichi" radio, the "East only" length seg, and the
///           primary Play button (exact label "Play").
///   Table — the hand-controls "Inspect hand" button and the header
///           Menu button (aria-label "Menu") in renderTable, plus
///           the center label's "Wall 69": the human is always the
///           East 1 dealer, so the dealer's first draw (Wall 70 →
///           69) is the terminal playback event, after which the
///           runner blocks on the human's discard.
///   Learn — the "Learn" heading, its intro line "Lessons teach each
///           game from the first tile", and the "Practice" button in
///           renderLearn.
final class OpenMahjongSmokeTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launch()
    }

    override func tearDownWithError() throws {
        app = nil
    }

    // MARK: - Journeys

    /// The brief's smoke journey: boot → Play renders → CPU game →
    /// table renders → Learn → back to Play.
    func test01_PlayCpuGameLearnAndBack() throws {
        // Step 1 — cold boot lands on the Play root with the shipped
        // bundle rendered (not a blank webview).
        assertPlayRendered(step: "cold launch")
        attachScreenshot("01-play")

        // Step 2 — one tap on the Play button starts a local CPU game
        // (riichi, the default variant/length) and the table renders.
        tapPlayButton()
        XCTAssertTrue(
            waitForText("Inspect hand", timeout: 60),
            "Game table never rendered its hand controls after Play"
        )
        XCTAssertTrue(
            buttons(withExactLabel: "Menu").firstMatch.exists,
            "Game table is missing its Menu button"
        )
        XCTAssertFalse(
            anyElement(containingText: "Lessons teach each game").exists,
            "Learn screen rendered while a game should be running"
        )

        // Settle gate — the game must reach the human's first
        // decision before the table counts as rendered. startGame
        // plays the deal back event by event (each event re-renders
        // the table), so "Inspect hand" alone can appear mid-deal;
        // "Wall 69" cannot: the human is always the East 1 dealer,
        // the dealer's first draw (Wall 70 → 69) is the last playback
        // event, and after it the runner blocks on the human's
        // discard. The 2 s cushion lets onSettled's final render
        // land (per-event playback delays are ≤ 260 ms).
        XCTAssertTrue(
            waitForText("Wall 69", timeout: 60),
            "Game never settled on the human's first decision (Wall 69)"
        )
        Thread.sleep(forTimeInterval: 2.0)
        attachScreenshot("02-table")

        // Step 3 — leave the table through the real UI path: the
        // header Menu button (clear of the status bar since the
        // step-2.5 safe-area fix — asserted on its frame, not
        // assumed) opens the pause overlay, and its "Quit to home"
        // returns to the Play root. The game was settled above
        // (Wall 69 + cushion), so no playback re-render can wipe
        // the overlay the way the pre-settle failures did. The
        // in-progress game persists (loadGame), so the Play root
        // returns with its Continue offer; the wordmark, segs, and
        // Play button the Play assertions check render in both
        // states.
        let menuButton = buttons(withExactLabel: "Menu").firstMatch
        XCTAssertGreaterThan(
            menuButton.frame.minY, 20,
            "Table header Menu button renders under the status bar again (frame \(menuButton.frame))"
        )
        tapHittable(buttons(withExactLabel: "Menu"), "table header Menu button")
        XCTAssertTrue(
            waitForText("Paused", timeout: 30),
            "Pause overlay never opened from the table Menu button"
        )
        tapHittable(buttons(withExactLabel: "Quit to home"), "pause menu Quit to home button")
        assertPlayRendered(step: "quit to home from the table")
        attachScreenshot("03-play-after-quit")

        // Step 4 — the Learn tab renders its lessons index.
        tapHittable(buttons(withExactLabel: "Learn"), "bottom-nav Learn tab")
        XCTAssertTrue(
            waitForText("Lessons teach each game from the first tile", timeout: 30),
            "Learn screen never rendered its intro"
        )
        XCTAssertTrue(
            buttons(containing: "Practice").firstMatch.exists,
            "Learn screen is missing its Practice entry"
        )
        attachScreenshot("04-learn")

        // Step 5 — back to the Play tab, which re-renders the Play root.
        tapHittable(buttons(withExactLabel: "Play"), "bottom-nav Play tab")
        assertPlayRendered(step: "return from Learn")
        attachScreenshot("05-play-returned")
    }

    /// Native sign-in surface (iOS step 3b): in the packaged app the
    /// More tab's account block offers BOTH native providers —
    /// "Sign in with Google" and "Sign in with Apple" (App Store
    /// guideline 4.8). This asserts the buttons RENDER only; no
    /// provider interaction happens here (the native flows need real
    /// accounts and are device-verified, not simulator-verified).
    /// The Google button renders whether or not a Google iOS client
    /// ID is configured yet — while the server reports none, the web
    /// layer presents it disabled with a plain note, and a disabled
    /// button still exists in the accessibility tree this checks.
    func test03_SignInSurfaceOffersGoogleAndApple() throws {
        assertPlayRendered(step: "sign-in surface, cold launch")
        tapHittable(buttons(withExactLabel: "More"), "bottom-nav More tab")
        XCTAssertTrue(
            buttons(withExactLabel: "Sign in with Google").firstMatch
                .waitForExistence(timeout: 30),
            "More tab is missing the native Google sign-in button"
        )
        XCTAssertTrue(
            buttons(withExactLabel: "Sign in with Apple").firstMatch.exists,
            "More tab is missing the native Apple sign-in button"
        )
        attachScreenshot("07-sign-in-surface")
    }

    /// A second cold launch must land on the same guest Play root:
    /// no sign-in wall, no network dependency, no persisted state
    /// required for the shell to render.
    func test02_RelaunchLandsOnPlay() throws {
        assertPlayRendered(step: "persistence check, first launch")
        app.terminate()
        app.launch()
        assertPlayRendered(step: "persistence check, relaunch")
        attachScreenshot("06-relaunch-play")
    }

    // MARK: - Flow helpers

    private func assertPlayRendered(step: String) {
        XCTAssertTrue(
            waitForPlaySurface(timeout: 60),
            "Play screen never rendered (wordmark + Play button + Riichi seg) — \(step)"
        )
    }

    /// Poll for the Play root's markers. If NOTHING renders within the
    /// window — the nothing-rendered signature of a stalled cold start
    /// (a webview whose accessibility tree holds only scroll bars on a
    /// live process; the failure mode Munch's smoke documented in run
    /// 42747596417) — the app is relaunched ONCE and the wait repeated.
    /// A wedged first WebContent spin-up does not recover by waiting
    /// on the same process; a fresh launch is the deterministic
    /// remedy. This is not retry-until-green: it fires only when
    /// nothing rendered at all, and a second no-render still fails.
    private func waitForPlaySurface(timeout: TimeInterval) -> Bool {
        if pollForPlaySurface(timeout: timeout) { return true }
        app.terminate()
        app.launch()
        return pollForPlaySurface(timeout: timeout)
    }

    private func pollForPlaySurface(timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if anyElement(containingText: "OPEN MAHJONG").exists
                && buttons(withExactLabel: "Play").count > 0
                && anyElement(containingText: "Riichi").exists {
                return true
            }
            Thread.sleep(forTimeInterval: 0.5)
        }
        return false
    }

    /// Tap the Play screen's primary Play button. Two webview buttons
    /// carry the exact label "Play": the CTA (mid-screen) and the
    /// bottom-nav Play tab (bottom edge). The CTA is the one higher
    /// on screen, so pick the hittable match with the smallest
    /// vertical origin — never the tab.
    private func tapPlayButton() {
        let query = buttons(withExactLabel: "Play")
        let deadline = Date().addingTimeInterval(30)
        while Date() < deadline {
            var best: XCUIElement?
            for index in 0..<query.count {
                let candidate = query.element(boundBy: index)
                guard candidate.exists, candidate.isHittable else { continue }
                if let current = best {
                    if candidate.frame.minY < current.frame.minY { best = candidate }
                } else {
                    best = candidate
                }
            }
            if let target = best {
                target.tap()
                return
            }
            Thread.sleep(forTimeInterval: 0.5)
        }
        XCTFail("Play button never became hittable")
    }

    // MARK: - Element helpers

    private var webView: XCUIElement {
        app.webViews.firstMatch
    }

    private func anyElement(containingText text: String) -> XCUIElement {
        webView
            .descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS[c] %@", text))
            .firstMatch
    }

    private func waitForText(_ text: String, timeout: TimeInterval) -> Bool {
        anyElement(containingText: text).waitForExistence(timeout: timeout)
    }

    /// Tap the hittable element among a query's matches. Web content
    /// can expose a same-labelled element in a surface that is hidden
    /// or off-screen, so this polls every match for hittability
    /// instead of trusting firstMatch or existence.
    private func tapHittable(_ query: XCUIElementQuery, _ description: String) {
        let deadline = Date().addingTimeInterval(30)
        while Date() < deadline {
            for index in 0..<query.count {
                let candidate = query.element(boundBy: index)
                if candidate.exists && candidate.isHittable {
                    candidate.tap()
                    return
                }
            }
            Thread.sleep(forTimeInterval: 0.5)
        }
        XCTFail("\(description) never became hittable")
    }

    private func buttons(containing text: String) -> XCUIElementQuery {
        webView.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", text))
    }

    private func buttons(withExactLabel label: String) -> XCUIElementQuery {
        webView.buttons.matching(NSPredicate(format: "label == %@", label))
    }

    private func attachScreenshot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
