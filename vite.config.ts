import { paraglideVitePlugin } from "@inlang/paraglide-js";
import adapter from "@sveltejs/adapter-bun";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

const LAZY_CHUNKS = "virtual:sw-lazy-chunks";
const LAZY_MODULE =
	/[\\/]node_modules[\\/](?:mediabunny|@mediabunny[\\/][^\\/]+)[\\/]/;

/**
 * The client chunks the service worker leaves out of its install-time
 * precache: the in-browser transmuxer (mediabunny and its AC3/DTS decoders,
 * ~830 KB gzipped), which only a stream the browser can't play loads. Taken
 * from the client build, which finishes before the worker's, and handed to the
 * worker as `virtual:sw-lazy-chunks`. Empty in dev, like `$app/manifest`.
 */
function swLazyChunks(): Plugin {
	let lazy: string[] = [];
	return {
		name: "cinevo:sw-lazy-chunks",
		buildStart() {
			if (this.environment.name === "client") {
				lazy = [];
			}
		},
		generateBundle(_options, bundle) {
			if (this.environment.name !== "client") {
				return;
			}
			for (const output of Object.values(bundle)) {
				if (
					output.type === "chunk" &&
					output.moduleIds.some((id) => LAZY_MODULE.test(id))
				) {
					lazy.push(output.fileName);
				}
			}
		},
		resolveId(id) {
			if (id === LAZY_CHUNKS) {
				return `\0${LAZY_CHUNKS}`;
			}
		},
		load(id) {
			if (id === `\0${LAZY_CHUNKS}`) {
				return `export default ${JSON.stringify(lazy)};`;
			}
		},
	};
}

export default defineConfig({
	plugins: [
		swLazyChunks(),
		paraglideVitePlugin({
			project: "./project.inlang",
			outdir: "./src/lib/i18n/paraglide",
			// No locale in the URL: the cookie the settings page writes, then
			// (client only) the `<html lang>` the server rendered, so hydration
			// agrees with SSR (`#lib/i18n/client.ts`), then the browser's languages
			// (Accept-Language on the server), then English.
			// Mirrored by the `i18n` script (used by `check`) : keep them in sync.
			strategy: [
				"cookie",
				"custom-htmlLang",
				"preferredLanguage",
				"baseLocale",
			],
		}),
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes("node_modules") ? undefined : true,
				experimental: { async: true },
			},
			adapter: adapter({
				buildOptions: {
					compile: true,
				},
			}),
			// No fixed origin, so one published image serves any URL: the adapter
			// takes it from each request, the scheme from the browser's `Origin`
			// when it names this host (`patches/`, docs/configuration.md).
			// `relative: false`: otherwise `resolve()` returns a request-relative
			// path during SSR (`../settings`) and every `pathname === resolve(…)`
			// check is false until hydration.
			paths: { relative: false },
			experimental: {
				remoteFunctions: true,
				// Off: a hover preload's speculative render can write Svelte's
				// UNINITIALIZED symbol into the DOM ("Cannot convert a Symbol value
				// to a string", sveltejs/svelte#18811) and leave later updates
				// uncommitted. Hover still preloads data. Re-enable once fixed.
				forkPreloads: false,
			},
		}),
	],
});
