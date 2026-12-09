// Fetches the built-in profile avatars into src/lib/backend/avatars/: faces in
// DiceBear's "Moods" style (https://www.dicebear.com/styles/moods/, CC0 1.0).
// The same seed gives the same face, so a rerun only changes what the seeds or
// the style version change.
//
//   bun scripts/avatars.ts
import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { write } from "bun";

const STYLE_URL = "https://api.dicebear.com/11.x/moods/svg";

/** One per avatar, in picker order; the seed is also the avatar's name. */
const SEEDS = [
	"Dilara",
	"Isabel",
	"Cora",
	"Esme",
	"Brody",
	"Ella",
	"Alma",
	"Ruben",
	"Felix",
	"Luna",
	"Raka",
	"Nadia",
	"Bima",
	"Sari",
	"Kiko",
	"Momo",
];

const dir = join(import.meta.dir, "..", "src", "lib", "backend", "avatars");
await mkdir(dir, { recursive: true });
for (const name of await readdir(dir)) {
	if (name.endsWith(".svg")) {
		await rm(join(dir, name));
	}
}

for (const seed of SEEDS) {
	const response = await fetch(`${STYLE_URL}?seed=${encodeURIComponent(seed)}`);
	if (!response.ok) {
		throw new Error(`${seed}: HTTP ${response.status}`);
	}
	// One trailing newline, as the end-of-file hook wants.
	const svg = `${(await response.text()).trimEnd()}\n`;
	await write(join(dir, `${seed.toLowerCase()}.svg`), svg);
}
console.log(`${SEEDS.length} avatars in ${dir}`);
