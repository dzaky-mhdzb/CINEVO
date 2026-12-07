type InstallEvent = Event & { prompt: () => Promise<unknown> };

declare global {
	interface Window {
		/** Set by `app.html`, which can hear the offer before the app hydrates. */
		__nuvioInstallPrompt?: InstallEvent;
	}
}

/** An iPhone or iPad, whatever the browser: they all add to the Home Screen from Share. */
export function onIos(): boolean {
	return (
		/iphone|ipad|ipod/i.test(navigator.userAgent) ||
		// iPadOS asks for the desktop site and says it is a Mac.
		(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
	);
}

/** Already running as the installed app (Safari says so its own way). */
export function runningInstalled(): boolean {
	return (
		matchMedia("(display-mode: standalone)").matches ||
		(navigator as Navigator & { standalone?: boolean }).standalone === true
	);
}

/**
 * The browser's install offer, held back so the install popup, the profile
 * menu or the account page can make it. Chromium only; Safari installs from
 * its Share menu, which the install dialog walks through.
 */
class InstallPrompt {
	#event = $state<InstallEvent | null>(null);
	/** The install dialog, opened from anywhere in the app. */
	dialogOpen = $state(false);

	get available(): boolean {
		return this.#event !== null;
	}

	/** Starts holding the offer; returns the cleanup. */
	listen(): () => void {
		this.#event = window.__nuvioInstallPrompt ?? null;
		const hold = (event: Event) => {
			event.preventDefault();
			this.#event = event as InstallEvent;
		};
		const installed = () => {
			window.__nuvioInstallPrompt = undefined;
			this.#event = null;
		};
		window.addEventListener("beforeinstallprompt", hold);
		window.addEventListener("appinstalled", installed);
		return () => {
			window.removeEventListener("beforeinstallprompt", hold);
			window.removeEventListener("appinstalled", installed);
		};
	}

	openDialog() {
		this.dialogOpen = true;
	}

	show() {
		void this.#event?.prompt();
		window.__nuvioInstallPrompt = undefined;
		this.#event = null;
	}
}

export const installPrompt = new InstallPrompt();
