// Written by the `swLazyChunks` plugin in `vite.config.ts`: the client chunks
// (paths like `$app/manifest`'s, without a leading slash) kept out of the
// install-time precache.
declare module "virtual:sw-lazy-chunks" {
	const lazy: string[];
	export default lazy;
}
