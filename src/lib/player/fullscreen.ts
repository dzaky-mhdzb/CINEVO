/**
 * How the player can go fullscreen here. Everywhere but an iPhone the player's
 * own element (or the document) goes fullscreen, with the player's controls.
 * iPhone Safari, and every iPhone browser with it, has no element fullscreen at
 * all: only the `<video>` can, through WebKit's native player, which shows its
 * own controls and the video's text tracks (the subtitles are text tracks, so
 * they come along). Neither method is in lib.dom's types, hence the shape below.
 */

export type VideoWithNativeFullscreen = HTMLVideoElement & {
	webkitEnterFullscreen?: () => void;
};

export type FullscreenMode = "element" | "video" | null;

export function fullscreenMode(
	target: Element | null,
	video: VideoWithNativeFullscreen | null,
): FullscreenMode {
	if (target && typeof target.requestFullscreen === "function") {
		return "element";
	}
	if (video && typeof video.webkitEnterFullscreen === "function") {
		return "video";
	}
	return null;
}
