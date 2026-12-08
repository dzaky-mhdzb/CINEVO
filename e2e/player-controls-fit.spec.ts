import { expect, type Page, test } from "@playwright/test";
import { collectRuntimeErrors } from "./errors.ts";

// Every button the control bar holds for a boosted series episode with
// subtitles, on a phone that offers picture-in-picture, by the labels each
// one can wear.
const CONTROLS = [
	["Play", "Pause", "Replay"],
	["Mute", "Unmute"],
	["Volume boost"],
	["Next episode"],
	["Episodes"],
	["Subtitles"],
	["Audio"],
	["Playback speed"],
	["Picture in picture"],
	["Fullscreen", "Exit fullscreen"],
];

interface Box {
	name: string;
	x: number;
	y: number;
	width: number;
	height: number;
}

/**
 * Opens the harness paused with its controls up, and measures the player and
 * each control button in one frame : a phone takes the player fullscreen as
 * it starts, and measuring across that change would compare two layouts.
 */
async function controlBoxes(
	page: Page,
): Promise<{ player: Box; boxes: Box[] }> {
	// Headless mobile Chromium offers no picture-in-picture; Android Chrome
	// does, and its button is one more to fit.
	await page.addInitScript(() => {
		Object.defineProperty(Document.prototype, "pictureInPictureEnabled", {
			configurable: true,
			get: () => true,
		});
	});
	await page.goto(
		"/dev/player?src=/e2e/sample.webm&episodes=1&subs=/e2e/sample.srt&boost=2",
	);
	const player = page.getByRole("region", { name: "Video player" });
	const fullscreen = player.getByRole("button", {
		name: /^(Exit )?fullscreen$/i,
	});
	// The controls mount on the first frame; a pointer moving over the player
	// brings them up, and paused, they stay up.
	await expect(fullscreen).toBeAttached({ timeout: 15_000 });
	await page.evaluate(() => document.querySelector("video")?.pause());
	await player.dispatchEvent("mousemove");
	await expect(fullscreen).toBeVisible();

	return player.evaluate((region, controls) => {
		const box = (element: Element, name: string) => {
			const { x, y, width, height } = element.getBoundingClientRect();
			return { name, x, y, width, height };
		};
		const labelled = (root: Element, labels: string[]) =>
			[...root.querySelectorAll("button")].find((button) =>
				labels.includes(button.getAttribute("aria-label") ?? ""),
			);
		// The control row: the closest box holding both ends of it (the
		// centre cluster has a play button too).
		const last = labelled(region, controls[controls.length - 1]);
		let row = labelled(region, controls[1])?.parentElement ?? null;
		while (row && last && !row.contains(last)) {
			row = row.parentElement;
		}
		const boxes = controls.flatMap((labels) => {
			const button = row && labelled(row, labels);
			return button ? [box(button, labels[0])] : [];
		});
		return { player: box(region, "player"), boxes };
	}, CONTROLS);
}

test.describe("a phone held upright", () => {
	test.use({
		viewport: { width: 360, height: 780 },
		isMobile: true,
		hasTouch: true,
	});

	test("keeps every control on screen, none on top of another", async ({
		page,
	}) => {
		const errors = collectRuntimeErrors(page);
		const { player, boxes } = await controlBoxes(page);

		expect(boxes.map((box) => box.name)).toEqual(
			CONTROLS.map((labels) => labels[0]),
		);
		for (const box of boxes) {
			expect(
				box.x,
				`${box.name} starts inside the player`,
			).toBeGreaterThanOrEqual(player.x);
			expect(
				box.x + box.width,
				`${box.name} ends inside the player`,
			).toBeLessThanOrEqual(player.x + player.width);
		}
		for (const [index, a] of boxes.entries()) {
			for (const b of boxes.slice(index + 1)) {
				const apart =
					a.x + a.width <= b.x ||
					b.x + b.width <= a.x ||
					a.y + a.height <= b.y ||
					b.y + b.height <= a.y;
				expect(apart, `${a.name} and ${b.name} overlap`).toBe(true);
			}
		}
		expect(errors, "runtime errors").toEqual([]);
	});
});

test.describe("a phone on its side", () => {
	test.use({
		viewport: { width: 844, height: 390 },
		isMobile: true,
		hasTouch: true,
	});

	test("keeps the controls on one line", async ({ page }) => {
		const errors = collectRuntimeErrors(page);
		const { boxes } = await controlBoxes(page);

		expect(boxes).toHaveLength(CONTROLS.length);
		const middles = boxes.map((box) => box.y + box.height / 2);
		expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(4);
		expect(errors, "runtime errors").toEqual([]);
	});
});
