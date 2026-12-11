import { describe, expect, it } from "vitest";
import { type Box, pickNext } from "./spatial.ts";

function box(left: number, top: number, width = 100, height = 150): Box {
	return { left, top, right: left + width, bottom: top + height };
}

// A 3×2 poster grid, 20px gutters, plus a wide button above it.
const grid = [
	box(0, 0),
	box(120, 0),
	box(240, 0),
	box(0, 170),
	box(120, 170),
	box(240, 170),
];

describe("pickNext", () => {
	it("moves along a row and down a column", () => {
		expect(pickNext(grid[0], grid, "right")).toBe(1);
		expect(pickNext(grid[1], grid, "left")).toBe(0);
		expect(pickNext(grid[1], grid, "down")).toBe(4);
		expect(pickNext(grid[4], grid, "up")).toBe(1);
	});

	it("finds nothing past the edge", () => {
		expect(pickNext(grid[2], grid, "right")).toBe(-1);
		expect(pickNext(grid[0], grid, "up")).toBe(-1);
	});

	it("prefers the one straight ahead to a nearer one off to the side", () => {
		const from = box(0, 0);
		const straight = box(0, 300);
		const diagonal = box(150, 160);
		expect(pickNext(from, [diagonal, straight], "down")).toBe(1);
	});

	it("reaches a carousel item scrolled out of view", () => {
		const offscreen = box(2000, 0);
		expect(pickNext(grid[2], [...grid, offscreen], "right")).toBe(6);
	});

	it("goes from a wide button to the item under its middle", () => {
		const button = box(0, -80, 340, 40);
		expect(pickNext(button, grid, "down")).toBe(1);
		expect(pickNext(grid[1], [button], "up")).toBe(0);
	});
});
