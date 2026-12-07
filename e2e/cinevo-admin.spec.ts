import process from "node:process";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { collectRuntimeErrors } from "./errors.ts";

/**
 * The admin dashboard on its own port, and vouchers, end to end. Needs a
 * CINEVO instance started with `NUVIO_ADMIN_PORT`, the built-in backend as its
 * default, and the test account (`NUVIO_TEST_EMAIL`) in `NUVIO_ADMIN_EMAILS`:
 * point `E2E_ORIGIN` at its site and `E2E_ADMIN_ORIGIN` at its admin port.
 * Skipped without one. The voucher test signs a fresh account up and deletes
 * it again, but use a throwaway instance all the same.
 */
const ADMIN_ORIGIN = (process.env.E2E_ADMIN_ORIGIN ?? "").replace(/\/+$/, "");
const ADMIN_EMAIL = process.env.NUVIO_TEST_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.NUVIO_TEST_PASSWORD ?? "";
const VOUCHER = /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

test.skip(
	!(ADMIN_ORIGIN && ADMIN_EMAIL && ADMIN_PASSWORD),
	"needs E2E_ADMIN_ORIGIN and the test account (see docs/testing.md)",
);

async function adminSignIn(
	page: Page,
	login: string,
	password: string,
): Promise<void> {
	await page.goto(`${ADMIN_ORIGIN}/admin/login`);
	await page.getByLabel("Email or username").fill(login);
	await page.getByLabel("Password", { exact: true }).fill(password);
	await page.getByRole("button", { name: "Sign in" }).click();
}

async function signUp(
	context: BrowserContext,
	email: string,
	password: string,
): Promise<Page> {
	const page = await context.newPage();
	await page.goto("/auth/sign-up");
	await page.getByLabel("Email").fill(email);
	await page.getByLabel("Password", { exact: true }).fill(password);
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(
		page.getByRole("heading", { name: "Who's watching?" }),
	).toBeVisible({ timeout: 15_000 });
	await page.getByRole("button", { name: "Add profile" }).click();
	await page.getByRole("dialog").getByLabel("Name").fill("Viewer");
	await page
		.getByRole("dialog")
		.getByRole("button", { name: "Create" })
		.click();
	await expect(page).not.toHaveURL(/\/profiles/, { timeout: 15_000 });
	return page;
}

test("the admin port has its own sign-in, and the site has no /admin", async ({
	page,
	request,
}) => {
	const errors = collectRuntimeErrors(page);

	await page.goto(`${ADMIN_ORIGIN}/admin`);
	await expect(page).toHaveURL(/\/admin\/login/);
	await expect(page.getByText("Admin sign in").first()).toBeVisible();

	await adminSignIn(page, ADMIN_EMAIL, "not the password");
	await expect(page).toHaveURL(/\/admin\/login/);
	await expect(page.getByRole("alert")).toBeVisible();

	await adminSignIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
	await expect(page).toHaveURL(/\/admin(\?|$)/, { timeout: 15_000 });
	await expect(
		page.getByText(`Signed in as ${ADMIN_EMAIL}`, { exact: false }).first(),
	).toBeVisible();

	// The dashboard lives on the admin port only.
	expect((await request.get("/admin")).status()).toBe(404);

	// Signing in on the admin port leaves the site signed out: its own cookies.
	await page.goto("/");
	await expect(page).toHaveURL(/\/auth\/sign-in/, { timeout: 15_000 });

	await page.goto(`${ADMIN_ORIGIN}/admin`);
	await page.getByRole("button", { name: "Sign out" }).first().click();
	await expect(page).toHaveURL(/\/admin\/login/, { timeout: 15_000 });
	await page.goto(`${ADMIN_ORIGIN}/admin`);
	await expect(page).toHaveURL(/\/admin\/login/);

	await page.waitForTimeout(500);
	expect(errors).toEqual([]);
});

test("a new account waits for a voucher, days add up, and a viewer can't reach the dashboard", async ({
	browser,
}) => {
	test.setTimeout(120_000);
	const email = `voucher-${Date.now()}@example.com`;
	const password = "a voucher password";

	const viewer = await browser.newContext();
	const user = await signUp(viewer, email, password);
	const userErrors = collectRuntimeErrors(user);
	// No trial: a new account signs in and waits for a voucher.
	await expect(
		user.getByRole("heading", { name: "Activate your account" }),
	).toBeVisible({ timeout: 15_000 });

	const adminContext = await browser.newContext();
	const admin = await adminContext.newPage();
	const adminErrors = collectRuntimeErrors(admin);
	await adminSignIn(admin, ADMIN_EMAIL, ADMIN_PASSWORD);
	await expect(admin).toHaveURL(/\/admin(\?|$)/, { timeout: 15_000 });

	await admin.goto(`${ADMIN_ORIGIN}/admin?tab=vouchers`);
	await admin.locator("#voucher-count").fill("1");
	await admin.locator("#voucher-days").fill("2");
	await admin.locator("#voucher-note").fill("e2e");
	await admin.getByRole("button", { name: "Generate" }).click();
	await expect(admin.getByText("1 voucher generated")).toBeVisible();
	const fresh = admin.getByRole("listitem").filter({ hasText: VOUCHER });
	await expect(fresh).toHaveCount(1);
	const code = (await fresh.textContent())?.trim() ?? "";
	expect(code).toMatch(VOUCHER);

	await user.goto("/account");
	await user.getByLabel("Voucher code").fill(code);
	await user.getByRole("button", { name: "Redeem" }).click();
	await expect(user.getByText("2 days added. Enjoy!")).toBeVisible({
		timeout: 15_000,
	});
	await expect(user.getByText("2 days left")).toBeVisible();

	// A code works once.
	await user.getByLabel("Voucher code").fill(code);
	await user.getByRole("button", { name: "Redeem" }).click();
	await expect(
		user.getByText("That code isn't valid, or it has already been used."),
	).toBeVisible();

	await admin.reload();
	await expect(
		admin
			.getByRole("row")
			.filter({ hasText: code })
			.getByText(/Used by/),
	).toBeVisible({ timeout: 15_000 });

	// Days for everyone with running access: the redeemed account included.
	await admin.goto(`${ADMIN_ORIGIN}/admin?tab=users`);
	await admin.locator("#bulk-days").fill("3");
	await admin.getByRole("button", { name: "Add days" }).click();
	const bulk = admin.getByRole("dialog");
	await expect(bulk.getByText("Add days to everyone?")).toBeVisible();
	await bulk.getByRole("button", { name: "Add days" }).click();
	await expect(admin.getByText(/^Added to \d+ customers?$/)).toBeVisible({
		timeout: 15_000,
	});
	await user.reload();
	await expect(user.getByText("5 days left")).toBeVisible({ timeout: 15_000 });

	// A viewer's account is turned away at the admin port's sign-in.
	const denied = await viewer.newPage();
	await adminSignIn(denied, email, password);
	await expect(
		denied.getByText("That account isn't a server admin."),
	).toBeVisible({ timeout: 15_000 });
	await denied.close();

	// Clean up: the account deletes itself from its overview.
	await user.goto("/account/overview");
	await user.getByRole("button", { name: "Delete my account" }).click();
	const confirm = user.getByRole("dialog");
	await confirm.getByLabel("Password").fill(password);
	await confirm.getByRole("button", { name: "Delete my account" }).click();
	await expect(user).toHaveURL(/\/auth\/sign-in/, { timeout: 15_000 });

	await user.waitForTimeout(500);
	expect(userErrors).toEqual([]);
	expect(adminErrors).toEqual([]);
	await viewer.close();
	await adminContext.close();
});
