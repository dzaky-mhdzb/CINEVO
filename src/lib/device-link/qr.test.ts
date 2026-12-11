import { describe, expect, it } from "vitest";
import { qrPath } from "./qr.ts";

describe("qrPath", () => {
	it("draws a square code with its three finder patterns", () => {
		const { size, d } = qrPath("https://cinevo.example/link?code=ABCDEFGH");
		expect(size).toBeGreaterThanOrEqual(21);
		// Each finder's top-left corner is dark.
		for (const corner of ["M0 0h", `M${size - 7} 0h`, `M0 ${size - 7}h`]) {
			expect(d).toContain(corner);
		}
	});
});
