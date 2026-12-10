import { expect, test } from "@playwright/test";
import { signIn } from "./auth.ts";
import { collectRuntimeErrors } from "./errors.ts";

test.beforeEach(async ({ context }) => {
	await signIn(context);
});

// Read-only: the profile form and the About links render; nothing is saved,
// so the test account's profile is never changed.
test("settings: profile form and about links", async ({ page }) => {
	const errors = collectRuntimeErrors(page);

	await page.goto("/settings/profile");
	await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
	await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
	await expect(page.getByLabel("Name")).not.toHaveValue("");
	await expect(page.getByRole("button", { name: "Save" })).toBeVisible();

	await page.goto("/settings/about");
	await expect(page.getByRole("link", { name: /Discord/ })).toHaveAttribute(
		"href",
		"https://discord.gg/gmJuTHVfTP",
	);
	await expect(page.getByRole("link", { name: /Source code/ })).toHaveAttribute(
		"href",
		"https://github.com/dzaky-mhdzb/CINEVO",
	);

	expect(errors, "runtime errors").toEqual([]);
});
