// The number on the app's icon (Badging API). Only an installed app gets one: iPhone and iPad from the
// Home Screen (iOS 16.4+, with notifications allowed), Chrome and Edge on Windows and macOS. Android
// launchers show their own dot while a notification waits. Elsewhere the call is simply not there.
type BadgingNavigator = {
  setAppBadge?: (count?: number) => Promise<void>
  clearAppBadge?: () => Promise<void>
}

/** Shows the count on the app's icon, or clears it at 0. Never fails: a refusal leaves the icon as it was */
export async function showAppBadge(count: number, nav: BadgingNavigator = navigator as BadgingNavigator): Promise<void> {
  try {
    await (count > 0 ? nav.setAppBadge?.(count) : nav.clearAppBadge?.())
  } catch {
    // Not installed, or notifications not allowed
  }
}
