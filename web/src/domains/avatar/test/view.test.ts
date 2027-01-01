import { afterEach, beforeEach, expect, test, vi } from "bun:test";
import { defaultAvatarView, readAvatarView, saveAvatarView } from "../view";

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

test("saved framing is restored and resetting replaces the persisted values", () => {
	expect(readAvatarView("glb-maid")).toEqual(defaultAvatarView);
	saveAvatarView({ zoom: 2.45, x: -0.17, y: 0.09 }, "glb-maid");
	expect(readAvatarView("glb-maid")).toEqual({ zoom: 2.45, x: -0.17, y: 0.09 });
	saveAvatarView(defaultAvatarView, "glb-maid");
	expect(readAvatarView("glb-maid")).toEqual(defaultAvatarView);
});

test.each([
	"{broken",
	"null",
	"[]",
	'"text"',
	"{}",
	'{"zoom":"2","x":0,"y":0}',
	'{"zoom":9,"x":0,"y":0}',
	'{"zoom":0.4,"x":0,"y":0}',
	'{"zoom":2,"x":0.51,"y":0}',
	'{"zoom":2,"x":0,"y":-0.51}',
	'{"zoom":1e400,"x":0,"y":0}',
])("invalid browser data cannot enter the projection: %s", (raw) => {
	saveAvatarView(defaultAvatarView, "glb-maid");
	localStorage.setItem(localStorage.key(0)!, raw);
	expect(readAvatarView("glb-maid")).toEqual(defaultAvatarView);
});

test("walking with the model is kept with the framing, and anything but a yes or no is dropped", () => {
	saveAvatarView({ zoom: 2.6, x: 0, y: 0, walk: true }, "glb-maid");
	expect(readAvatarView("glb-maid")).toEqual({
		zoom: 2.6,
		x: 0,
		y: 0,
		walk: true,
	});
	localStorage.setItem(
		localStorage.key(0)!,
		'{"zoom":2.6,"x":0,"y":0,"walk":"yes"}',
	);
	expect(readAvatarView("glb-maid")).toEqual({ zoom: 2.6, x: 0, y: 0 });
});

test("a hidden model stays hidden with its framing, for that model alone", () => {
	const hidden = { zoom: 2.6, x: 0, y: 0, hidden: true };
	saveAvatarView(hidden, "glb-maid");
	expect(readAvatarView("glb-maid")).toEqual(hidden);
	expect(readAvatarView("glb-batler")).toEqual(defaultAvatarView);
	localStorage.setItem(
		localStorage.key(0)!,
		'{"zoom":2.6,"x":0,"y":0,"hidden":1}',
	);
	expect(readAvatarView("glb-maid")).toEqual({ zoom: 2.6, x: 0, y: 0 });
});

test("blocked or full storage does not throw into the rendering lifecycle", () => {
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw new DOMException("full", "QuotaExceededError");
	});
	expect(() =>
		saveAvatarView({ zoom: 2, x: 0.1, y: 0 }, "glb-maid"),
	).not.toThrow();
	vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
		throw new DOMException("blocked", "SecurityError");
	});
	expect(readAvatarView("glb-maid")).toEqual(defaultAvatarView);
	expect(() => saveAvatarView(defaultAvatarView, "glb-maid")).not.toThrow();
});

test("3D models keep independent views and ignore retired framing", () => {
	const chest = { zoom: 3, x: 0, y: 0 };
	localStorage.setItem(
		"eumenes.avatar.live2d-hiyori.view.v1",
		JSON.stringify(chest),
	);
	expect(readAvatarView("glb-maid")).toEqual(defaultAvatarView);
	saveAvatarView(chest, "glb-batler");
	const face = { zoom: 8, x: 0, y: 0 };
	saveAvatarView(face, "glb-maid");
	expect(readAvatarView("glb-maid")).toEqual(face);
	expect(readAvatarView("glb-batler")).toEqual(chest);
	saveAvatarView({ zoom: 8.01, x: 0, y: 0 }, "glb-maid");
	expect(readAvatarView("glb-maid")).toEqual(defaultAvatarView);
});

test("a shader saved with the framing before it moved to the settings is left out", () => {
	const frame = { zoom: 2.4, x: 0.12, y: -0.08 };
	localStorage.setItem(
		"eumenes.avatar.glb-maid.view.v1",
		JSON.stringify({ ...frame, shading: "anime" }),
	);
	expect(readAvatarView("glb-maid")).toEqual(frame);
});

test("rotation and camera focus persist per model, independently of the other view settings", () => {
	const frame = { zoom: 2.6, x: 0.12, y: 0 };
	const maid = { ...frame, yaw: -60, focusCamera: false };
	const batler = { ...frame, yaw: 60, focusCamera: true };
	saveAvatarView(maid, "glb-maid");
	saveAvatarView(batler, "glb-batler");
	expect(readAvatarView("glb-maid")).toEqual(maid);
	expect(readAvatarView("glb-batler")).toEqual(batler);
	const key = "eumenes.avatar.glb-maid.view.v1";
	for (const yaw of [-61, 61, 0.5, "30", null]) {
		localStorage.setItem(key, JSON.stringify({ ...maid, yaw }));
		expect(readAvatarView("glb-maid")).toEqual({
			...frame,
			focusCamera: false,
		});
	}
	localStorage.setItem(key, JSON.stringify({ ...maid, focusCamera: "false" }));
	expect(readAvatarView("glb-maid")).toEqual({ ...frame, yaw: -60 });
});

test("batler inherits the previous framing until its own view is saved", () => {
	const old = { zoom: 2.6, x: 0.1, y: 0 };
	localStorage.setItem(
		"eumenes.avatar.glb-midnight.view.v1",
		JSON.stringify(old),
	);
	expect(readAvatarView("glb-batler")).toEqual(old);
	expect(readAvatarView("glb-maid")).toEqual(defaultAvatarView);
	saveAvatarView(defaultAvatarView, "glb-batler");
	expect(readAvatarView("glb-batler")).toEqual(defaultAvatarView);
});
