import {
	Matrix4,
	type OrthographicCamera,
	Vector3,
	type WebGLRenderer,
} from "three";
import { expect, test } from "bun:test";
import { createSunShadows } from "../src/parts/sun-shadows";
import { defaultTrainChoice } from "../src/themes/train/environment";
import { trainShadowMap } from "../src/themes/train/shadows";
import { atmosphere, inputsOf } from "../src/parts/climate/atmosphere";
import { walkShadowMap } from "../src/themes/walk/shadows";

const at = (hour: number, minute = 0, second = 0) =>
	atmosphere(
		inputsOf(new Date(2026, 6, 1, hour, minute, second), defaultTrainChoice),
	);

/** A stand-in for the renderer: every target is whole, and nothing is drawn. */
function renderer() {
	const drawn: OrthographicCamera[] = [];
	return {
		drawn,
		capabilities: { isWebGL2: true },
		autoClear: false,
		getContext: () => ({
			FRAMEBUFFER: 0,
			FRAMEBUFFER_COMPLETE: 1,
			checkFramebufferStatus: () => 1,
		}),
		getRenderTarget: () => null,
		setRenderTarget: () => {},
		render: (_: unknown, camera: OrthographicCamera) => drawn.push(camera),
	};
}

function shadowsOf(map: typeof walkShadowMap) {
	const shared = {
		uShadowMap: { value: null as unknown },
		uShadowMatrix: { value: new Matrix4() },
		uShadowStrength: { value: 0 },
	};
	const stand = renderer();
	const shadows = createSunShadows(
		stand as unknown as WebGLRenderer,
		shared,
		map,
	);
	/** Where a place in the land falls on the map, in texels, the eye being `eye`. */
	const texelsOf = (
		light: ReturnType<typeof at>,
		place: Vector3,
		eye: Vector3,
		origin: Vector3,
	) => {
		if (!shadows.aim(light, eye.clone().sub(origin), origin)) return null;
		shadows.draw();
		const on = place
			.clone()
			.sub(origin)
			.applyMatrix4(shared.uShadowMatrix.value);
		return [on.x, on.y].map((x) => (x * 0.5 + 0.5) * map.size);
	};
	return { shared, stand, texelsOf };
}
/** How far a number is from the nearest whole one. */
const off = (x: number) => Math.abs(x - Math.round(x));

test.each([
	["walk", walkShadowMap],
	["train", trainShadowMap],
] as const)(
	"the %s's shadow map keeps its texels on the ground as the eye goes on",
	(_, map) => {
		const { texelsOf } = shadowsOf(map);
		const light = at(10);
		const place = new Vector3(5204, 131, -3);
		const origin = new Vector3(5200, 0, 0);
		const first = texelsOf(light, place, new Vector3(5190, 132, -8), origin)!;
		for (const step of [0.013, 0.4, 1.7, 5.3]) {
			const eye = new Vector3(5190 + step, 132 + step * 0.05, -8 + step * 0.3);
			const next = texelsOf(light, place, eye, origin)!;
			next.forEach((x, i) => expect(off(x - first[i]!)).toBeLessThan(0.002));
			// The same when places come to be counted from elsewhere.
			const moved = texelsOf(light, place, eye, new Vector3(5100, 0, 100))!;
			moved.forEach((x, i) => expect(off(x - first[i]!)).toBeLessThan(0.002));
		}
	},
);

test("the sun's own slow turn does not sweep the texels over the ground, however far from the start", () => {
	const { texelsOf } = shadowsOf(walkShadowMap);
	const eye = new Vector3(48000, 320, -21000);
	const origin = new Vector3(48000, 0, -21000);
	// (The middle of the map, where the turn itself moves nothing.)
	const now = texelsOf(at(10), eye, eye, origin)!;
	const later = texelsOf(at(10, 0, 1), eye, eye, origin)!;
	later.forEach((x, i) => expect(off(x - now[i]!)).toBeLessThan(0.15));
});

test("no shadows are drawn at night or under thick cloud", () => {
	const { texelsOf, shared, stand } = shadowsOf(walkShadowMap);
	const eye = new Vector3();
	expect(texelsOf(at(23), eye, eye, eye)).toBeNull();
	expect(shared.uShadowStrength.value).toBe(0);
	expect(stand.drawn).toHaveLength(0);
	expect(texelsOf(at(12), eye, eye, eye)).not.toBeNull();
	expect(shared.uShadowStrength.value).toBeGreaterThan(0.3);
});
