/**
 * Safe-area viewport measurement (iOS step 2.5).
 *
 * The entry document already declares `viewport-fit=cover`, so in
 * the packaged Capacitor shell (and in mobile Safari) the webview
 * extends under the iOS status bar and home indicator, and the
 * system reports those bands through `env(safe-area-inset-*)`.
 * styles.css puts the insets on #app as padding; this module reads
 * the *computed* padding back — the computed value is where the
 * browser resolves env() to concrete pixels — so the stage fit in
 * app.ts / online.ts can size the stage to the area that is
 * actually clear of the system bands.
 *
 * On a desktop browser the insets are 0 (there is no status bar or
 * home indicator to avoid), the #app padding computes to 0px, and
 * every value here is exactly the pre-fix window.innerHeight — the
 * live web app is unchanged there.
 */
export interface SafeAreaInsets {
  top: number;
  bottom: number;
}

function px(value: string): number {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** The vertical safe-area insets an element carries as computed padding. */
export function safeAreaInsets(el: HTMLElement): SafeAreaInsets {
  const cs = getComputedStyle(el);
  return { top: px(cs.paddingTop), bottom: px(cs.paddingBottom) };
}

/** window.innerHeight minus the element's vertical safe-area insets. */
export function availableViewportHeight(el: HTMLElement): number {
  const { top, bottom } = safeAreaInsets(el);
  return Math.max(0, window.innerHeight - top - bottom);
}
