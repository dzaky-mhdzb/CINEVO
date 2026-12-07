import process from "node:process";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { collectRuntimeErrors } from "./errors.ts";

/**
 * Watch-time packages and maintenance mode, end to end. Same instance as
 * `cinevo-admin.spec.ts`: `NUVIO_ADMIN_PORT`, the built-in backend as the
 * default, and the test account in `NUVIO_ADMIN_EMAILS`, with `E2E_ORIGIN` and
 * `E2E_ADMIN_ORIGIN` pointing at it. Skipped without one.
 *
 * Use a throwaway instance: with BinderPay not set up yet, the first test
 * stores a dummy partner ID and a fresh key pair, so packages are on offer.
 * Nothing is ever bought, so BinderPay itself is never called.
 */
const ADMIN_ORIGIN = (process.env.E2E_ADMIN_ORIGIN ?? "").replace(/\/+$/, "");
const ADMIN_EMAIL = process.env.NUVIO_TEST_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.NUVIO_TEST_PASSWORD ?? "";

test.skip(
	!(ADMIN_ORIGIN && ADMIN_EMAIL && ADMIN_PASSWORD),
	"needs E2E_ADMIN_ORIGIN and the test account (see docs/testing.md)",
);

async function adminPage(context: BrowserContext): Promise<Page> {
	const page = await context.newPage();
	await page.goto(`${ADMIN_ORIGIN}/admin/login`);
	await page.getByLabel("Email or username").fill(ADMIN_EMAIL);
	await page.getByLabel("Password", { exact: true }).fill(ADMIN_PASSWORD);
	await page.getByRole("button", { name: "Sign in" }).click();
	await expect(page).toHaveURL(/\/admin(\?|$)/, { timeout: 15_000 });
	return page;
}

/** The discount field on the row selling `days`. */
async function discountFor(page: Page, days: number) {
	const daysFields = page.locator('[id^="pkg-days-"]');
	await expect(daysFields.first()).toBeVisible({ timeout: 15_000 });
	const values = await daysFields.evaluateAll((fields) =>
		fields.map((field) => (field as HTMLInputElement).value),
	);
	const row = values.indexOf(String(days));
	expect(row, `a ${days}-day package`).toBeGreaterThanOrEqual(0);
	return page.locator('[id^="pkg-discount-"]').nth(row);
}

test("a discount set by the admin shows on an expired account's activation screen", async ({
	browser,
}) => {
	test.setTimeout(120_000);
	const adminContext = await browser.newContext();
	const admin = await adminPage(adminContext);
	const adminErrors = collectRuntimeErrors(admin);

	await admin.goto(`${ADMIN_ORIGIN}/admin?tab=payments`);
	const discount = await discountFor(admin, 30);
	const before = await discount.inputValue();
	await discount.fill("39000");
	await admin.getByRole("button", { name: "Save" }).first().click();
	await expect(admin.getByText("Packages saved.")).toBeVisible();
	await expect(admin.getByText(/30 days for Rp\s39,000/)).toBeVisible();

	// Packages are only offered once the gateway is set up.
	if (await admin.getByText("Not set up: users see no packages").isVisible()) {
		await admin.locator("#binderpay-partner").fill("E2EPARTNER");
		await admin.getByRole("button", { name: "Generate key pair" }).click();
		await expect(
			admin.getByText(
				"New key pair made. Register the public key in BinderPay.",
			),
		).toBeVisible({ timeout: 15_000 });
	}
	await expect(admin.getByText("Public key (for BinderPay)")).toBeVisible();
	await expect(admin.locator("#copy-webhook")).toHaveValue(
		/\/api\/payments\/binderpay$/,
	);

	// A new account starts without access: the packages are its way in.
	const viewer = await browser.newContext();
	const user = await viewer.newPage();
	const userErrors = collectRuntimeErrors(user);
	const email = `buyer-${Date.now()}@example.com`;
	const password = "a buyer password";
	await user.goto("/auth/sign-up");
	await user.getByLabel("Email").fill(email);
	await user.getByLabel("Password", { exact: true }).fill(password);
	await user.getByRole("button", { name: "Create account" }).click();
	await user.getByRole("button", { name: "Add profile" }).click();
	await user.getByRole("dialog").getByLabel("Name").fill("Buyer");
	await user
		.getByRole("dialog")
		.getByRole("button", { name: "Create" })
		.click();
	await expect(
		user.getByRole("heading", { name: "Activate your account" }),
	).toBeVisible({ timeout: 15_000 });
	await expect(user.getByText("Buy watch time")).toBeVisible();
	const thirty = user.getByRole("button", { name: /30 days/ });
	await expect(thirty).toContainText(/Rp\s39,000/);
	await expect(thirty).toContainText(/Rp\s45,000/);
	await expect(thirty).toContainText("−13%");

	// Clean up: the account, then the price as it was.
	await user.goto("/account/overview");
	await user.getByRole("button", { name: "Delete my account" }).click();
	const confirm = user.getByRole("dialog");
	await confirm.getByLabel("Password").fill(password);
	await confirm.getByRole("button", { name: "Delete my account" }).click();
	await expect(user).toHaveURL(/\/auth\/sign-in/, { timeout: 15_000 });

	await admin.reload();
	await (await discountFor(admin, 30)).fill(before);
	await admin.getByRole("button", { name: "Save" }).first().click();
	await expect(admin.getByText("Packages saved.")).toBeVisible();

	await user.waitForTimeout(500);
	expect(userErrors).toEqual([]);
	expect(adminErrors).toEqual([]);
	await viewer.close();
	await adminContext.close();
});

test("maintenance mode holds visitors on the maintenance page, not admins or the health probe", async ({
	browser,
	page,
	request,
}) => {
	test.setTimeout(90_000);
	const errors = collectRuntimeErrors(page);
	const adminContext = await browser.newContext();
	const admin = await adminPage(adminContext);
	const adminErrors = collectRuntimeErrors(admin);
	const toggle = admin.getByRole("switch", { name: "Maintenance mode" });
	const message = "E2E: back in a moment.";

	await admin.getByLabel("Message on the maintenance page").fill(message);
	await toggle.click();
	await expect(admin.getByText("Maintenance mode is on.")).toBeVisible();
	await expect(toggle).toBeChecked();

	try {
		await page.goto("/");
		await expect(page).toHaveURL(/\/maintenance$/, { timeout: 15_000 });
		await expect(
			page.getByRole("heading", { name: "Under maintenance" }),
		).toBeVisible();
		await expect(page.getByText(message)).toBeVisible();
		expect((await request.get("/api/health")).status()).toBe(200);

		// The admin dashboard itself stays up.
		await admin.reload();
		await expect(toggle).toBeChecked();
	} finally {
		await admin
			.getByLabel("Message on the maintenance page")
			.fill(
				"Mohon maaf, kami sedang maintenance. Silakan tunggu beberapa saat.",
			);
		await toggle.click();
		await expect(
			admin.getByText("Maintenance mode is off. The site is open again."),
		).toBeVisible();
	}

	// Off again: the maintenance page sends people back to the site.
	await page.goto("/maintenance");
	await expect(page).toHaveURL(/\/auth\/sign-in/, { timeout: 15_000 });

	await page.waitForTimeout(500);
	expect(errors).toEqual([]);
	expect(adminErrors).toEqual([]);
	await adminContext.close();
});
