import { describe, expect, it } from "vitest";
import { LOCAL_EMAIL_DOMAIN, toLoginEmail } from "./brand.ts";

describe("toLoginEmail", () => {
	it("turns a bare username into its local email, lowercased", () => {
		expect(toLoginEmail(" Admin ")).toBe(`admin@${LOCAL_EMAIL_DOMAIN}`);
		expect(toLoginEmail("jane.doe_2")).toBe(`jane.doe_2@${LOCAL_EMAIL_DOMAIN}`);
	});

	it("leaves an email as it is", () => {
		expect(toLoginEmail("  someone@example.com ")).toBe("someone@example.com");
	});

	it("leaves anything that is not a username for the email check to refuse", () => {
		expect(toLoginEmail("not a name")).toBe("not a name");
		expect(toLoginEmail("")).toBe("");
		expect(toLoginEmail(".hidden")).toBe(".hidden");
	});
});
