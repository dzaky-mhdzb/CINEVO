import process from "node:process";
import {
	type Browser,
	type BrowserContext,
	expect,
	type Page,
	test,
} from "@playwright/test";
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

/** Packages are only offered once the gateway is set up: a dummy one will do. */
async function ensureGateway(admin: Page): Promise<void> {
	await admin.goto(`${ADMIN_ORIGIN}/admin?tab=payments`);
	await expect(
		admin
			.getByText("Public key (for BinderPay)")
			.or(admin.getByText("Not set up: users see no packages")),
	).toBeVisible({ timeout: 15_000 });
	if (await admin.getByText("Not set up: users see no packages").isVisible()) {
		await admin.locator("#binderpay-partner").fill("E2EPARTNER");
		await admin.getByRole("button", { name: "Generate key pair" }).click();
		await expect(
			admin.getByText(
				"New key pair made. Register the public key in BinderPay.",
			),
		).toBeVisible({ timeout: 15_000 });
	}
}

/** A new account on the site, signed in with one profile. */
async function newBuyer(browser: Browser) {
	const context = await browser.newContext();
	const page = await context.newPage();
	const errors = collectRuntimeErrors(page);
	const password = "a buyer password";
	await page.goto("/auth/sign-up");
	await page.getByLabel("Email").fill(`buyer-${Date.now()}@example.com`);
	await page.getByLabel("Password", { exact: true }).fill(password);
	await page.getByRole("button", { name: "Create account" }).click();
	await page.getByRole("button", { name: "Add profile" }).click();
	await page.getByRole("dialog").getByLabel("Name").fill("Buyer");
	await page
		.getByRole("dialog")
		.getByRole("button", { name: "Create" })
		.click();
	return { context, page, errors, password };
}

async function deleteAccount(page: Page, password: string): Promise<void> {
	await page.goto("/account/overview");
	await page.getByRole("button", { name: "Delete my account" }).click();
	const confirm = page.getByRole("dialog");
	await confirm.getByLabel("Password").fill(password);
	await confirm.getByRole("button", { name: "Delete my account" }).click();
	await expect(page).toHaveURL(/\/auth\/sign-in/, { timeout: 15_000 });
}

/** Whole rupiah in a price as shown: `Rp 14,000` → 14000. */
const rupiah = (text: string | null) => Number((text ?? "").replace(/\D/g, ""));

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

test("a package opens the order to confirm, where a discount code comes off the total", async ({
	browser,
}) => {
	test.setTimeout(120_000);
	const adminContext = await browser.newContext();
	const admin = await adminPage(adminContext);
	const adminErrors = collectRuntimeErrors(admin);
	await ensureGateway(admin);

	// A 20% discount code, from the vouchers tab.
	await admin.goto(`${ADMIN_ORIGIN}/admin?tab=vouchers`);
	await admin.getByRole("radio", { name: "Discount on a package" }).click();
	await admin.getByLabel("How many").fill("1");
	await admin.getByLabel("Percent off").fill("20");
	await admin.getByRole("button", { name: "Generate" }).click();
	await expect(admin.getByText("New codes")).toBeVisible();
	const code = (
		(await admin.locator("li.font-mono").first().textContent()) ?? ""
	).trim();
	expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
	await expect(admin.getByText("20% off").first()).toBeVisible();

	const buyer = await newBuyer(browser);
	const user = buyer.page;
	await expect(
		user.getByRole("heading", { name: "Activate your account" }),
	).toBeVisible({ timeout: 15_000 });

	// It isn't a days code: the voucher box says where it goes.
	await user.locator("#expired-voucher").fill(code);
	await user.getByRole("button", { name: "Redeem" }).click();
	await expect(
		user.getByText("That's a discount code: enter it when you buy a package."),
	).toBeVisible();

	// Picking a package orders nothing yet: it opens the order to confirm.
	const at = user.url();
	await user.getByRole("button", { name: /7 days/ }).click();
	const order = user.getByRole("dialog");
	await expect(
		order.getByRole("heading", { name: "Confirm your order" }),
	).toBeVisible();
	expect(user.url()).toBe(at);
	const total = order.locator("dd").last();
	const price = rupiah(await total.textContent());
	expect(price).toBeGreaterThan(0);

	await order.getByLabel("Discount code (optional)").fill("ABCD-EFGH-JKMN");
	await order.getByRole("button", { name: "Apply" }).click();
	await expect(order.getByText("That code isn't valid.")).toBeVisible();

	await order.getByLabel("Discount code (optional)").fill(code.toLowerCase());
	await order.getByRole("button", { name: "Apply" }).click();
	await expect(order.getByText("Voucher (20% off)")).toBeVisible();
	await expect(order.getByText(code)).toBeVisible();
	await expect
		.poll(async () => rupiah(await total.textContent()))
		.toBe(Math.max(1000, Math.round(price * 0.8)));
	await expect(
		order.getByRole("button", { name: "Continue to payment method" }),
	).toBeEnabled();

	// Cancel: still here, nothing ordered.
	await order.getByRole("button", { name: "Cancel" }).click();
	await expect(order).toBeHidden();
	expect(user.url()).toBe(at);

	await deleteAccount(user, buyer.password);
	await admin.reload();
	await admin.getByRole("button", { name: `Delete voucher ${code}` }).click();
	await expect(admin.getByText("Voucher deleted")).toBeVisible();

	await user.waitForTimeout(500);
	expect(buyer.errors).toEqual([]);
	expect(adminErrors).toEqual([]);
	await buyer.context.close();
	await adminContext.close();
});

test("with payment off the service is free, and on again it is paid as before", async ({
	browser,
}) => {
	test.setTimeout(120_000);
	const adminContext = await browser.newContext();
	const admin = await adminPage(adminContext);
	const adminErrors = collectRuntimeErrors(admin);
	await ensureGateway(admin);
	const toggle = admin.getByRole("switch", { name: "Require payment" });
	await expect(toggle).toBeChecked();

	const buyer = await newBuyer(browser);
	const user = buyer.page;
	await expect(
		user.getByRole("heading", { name: "Activate your account" }),
	).toBeVisible({ timeout: 15_000 });

	await toggle.click();
	try {
		await expect(admin.getByText("The service is free now.")).toBeVisible();
		await expect(toggle).not.toBeChecked();

		// Nothing locks the new account out, and nothing is on sale.
		await user.goto("/");
		await expect(
			user.getByRole("heading", { name: "Activate your account" }),
		).toBeHidden({ timeout: 15_000 });
		await user.goto("/account");
		// No access period to show, nothing to redeem.
		await expect(user.getByText("Access period")).toBeHidden();
		await expect(user.getByText("Voucher code")).toBeHidden();
		await expect(user.getByText("Buy watch time")).toBeHidden();
	} finally {
		await toggle.click();
		await expect(admin.getByText("Payment is required again.")).toBeVisible();
	}
	await expect(toggle).toBeChecked();

	await user.goto("/");
	await expect(
		user.getByRole("heading", { name: "Activate your account" }),
	).toBeVisible({ timeout: 15_000 });
	await expect(user.getByText("Buy watch time")).toBeVisible();

	await deleteAccount(user, buyer.password);
	await user.waitForTimeout(500);
	expect(buyer.errors).toEqual([]);
	expect(adminErrors).toEqual([]);
	await buyer.context.close();
	await adminContext.close();
});
