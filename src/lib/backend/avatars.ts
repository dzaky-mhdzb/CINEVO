import type { AvatarCatalogEntry } from "#lib/nuvio/types.js";

/**
 * The built-in profile avatars: faces in DiceBear's "Moods" style (CC0 1.0),
 * one SVG each in `./avatars/`, fetched by `bun scripts/avatars.ts`.
 */
const FILES = import.meta.glob<string>("./avatars/*.svg", {
	query: "?raw",
	import: "default",
	eager: true,
});

interface Avatar {
	id: string;
	name: string;
	svg: string;
	background: string;
	/** Offered in the picker; a retired id still renders for the profiles that kept it. */
	active: boolean;
}

/** The face's own background, so the picker tile matches it before it loads. */
function backgroundOf(svg: string): string {
	const fill = /<rect width="100" height="100" fill="(#[0-9a-f]{6})"/i.exec(
		svg,
	)?.[1];
	return (fill ?? "#1E293B").toUpperCase();
}

const FACES: Avatar[] = Object.entries(FILES)
	.map(([path, svg]) => {
		const seed = path.slice(path.lastIndexOf("/") + 1, -".svg".length);
		return {
			id: `moods_${seed}`,
			name: seed.charAt(0).toUpperCase() + seed.slice(1),
			svg,
			background: backgroundOf(svg),
			active: true,
		};
	})
	.sort((a, b) => a.name.localeCompare(b.name));

/**
 * The shape avatars these faces replaced. Profiles saved before still name
 * them, so each id keeps answering with a face of its own.
 */
const RETIRED_IDS = [
	"builtin_sun",
	"builtin_moon",
	"builtin_peak",
	"builtin_diamond",
	"builtin_rings",
	"builtin_waves",
	"builtin_bloom",
	"builtin_stripes",
	"builtin_grid",
	"builtin_spark",
];

const AVATARS: Avatar[] = [
	...FACES,
	...RETIRED_IDS.flatMap((id, index) => {
		const face = FACES[index % FACES.length];
		return face ? [{ ...face, id, active: false }] : [];
	}),
];

const CREATED_AT = "2026-11-01T00:00:00.000Z";

function storagePath(avatar: Avatar): string {
	return `built-in/${avatar.id}.svg`;
}

export function avatarCatalog(): AvatarCatalogEntry[] {
	return AVATARS.map((avatar, index) => ({
		id: avatar.id,
		display_name: avatar.name,
		storage_path: storagePath(avatar),
		category: "shape",
		sort_order: index,
		is_active: avatar.active,
		bg_color: avatar.background,
		created_at: CREATED_AT,
	}));
}

export function avatarSvg(path: string): string | null {
	return AVATARS.find((entry) => storagePath(entry) === path)?.svg ?? null;
}
