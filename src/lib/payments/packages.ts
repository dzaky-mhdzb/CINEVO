/**
 * The watch-time packages a user can buy, priced in rupiah. Pure: shared by
 * the server (which charges `payablePrice`) and the pages that show them.
 */

export interface PricePackage {
	/** Stable across edits, so an order names the package it was for. */
	id: string;
	days: number;
	/** The normal price, in whole rupiah. */
	price: number;
	/** The price charged instead, when lower than `price`; null for none. */
	discountPrice: number | null;
}

export const DEFAULT_PACKAGES: readonly PricePackage[] = [
	{ id: "1d", days: 1, price: 2000, discountPrice: null },
	{ id: "7d", days: 7, price: 14_000, discountPrice: null },
	{ id: "30d", days: 30, price: 45_000, discountPrice: null },
];

export const MAX_PACKAGES = 12;
export const MAX_PACKAGE_DAYS = 3650;
/** Below this the payment methods refuse the charge (QRIS starts at Rp1). */
export const MIN_PRICE = 1000;
export const MAX_PRICE = 50_000_000;
/** A discount code above this is a gift: hand out a days voucher instead. */
export const MAX_DISCOUNT_PERCENT = 90;

/** What the package costs now: the discount when it really is one. */
export function payablePrice(pkg: PricePackage): number {
	return pkg.discountPrice !== null && pkg.discountPrice < pkg.price
		? pkg.discountPrice
		: pkg.price;
}

/**
 * What `amount` comes to with a discount code's `percent` off: whole rupiah,
 * never below what the payment methods accept.
 */
export function voucherPrice(amount: number, percent: number): number {
	const off = Math.min(100, Math.max(0, percent));
	return Math.max(
		Math.min(amount, MIN_PRICE),
		Math.round((amount * (100 - off)) / 100),
	);
}

/** The discount as a whole percentage off, or null without one. */
export function discountPercent(pkg: PricePackage): number | null {
	const payable = payablePrice(pkg);
	if (payable >= pkg.price) {
		return null;
	}
	return Math.max(1, Math.round(((pkg.price - payable) / pkg.price) * 100));
}

/** `Rp 14.000` under `id`, `Rp 14,000` under `en`: always rupiah, no cents. */
export function formatRupiah(amount: number, locale: string): string {
	return new Intl.NumberFormat(locale, {
		style: "currency",
		currency: "IDR",
		currencyDisplay: "narrowSymbol",
		maximumFractionDigits: 0,
		minimumFractionDigits: 0,
	}).format(amount);
}

/** A package as the admin's form sends it: a new one has no id yet. */
export type PackageInput = Omit<PricePackage, "id"> & { id?: string };

/** Why a package list was refused on save. */
export type PackageProblem =
	| "empty"
	| "too_many"
	| "days"
	| "price"
	| "discount"
	| "duplicate_days";

/**
 * The list as it will be stored, or the first problem with it: whole days and
 * rupiah in range, a discount below its price, one package per day count.
 * Sorted by days, ids kept (or made from the day count).
 */
export function checkPackages(
	input: readonly PackageInput[],
):
	| { ok: true; packages: PricePackage[] }
	| { ok: false; problem: PackageProblem } {
	if (input.length === 0) {
		return { ok: false, problem: "empty" };
	}
	if (input.length > MAX_PACKAGES) {
		return { ok: false, problem: "too_many" };
	}
	const days = new Set<number>();
	const packages: PricePackage[] = [];
	for (const entry of input) {
		if (
			!Number.isInteger(entry.days) ||
			entry.days < 1 ||
			entry.days > MAX_PACKAGE_DAYS
		) {
			return { ok: false, problem: "days" };
		}
		if (!inPriceRange(entry.price)) {
			return { ok: false, problem: "price" };
		}
		if (
			entry.discountPrice !== null &&
			!(inPriceRange(entry.discountPrice) && entry.discountPrice < entry.price)
		) {
			return { ok: false, problem: "discount" };
		}
		if (days.has(entry.days)) {
			return { ok: false, problem: "duplicate_days" };
		}
		days.add(entry.days);
		packages.push({
			id: entry.id?.trim() || `${entry.days}d`,
			days: entry.days,
			price: entry.price,
			discountPrice: entry.discountPrice,
		});
	}
	return { ok: true, packages: packages.sort((a, b) => a.days - b.days) };
}

function inPriceRange(value: number): boolean {
	return Number.isInteger(value) && value >= MIN_PRICE && value <= MAX_PRICE;
}

/** A stored list read back: anything malformed falls back to the defaults. */
export function parseStoredPackages(raw: string | null): PricePackage[] {
	if (raw === null) {
		return [...DEFAULT_PACKAGES];
	}
	try {
		const value: unknown = JSON.parse(raw);
		if (!Array.isArray(value)) {
			return [...DEFAULT_PACKAGES];
		}
		const checked = checkPackages(
			value.map((entry) => ({
				id: typeof entry?.id === "string" ? entry.id : undefined,
				days: Number(entry?.days),
				price: Number(entry?.price),
				discountPrice:
					entry?.discountPrice === null || entry?.discountPrice === undefined
						? null
						: Number(entry.discountPrice),
			})),
		);
		return checked.ok ? checked.packages : [...DEFAULT_PACKAGES];
	} catch {
		return [...DEFAULT_PACKAGES];
	}
}
