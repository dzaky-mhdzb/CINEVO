/**
 * The CINEVO Android app (`android/`, phones and Android TV): a WebView that
 * names itself in the user agent (`CinevoApp/<version>`, plus "(Android TV)"
 * on a TV) and exposes
 * `window.CinevoAndroid` to the page.
 */

declare global {
	interface Window {
		CinevoAndroid?: {
			/** Keeps the screen on while true: a TV's screensaver would start mid-film. */
			keepAwake: (on: boolean) => void;
			/** Opens an https link in the device's browser, outside the app. */
			openInBrowser?: (url: string) => void;
		};
	}
}

const APP_AGENT = /\bCinevoApp\//;

/** Whether a user agent is the Android app's WebView. */
export function isAndroidAppAgent(
	userAgent: string | null | undefined,
): boolean {
	return APP_AGENT.test(userAgent ?? "");
}

/**
 * Whether this browser could install the Android app: it runs on Android (a
 * phone, or a TV box; a Samsung or LG TV can't take an APK) and isn't the
 * app already.
 */
export function canInstallAndroidApp(userAgent: string): boolean {
	return /\bandroid\b/i.test(userAgent) && !isAndroidAppAgent(userAgent);
}

/** Whether to offer the APK to this browser; false on the server. */
export function offersAndroidApp(): boolean {
	return (
		typeof navigator !== "undefined" &&
		canInstallAndroidApp(navigator.userAgent)
	);
}

/** Whether this page runs inside the Android app. */
export function insideAndroidApp(): boolean {
	return (
		typeof navigator !== "undefined" && isAndroidAppAgent(navigator.userAgent)
	);
}

/** Asks the Android app to keep the screen on; a no-op anywhere else. */
export function keepAndroidAwake(on: boolean): void {
	if (typeof window !== "undefined") {
		window.CinevoAndroid?.keepAwake(on);
	}
}
