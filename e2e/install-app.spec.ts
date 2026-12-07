import { expect, test } from "@playwright/test";
import { DESKTOP_RELEASES_URL } from "../src/lib/core/brand.ts";
import { signIn } from "./auth.ts";
import { collectRuntimeErrors } from "./errors.ts";

test.beforeEach(async ({ context }) => {
	await signIn(context);
	// A Windows browser, whatever machine runs the suite.
	await context.addInitScript(() => {
		Object.defineProperty(Navigator.prototype, "userAgentData", {
			get: () => ({
				platform: "Windows",
				getHighEntropyValues: () => Promise.resolve({ architecture: "x86" }),
			}),
		});
	});
});

test("install app: choose the desktop app and get this computer's build", async ({
	page,
}) => {
	test.skip(
		DESKTOP_RELEASES_URL === null,
		"this build publishes no desktop app",
	);
	const errors = collectRuntimeErrors(page);
	await page.goto("/discover");
	await page.waitForLoadState("networkidle");
	// The browser's install offer, which headless Chromium never makes.
	await page.evaluate(() => {
		const offer = new Event("beforeinstallprompt", { cancelable: true });
		Object.assign(offer, { prompt: () => Promise.resolve() });
		window.dispatchEvent(offer);
	});

	await page.getByRole("button", { name: "Profile menu" }).click();
	await page.getByRole("menuitem", { name: "Install app" }).click();
	const dialog = page.getByRole("dialog");
	await expect(dialog.getByRole("button", { name: /Web app/ })).toBeVisible();
	await dialog.getByRole("button", { name: /Desktop app/ }).click();

	await expect(
		dialog.getByRole("link", { name: "Download for Windows" }),
	).toHaveAttribute(
		"href",
		`${DESKTOP_RELEASES_URL?.replace(/\/+$/, "")}/win-x64-NuvioWeb-Setup.zip`,
	);
	await expect(dialog.getByRole("listitem")).toHaveCount(4);
	await dialog.getByRole("button", { name: "Back" }).click();
	await expect(dialog.getByRole("button", { name: /Web app/ })).toBeVisible();

	expect(errors, "runtime errors").toEqual([]);
});

test("install app: with no desktop app published, only the web app is offered", async ({
	page,
}) => {
	test.skip(
		DESKTOP_RELEASES_URL !== null,
		"this build publishes a desktop app",
	);
	const errors = collectRuntimeErrors(page);
	await page.goto("/discover");
	await page.waitForLoadState("networkidle");

	await page.getByRole("button", { name: "Profile menu" }).click();
	await page.getByRole("menuitem", { name: "Install app" }).click();
	const dialog = page.getByRole("dialog");
	await expect(dialog.getByRole("button", { name: /Web app/ })).toBeVisible();
	await expect(dialog.getByRole("button", { name: /Desktop app/ })).toHaveCount(
		0,
	);

	expect(errors, "runtime errors").toEqual([]);
});

test("install app: without the browser's offer the web app says how", async ({
	page,
}) => {
	const errors = collectRuntimeErrors(page);
	await page.goto("/discover");
	await page.waitForLoadState("networkidle");

	await page.getByRole("button", { name: "Profile menu" }).click();
	await page.getByRole("menuitem", { name: "Install app" }).click();
	const dialog = page.getByRole("dialog");
	await dialog.getByRole("button", { name: /Web app/ }).click();
	await expect(dialog).toContainText("address bar or menu");

	expect(errors, "runtime errors").toEqual([]);
});

test("install app: not offered inside the desktop app", async ({
	page,
	context,
}) => {
	await context.addInitScript(() => {
		window.nuvioDesktop = {};
	});
	const errors = collectRuntimeErrors(page);
	await page.goto("/discover");
	await page.waitForLoadState("networkidle");

	await page.getByRole("button", { name: "Profile menu" }).click();
	await expect(page.getByRole("menuitem", { name: "Downloads" })).toBeVisible();
	await expect(page.getByRole("menuitem", { name: "Install app" })).toHaveCount(
		0,
	);

	expect(errors, "runtime errors").toEqual([]);
});

/** Headless Chromium never offers to install; this stands in, counting prompts. */
async function offerInstall(page: import("@playwright/test").Page) {
	await page.evaluate(() => {
		const offer = new Event("beforeinstallprompt", { cancelable: true });
		Object.assign(offer, {
			prompt: () => {
				(window as unknown as { prompted: number }).prompted =
					((window as unknown as { prompted?: number }).prompted ?? 0) + 1;
				return Promise.resolve();
			},
		});
		window.dispatchEvent(offer);
	});
}

test("install popup: offers the browser's install, then keeps away", async ({
	page,
}) => {
	const errors = collectRuntimeErrors(page);
	await page.goto("/discover");
	await page.waitForLoadState("networkidle");
	await offerInstall(page);

	const popup = page.getByRole("complementary", { name: "Install CINEVO" });
	await expect(popup).toBeVisible({ timeout: 10_000 });
	await popup.getByRole("button", { name: "Install", exact: true }).click();
	await expect(popup).toHaveCount(0);
	expect(
		await page.evaluate(
			() => (window as unknown as { prompted?: number }).prompted,
		),
	).toBe(1);

	// Snoozed: not offered again on the next visit.
	await page.reload();
	await page.waitForLoadState("networkidle");
	await offerInstall(page);
	await page.waitForTimeout(5000);
	await expect(popup).toHaveCount(0);

	expect(errors, "runtime errors").toEqual([]);
});

test("install popup: on an iPhone it walks through Add to Home Screen", async ({
	page,
	context,
}) => {
	await context.addInitScript(() => {
		Object.defineProperty(Navigator.prototype, "userAgent", {
			get: () =>
				"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
		});
	});
	const errors = collectRuntimeErrors(page);
	await page.goto("/discover");
	await page.waitForLoadState("networkidle");

	const popup = page.getByRole("complementary", { name: "Install CINEVO" });
	await expect(popup).toBeVisible({ timeout: 10_000 });
	await popup.getByRole("button", { name: "Install", exact: true }).click();

	const dialog = page.getByRole("dialog");
	await expect(dialog).toContainText("Add CINEVO to your Home Screen");
	await expect(dialog.getByRole("listitem")).toHaveCount(3);
	await expect(dialog).toContainText("Add to Home Screen");

	expect(errors, "runtime errors").toEqual([]);
});

test("install app: the account page has the button too", async ({ page }) => {
	const errors = collectRuntimeErrors(page);
	await page.goto("/account");
	await page.waitForLoadState("networkidle");

	await page.getByRole("button", { name: "Install app" }).click();
	await expect(
		page.getByRole("dialog").getByRole("button", { name: /Web app/ }),
	).toBeVisible();

	expect(errors, "runtime errors").toEqual([]);
});
