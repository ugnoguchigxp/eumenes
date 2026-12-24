import type { WebGLRenderer } from "three";
import { expect, test, vi } from "bun:test";
import { defaultAvatarView } from "../../../domains/avatar";
import type {
	AvatarShaderPlugin,
	AvatarShadingController,
} from "../../../domains/avatar-shader-core";
import { visionShaderId } from "../../../domains/avatar-shader-vision";
import { createFigureLook } from "./figureLook";

const view = { ...defaultAvatarView, shading: "anime" };
const settled = () => new Promise((resolve) => setTimeout(resolve));

function fixture() {
	const abort = new AbortController();
	const setShading = Object.assign(vi.fn(), {
		prepare: vi.fn(async () => {}),
		resolve: (id?: string) => ({ id: id ?? "standard" }) as AvatarShaderPlugin,
	});
	const ship = {
		active: false,
		prepare: vi.fn(async () => {}),
		draw: vi.fn(),
	};
	const paint = vi.fn();
	/** Programs that are still being made. */
	const waiting: (() => void)[] = [];
	const look = createFigureLook({
		gl: {} as WebGLRenderer,
		signal: abort.signal,
		setShading: setShading as unknown as AvatarShadingController,
		props: ship,
		compileAhead: (_, paint) => {
			paint();
			return new Promise<void>((resolve) => waiting.push(resolve));
		},
		paint,
	});
	return {
		abort,
		setShading,
		ship,
		paint,
		look,
		shown: (settled = false) => look.figure(view, settled).id,
		made: async () => {
			await settled();
			for (const go of waiting.splice(0)) go();
			await settled();
		},
	};
}

test("the look before a vision stays until its programs are ready, and comes back at once", async () => {
	const { look, setShading, ship, paint, shown, made } = fixture();
	const redraw = vi.fn();
	expect(shown()).toBe("anime");
	look.setVision("code", redraw);
	look.setVision("code", redraw);
	await settled();
	expect(setShading.prepare).toHaveBeenCalledExactlyOnceWith(
		visionShaderId("code"),
	);
	expect(ship.prepare).toHaveBeenCalledOnce();
	// Drawn once unseen, and the look shown now put back.
	expect(paint).toHaveBeenCalledOnce();
	expect(setShading).toHaveBeenLastCalledWith("anime");
	expect(shown()).toBe("anime");
	await made();
	expect(redraw).toHaveBeenCalledOnce();
	expect([shown(), look.shadingOfProps()]).toEqual([
		visionShaderId("code"),
		visionShaderId("code"),
	]);
	look.setVision("none", redraw);
	expect(shown()).toBe("anime");
});

test("a vision given up while it was made never shows", async () => {
	const { look, shown, made, abort } = fixture();
	const redraw = vi.fn();
	look.setVision("code", redraw);
	await settled();
	look.setVision("wireframe", redraw);
	await made();
	expect(shown()).toBe(visionShaderId("wireframe"));
	expect(redraw).toHaveBeenCalledOnce();
	look.setVision("code", redraw);
	look.setVision("none", redraw);
	await made();
	expect(shown()).toBe("anime");
	look.setVision("code", redraw);
	abort.abort();
	await made();
	expect(shown()).toBe("anime");
	expect(redraw).toHaveBeenCalledOnce();
});

test("a figure given up while a vision was made for its ship draws nothing more", async () => {
	const { abort, look, paint } = fixture();
	const draw = vi.fn();
	const going = look.rehearse(draw, async () => {});
	abort.abort();
	await going;
	expect(draw).not.toHaveBeenCalled();
	expect(paint).not.toHaveBeenCalled();
});

test("a vision comes before the theme's hologram, which is back after it once its projector is there", async () => {
	const { look, shown, made } = fixture();
	look.setThemed("hologram");
	// The hologram waits for its projector, and stays once it has been shown.
	expect([shown(), shown(true), shown()]).toEqual([
		"anime",
		"hologram",
		"hologram",
	]);
	// The pilot of the ship is never one.
	expect(look.shadingOfProps()).toBe("anime");
	look.setVision("code", vi.fn());
	await made();
	expect([shown(), shown(true)]).toEqual([
		visionShaderId("code"),
		visionShaderId("code"),
	]);
	// Its projector may have to come first: until then the vision stays.
	look.setVision("none", vi.fn());
	expect([shown(), shown(true), shown()]).toEqual([
		visionShaderId("code"),
		"hologram",
		"hologram",
	]);
	look.setThemed(null);
	expect([shown(), shown(true)]).toEqual(["anime", "anime"]);
});

test("another shading chosen in the theme shows at once on the figure and its ship, and stays until the hologram is ready again", () => {
	const { look, shown } = fixture();
	look.setThemed("hologram");
	shown(true);
	look.setThemed("clay");
	expect([shown(), look.shadingOfProps()]).toEqual(["clay", "clay"]);
	look.setThemed("hologram");
	expect([shown(), look.shadingOfProps()]).toEqual(["clay", "anime"]);
	expect(shown(true)).toBe("hologram");
});

test("a vision that could not be made leaves the look before it, and is tried again when chosen anew", async () => {
	const { look, setShading, shown, made } = fixture();
	const redraw = vi.fn();
	setShading.prepare.mockRejectedValueOnce(new Error("offline"));
	look.setVision("wireframe", redraw);
	await made();
	look.setVision("wireframe", redraw);
	await made();
	expect(shown()).toBe("anime");
	expect(setShading.prepare).toHaveBeenCalledOnce();
	expect(redraw).not.toHaveBeenCalled();
	look.setVision("none", redraw);
	look.setVision("wireframe", redraw);
	await made();
	expect(shown()).toBe(visionShaderId("wireframe"));
	// The ship comes all the same.
	const draw = vi.fn();
	const ship = look.rehearse(draw, () => Promise.reject(new Error("offline")));
	await made();
	await ship;
	expect(draw).toHaveBeenCalledOnce();
});

test("a ship is made ready in the vision that is shown as well, while another is asked for", async () => {
	const { look, made } = fixture();
	look.setVision("voxel", vi.fn());
	await made();
	look.setVision("code", vi.fn());
	const prepare = vi.fn(async (_shading: string) => {});
	const draw = vi.fn();
	const ship = look.rehearse(draw, prepare);
	await settled();
	expect(prepare.mock.calls.flat().sort()).toEqual([
		visionShaderId("code"),
		visionShaderId("voxel"),
	]);
	expect(draw.mock.calls.map(([shading]) => shading)).toEqual([
		visionShaderId("code"),
		visionShaderId("voxel"),
	]);
	await made();
	await ship;
});

test("a ship that comes while a vision is being made is made ready in it too, and is left as it is shown", async () => {
	const { look, setShading, shown, made } = fixture();
	look.setThemed("hologram");
	expect(shown()).toBe("anime");
	look.setVision("code", vi.fn());
	const draw = vi.fn();
	const ship = look.rehearse(draw, async () => {});
	await settled();
	expect(draw.mock.calls.map(([shading]) => shading)).toEqual([
		visionShaderId("code"),
		"anime",
	]);
	// The figure is made ready as the hologram it will be.
	expect(setShading).toHaveBeenCalledWith("hologram");
	expect(setShading).toHaveBeenLastCalledWith("anime");
	await made();
	await ship;
	expect(shown(true)).toBe(visionShaderId("code"));
});

test("chosen in place of a shading, a vision leaves the figure and its ship in that shading until it is ready", async () => {
	const { look, made } = fixture();
	const own = { ...defaultAvatarView };
	const both = (next: typeof view | typeof own) => [
		look.figure(next, true).id,
		look.shadingOfProps(),
	];
	expect(both(view)).toEqual(["anime", "anime"]);
	look.setVision("voxel", vi.fn());
	expect(both(own)).toEqual(["anime", "anime"]);
	await made();
	const voxel = visionShaderId("voxel");
	expect(both(own)).toEqual([voxel, voxel]);
	// Another shading shows at once.
	look.setVision("none", vi.fn());
	expect(both({ ...view, shading: "clay" })).toEqual(["clay", "clay"]);
	// Out of the theme's hologram, whose pilot is none.
	look.setThemed("hologram");
	expect(both(view)).toEqual(["hologram", "anime"]);
	look.setVision("code", vi.fn());
	look.setThemed(null);
	expect(both(own)).toEqual(["hologram", "anime"]);
	await made();
	expect(both(own)).toEqual([visionShaderId("code"), visionShaderId("code")]);
});
