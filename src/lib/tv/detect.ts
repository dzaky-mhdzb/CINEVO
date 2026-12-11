/** Telling a TV apart, and its remote's keys. */

// Smart TV browsers and TV boxes: Samsung (Tizen), LG (webOS / NetCast),
// HbbTV sets, Google / Android TV, Fire TV (AFT…), Sony Bravia, Xiaomi
// Mi Box, Nvidia Shield, Hisense (VIDAA), Philips, Sharp.
const TV_AGENT =
	/smart-?tv|tizen|web0s|webos|netcast|hbbtv|googletv|google tv|android tv|\baft[a-z]|bravia|mibox|mitv|shield android tv|vidaa|philipstv|aquos|crkey/i;

/** A user agent that names a TV browser or a TV box. */
export function isTvAgent(userAgent: string): boolean {
	return TV_AGENT.test(userAgent);
}

/**
 * Whether this looks like a TV. An Android build that isn't a phone or tablet
 * (no "Mobile", no touch) is a TV box too: their browsers rarely say "TV".
 */
export function looksLikeTv(userAgent: string, touchPoints: number): boolean {
	if (isTvAgent(userAgent)) {
		return true;
	}
	return (
		/android/i.test(userAgent) &&
		!/mobile/i.test(userAgent) &&
		touchPoints === 0
	);
}

/** Remote keys that mean "go back": named ones, Tizen's 10009 and webOS's 461. */
export function isBackKey(event: Pick<KeyboardEvent, "key" | "keyCode">) {
	return (
		event.key === "GoBack" ||
		event.key === "BrowserBack" ||
		event.keyCode === 10_009 ||
		event.keyCode === 461
	);
}
