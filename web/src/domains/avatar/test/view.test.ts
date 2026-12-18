import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { defaultAvatarView, readAvatarView, saveAvatarView } from "../view";

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

test("saved framing is restored and resetting replaces the persisted values", () => {
	expect(readAvatarView()).toEqual(defaultAvatarView);
	saveAvatarView({ zoom: 2.45, x: -0.17, y: 0.09 });
	expect(readAvatarView()).toEqual({ zoom: 2.45, x: -0.17, y: 0.09 });
	saveAvatarView(defaultAvatarView);
	expect(readAvatarView()).toEqual(defaultAvatarView);
});

test.each([
	"{broken",
	"null",
	"[]",
	'"text"',
	"{}",
	'{"zoom":"2","x":0,"y":0}',
	'{"zoom":4,"x":0,"y":0}',
	'{"zoom":0.4,"x":0,"y":0}',
	'{"zoom":2,"x":0.51,"y":0}',
	'{"zoom":2,"x":0,"y":-0.51}',
	'{"zoom":1e400,"x":0,"y":0}',
])("invalid browser data cannot enter the projection: %s", (raw) => {
	saveAvatarView(defaultAvatarView);
	localStorage.setItem(localStorage.key(0)!, raw);
	expect(readAvatarView()).toEqual(defaultAvatarView);
});

test("blocked or full storage does not throw into the rendering lifecycle", () => {
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw new DOMException("full", "QuotaExceededError");
	});
	expect(() => saveAvatarView({ zoom: 2, x: 0.1, y: 0 })).not.toThrow();
	vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
		throw new DOMException("blocked", "SecurityError");
	});
	expect(readAvatarView()).toEqual(defaultAvatarView);
	expect(() => saveAvatarView(defaultAvatarView)).not.toThrow();
});

test("model views are independent and Live2D keeps its existing storage key", () => {
	const chest = { zoom: 3, x: 0, y: 0 };
	saveAvatarView(chest, "glb-midnight");
	expect(readAvatarView("glb-midnight")).toEqual(chest);
	expect(readAvatarView("glb-maid")).toEqual(defaultAvatarView);
	expect(readAvatarView()).toEqual(defaultAvatarView);
	// 3D models zoom in to a face close-up; Live2D keeps its limit.
	const face = { zoom: 8, x: 0, y: 0 };
	saveAvatarView(face, "glb-maid");
	saveAvatarView(face);
	expect(readAvatarView("glb-maid")).toEqual(face);
	expect(readAvatarView()).toEqual(defaultAvatarView);
	saveAvatarView({ zoom: 8.01, x: 0, y: 0 }, "glb-maid");
	expect(readAvatarView("glb-maid")).toEqual(defaultAvatarView);
});

test("only GLB views restore a recognized shader, independently of framing", () => {
	const allowed = ["standard", "anime", "plush", "manga", "hologram", "clay"];
	const frame = { zoom: 2.4, x: 0.12, y: -0.08 };
	const anime = { ...frame, shading: "anime" } as const;
	saveAvatarView(anime, "glb-maid");
	saveAvatarView(frame, "glb-midnight");
	saveAvatarView(anime);
	expect(readAvatarView("glb-maid", allowed)).toEqual(anime);
	expect(readAvatarView("glb-midnight", allowed)).toEqual(frame);
	expect(readAvatarView(undefined, allowed)).toEqual(frame);
	const plush = { ...frame, shading: "plush" } as const;
	saveAvatarView(plush, "glb-midnight");
	saveAvatarView(plush);
	expect(readAvatarView("glb-midnight", allowed)).toEqual(plush);
	expect(readAvatarView("glb-maid", allowed)).toEqual(anime);
	expect(readAvatarView(undefined, allowed)).toEqual(frame);
	const standard = { ...frame, shading: "standard" } as const;
	saveAvatarView(standard, "glb-maid");
	expect(readAvatarView("glb-maid", allowed)).toEqual(standard);
	// A shader removed from the registry drops only shading and keeps framing.
	expect(readAvatarView("glb-midnight", ["standard", "anime"])).toEqual(frame);
	localStorage.setItem(
		"eumenes.avatar.glb-maid.view.v1",
		JSON.stringify({ ...frame, shading: "unknown" }),
	);
	expect(readAvatarView("glb-maid", allowed)).toEqual(frame);
});
