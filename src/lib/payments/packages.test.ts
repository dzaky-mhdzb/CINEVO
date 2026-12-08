import { describe, expect, it } from "vitest";
import {
	checkPackages,
	DEFAULT_PACKAGES,
	discountPercent,
	formatRupiah,
	parseStoredPackages,
	payablePrice,
	voucherPrice,
} from "./packages.ts";

const pkg = (price: number, discountPrice: number | null) => ({
	id: "x",
	days: 7,
	price,
	discountPrice,
});

describe("packages", () => {
	it("starts with the three packages on offer", () => {
		expect(DEFAULT_PACKAGES.map(({ days, price }) => [days, price])).toEqual([
			[1, 2000],
			[7, 14_000],
			[30, 45_000],
		]);
	});

	it("charges the discount only when it is lower", () => {
		expect(payablePrice(pkg(14_000, 10_000))).toBe(10_000);
		expect(payablePrice(pkg(14_000, null))).toBe(14_000);
		expect(payablePrice(pkg(14_000, 15_000))).toBe(14_000);
		expect(discountPercent(pkg(14_000, 10_000))).toBe(29);
		expect(discountPercent(pkg(14_000, null))).toBeNull();
	});

	it("takes a discount code's percent off, never below the minimum", () => {
		expect(voucherPrice(45_000, 20)).toBe(36_000);
		expect(voucherPrice(14_000, 15)).toBe(11_900);
		expect(voucherPrice(2000, 90)).toBe(1000);
		expect(voucherPrice(45_000, 0)).toBe(45_000);
	});

	it("writes rupiah without cents", () => {
		expect(formatRupiah(14_000, "id")).toMatch(/^Rp\s14\.000$/);
		expect(formatRupiah(45_000, "en")).toMatch(/^Rp\s?45,000$/);
	});

	it("sorts a saved list by days and names new packages", () => {
		const checked = checkPackages([
			{ days: 30, price: 45_000, discountPrice: 40_000 },
			{ id: "1d", days: 1, price: 2000, discountPrice: null },
		]);
		expect(checked).toEqual({
			ok: true,
			packages: [
				{ id: "1d", days: 1, price: 2000, discountPrice: null },
				{ id: "30d", days: 30, price: 45_000, discountPrice: 40_000 },
			],
		});
	});

	it("refuses what can't be charged", () => {
		const one = (entry: {
			days: number;
			price: number;
			discountPrice: number | null;
		}) => checkPackages([entry]);
		expect(checkPackages([])).toEqual({ ok: false, problem: "empty" });
		expect(one({ days: 0, price: 2000, discountPrice: null })).toEqual({
			ok: false,
			problem: "days",
		});
		expect(one({ days: 1.5, price: 2000, discountPrice: null })).toEqual({
			ok: false,
			problem: "days",
		});
		expect(one({ days: 1, price: 500, discountPrice: null })).toEqual({
			ok: false,
			problem: "price",
		});
		expect(one({ days: 1, price: 2000, discountPrice: 2000 })).toEqual({
			ok: false,
			problem: "discount",
		});
		expect(
			checkPackages([
				{ days: 7, price: 2000, discountPrice: null },
				{ days: 7, price: 3000, discountPrice: null },
			]),
		).toEqual({ ok: false, problem: "duplicate_days" });
	});

	it("falls back to the defaults on a stored value it can't use", () => {
		expect(parseStoredPackages(null)).toEqual(DEFAULT_PACKAGES);
		expect(parseStoredPackages("not json")).toEqual(DEFAULT_PACKAGES);
		expect(parseStoredPackages('[{"days":0,"price":1}]')).toEqual(
			DEFAULT_PACKAGES,
		);
		expect(
			parseStoredPackages(
				'[{"id":"7d","days":7,"price":14000,"discountPrice":9000}]',
			),
		).toEqual([{ id: "7d", days: 7, price: 14_000, discountPrice: 9000 }]);
	});
});
