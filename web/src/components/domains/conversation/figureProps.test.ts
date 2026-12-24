import { expect, test, vi } from "bun:test";
import { defaultAvatarView } from "../../../domains/avatar";
import type { AvatarShadingController } from "../../../domains/avatar-shader-core";
import { visionShaderId } from "../../../domains/avatar-shader-vision";
import { createFigureProps, type AskedLook } from "./figureProps";

const settled = () => new Promise((resolve) => setTimeout(resolve));

function fixture() {
	const abort = new AbortController();
	const kept = () => ({
		active: false,
		missing: false,
		prepare: vi.fn(async () => {}),
		ask: vi.fn(async (_frame: unknown, _redraw: () => void) => {}),
		draw: vi.fn(),
		dispose: vi.fn(),
	});
	const [ship, projector] = [kept(), kept()];
	const setShading = Object.assign(vi.fn(), {
		prepare: vi.fn(async (_id: string) => {}),
		resolve: (id?: string) => ({ id: id ?? "standard" }),
	});
	/** Programs that are still being made. */
	const waiting: (() => void)[] = [];
	const props = createFigureProps({
		host: document.createElement("div"),
		signal: abort.signal,
		stage: {
			gl: { domElement: document.createElement("canvas") },
			actors: {
				createFlightStage: () => ship,
				createProjectorStage: () => projector,
				compileAhead: (_: unknown, paint: () => void) => {
					paint();
					return new Promise<void>((resolve) => waiting.push(resolve));
				},
			},
		} as never,
		asset: {} as never,
		flies: true,
		figure: {} as never,
		setShading: setShading as unknown as AvatarShadingController,
		paint: vi.fn(),
	});
	return {
		abort,
		ship,
		projector,
		setShading,
		props,
		async made() {
			await settled();
			for (const go of waiting.splice(0)) go();
			await settled();
		},
	};
}

const plain = (): AskedLook => ({
	view: defaultAvatarView,
	projection: { shading: null, projector: false },
	vision: "none",
});

test("a figure is ready only for the look the other one is asked for by then", async () => {
	const { props, ship, setShading, made } = fixture();
	const other = plain();
	const ready = vi.fn();
	void props.takeOver(other).then(ready);
	await settled();
	// Both are chosen while it is still being made for the look before.
	const flight = {} as NonNullable<AskedLook["flight"]>;
	Object.assign(other, { vision: "code", flight });
	await made();
	expect(ready).not.toHaveBeenCalled();
	expect(ship.ask).toHaveBeenLastCalledWith(flight, expect.any(Function));
	expect(setShading.prepare).toHaveBeenLastCalledWith(visionShaderId("code"));
	for (let i = 0; i < 3; i++) await made();
	expect(ready).toHaveBeenCalledOnce();
	expect(props.asked).toMatchObject({ vision: "code", flight });
});

test("a figure given up meanwhile does not go on", async () => {
	const { abort, props, made } = fixture();
	const taken = props.takeOver(plain());
	const given = expect(taken).rejects.toThrow();
	await settled();
	abort.abort();
	await made();
	await given;
});

test("the projector goes together with the hologram: once the vision chosen for it is ready", async () => {
	const { props, projector, made } = fixture();
	const redraw = vi.fn();
	const asked = () => !!projector.ask.mock.lastCall?.[0];
	props.setProjection({ shading: "hologram", projector: true }, redraw);
	expect(asked()).toBe(true);
	const without = { shading: null, projector: false };
	void props.setVision("code", redraw);
	props.setProjection(without, redraw);
	expect(asked()).toBe(true);
	await made();
	expect(redraw).toHaveBeenCalledOnce();
	props.setProjection(without, redraw);
	expect(asked()).toBe(false);
	// A shading takes it away at once.
	void props.setVision("none", redraw);
	props.setProjection({ shading: "hologram", projector: true }, redraw);
	props.setProjection(without, redraw);
	expect(asked()).toBe(false);
});
