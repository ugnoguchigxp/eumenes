import { expect, test } from "bun:test";
import { Camera, type WebGLRenderer } from "three";
import type { Vec3 } from "../src/themes/space/camera";
import type { Layout } from "../src/themes/space/layout";
import { createGrain, planeGeometry } from "../src/themes/space/passes";
import { createSky } from "../src/themes/space/sky";
import { createSystem, type StarSystem } from "../src/themes/space/systems";

/** The sky with a renderer that only notes how large the picture is that each strip goes into. */
function painted() {
	const strips: number[] = [];
	let size = 0;
	const renderer = {
		setRenderTarget: (target: { width: number } | null) => {
			size = target?.width ?? 0;
		},
		render: () => strips.push(size),
	} as unknown as WebGLRenderer;
	const sky = createSky(renderer, planeGeometry(), createGrain(), new Camera());
	return {
		sky,
		/** The strips of this frame: how many of the coarse sky, how many of the fine one. */
		frame(
			system: StarSystem,
			sunward: Vec3,
			...rest: [covered: boolean, due: number, still: boolean]
		) {
			strips.length = 0;
			// Of where everything stands the sky asks only for the star and for what lies in it.
			const layout = {
				sun: { at: sunward },
				things: system.things.map(() => [0, 0, 1]),
			} as unknown as Layout;
			sky.follow(system, layout, ...rest);
			const coarse = strips.filter((width) => width < 1024).length;
			return { coarse, fine: strips.length - coarse };
		},
	};
}
const first = createSystem(3, 0, true);
const second = createSystem(3, 1, true);
const star: Vec3 = [0.6, 0, 0.8];
/** All of the fine sky, in strips. */
const whole = 96;

function finish({ frame }: ReturnType<typeof painted>, towards: Vec3) {
	let fine = 0;
	for (let i = 0; i < 200; i++)
		fine += frame(first, towards, false, 0, false).fine;
	return fine;
}

test("the first sky shows coarse at once and is then worked out strip by strip", () => {
	const made = painted();
	const { coarse, fine } = made.frame(first, star, false, 0, false);
	expect(coarse).toBe(6);
	expect(fine).toBeLessThanOrEqual(2);
	expect(fine + finish(made, star)).toBe(whole);
	expect(made.frame(first, star, false, 0, false)).toEqual({
		coarse: 0,
		fine: 0,
	});
});

test("where another shape of the area moves the star, the sky is worked out again", () => {
	const made = painted();
	finish(made, star);
	// Hardly moved: the glow on the dust is where it was.
	expect(made.frame(first, [0.6001, 0, 0.7999], false, 0, false).fine).toBe(0);
	const moved: Vec3 = [0.8, 0, 0.6];
	const { coarse, fine } = made.frame(first, moved, false, 0, false);
	expect(coarse).toBe(6);
	expect(fine + finish(made, moved)).toBe(whole);
	// A still picture has no later frame.
	expect(made.frame(first, star, false, 0, true)).toEqual({
		coarse: 0,
		fine: whole,
	});
});

test("a new system's sky waits for the tunnel, and is done before it opens", () => {
	const made = painted();
	finish(made, star);
	expect(made.frame(second, star, false, 0, false)).toEqual({
		coarse: 0,
		fine: 0,
	});
	let fine = 0;
	for (let i = 1; i <= 10; i++) {
		const now = made.frame(second, star, true, i / 10, false);
		expect(now.coarse).toBe(0);
		fine += now.fine;
	}
	expect(fine).toBe(whole);
});
