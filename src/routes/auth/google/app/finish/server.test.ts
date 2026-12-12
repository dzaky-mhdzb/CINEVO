import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sveltejs/kit", () => ({
	redirect: (status: number, location: string) => {
		throw Object.assign(new Error("redirect"), { status, location });
	},
}));

vi.mock("$app/paths", () => ({ resolve: (path: string) => `/${path}` }));

const beginSession = vi.fn();
const backend = { url: "https://cinevo.example/api/nuvio" };
let builtIn: typeof backend | null = backend;
vi.mock("#lib/server/sign-in.js", () => ({
	beginSession: (...args: unknown[]) => beginSession(...args),
	builtInDefault: () => builtIn,
}));

import {
	AppHandoffs,
	challengeOf,
	newVerifier,
} from "#lib/device-link/app-handoffs.js";
import { APP_HANDOFFS, type AppHandoffGrant } from "#lib/device-link/tokens.js";
import { Container } from "#lib/services/index.js";
import { GET } from "./+server.ts";

const grant = {
	session: { user: { id: "u1" } },
	email: "a@b.c",
	redirectTo: "/library",
} as unknown as AppHandoffGrant;

function setup() {
	const handoffs = new AppHandoffs<AppHandoffGrant>();
	const verifier = newVerifier();
	const code = handoffs.start(grant, challengeOf(verifier)) ?? "";
	const deleted: string[] = [];
	const call = (cookieVerifier: string | undefined, sentCode = code) =>
		Promise.resolve()
			.then(() =>
				GET({
					url: new URL(
						`https://cinevo.example/auth/google/app/finish?code=${sentCode}`,
					),
					cookies: {
						get: () => cookieVerifier,
						delete: (name: string) => deleted.push(name),
					},
					locals: {
						services: new Container("test").provide(APP_HANDOFFS, handoffs),
					},
				} as never),
			)
			.catch((thrown: unknown) => thrown);
	return { verifier, call, deleted };
}

beforeEach(() => {
	beginSession.mockReset();
	builtIn = backend;
});

describe("GET /auth/google/app/finish", () => {
	it("signs the WebView in with its own verifier, once", async () => {
		const { verifier, call, deleted } = setup();
		expect(await call(verifier)).toMatchObject({
			status: 303,
			location: "/library",
		});
		expect(beginSession).toHaveBeenCalledWith(
			expect.anything(),
			grant.session,
			backend,
			"a@b.c",
		);
		expect(deleted).toEqual(["cinevo_google_app"]);
		expect(await call(verifier)).toMatchObject({
			location: "/auth/sign-in?google_error=expired",
		});
		expect(beginSession).toHaveBeenCalledTimes(1);
	});

	it("refuses a WebView without the verifier, or with another", async () => {
		const { call } = setup();
		expect(await call(undefined)).toMatchObject({
			location: "/auth/sign-in?google_error=expired",
		});
		const other = setup();
		expect(await other.call(newVerifier())).toMatchObject({
			location: "/auth/sign-in?google_error=expired",
		});
		expect(beginSession).not.toHaveBeenCalled();
	});

	it("refuses a code it never gave", async () => {
		const { verifier, call } = setup();
		expect(await call(verifier, "made-up-code")).toMatchObject({
			location: "/auth/sign-in?google_error=expired",
		});
	});

	it("needs accounts on this server", async () => {
		const { verifier, call } = setup();
		builtIn = null;
		expect(await call(verifier)).toMatchObject({
			location: "/auth/sign-in?google_error=expired",
		});
		expect(beginSession).not.toHaveBeenCalled();
	});
});
