import { expect, test } from "bun:test";
import {
	BufferGeometry,
	Camera,
	Mesh,
	MeshBasicMaterial,
	Scene,
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";
import { compileAhead, drawAhead } from "../src/parts/compile-ahead";

/** A renderer that makes one program, which is ready when the test says so. */
function fake() {
	const state = { ready: false, asked: 0, used: 0 };
	const program = {
		isReady: () => (state.asked++, state.ready),
		getUniforms: () => state.used++,
	};
	const programs: unknown[] = [];
	const render = () => {};
	const clear = () => {};
	const renderer = {
		info: { programs },
		render,
		clear,
		compile: () => programs.push(program),
		getRenderTarget: () => null,
		getContext: () => ({ fenceSync: () => null }),
	};
	return {
		state,
		programs,
		restored: () => renderer.render === render && renderer.clear === clear,
		renderer: renderer as unknown as WebGLRenderer,
	};
}
const rest = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("programs are waited for, then used once each", async () => {
	const { state, renderer, restored } = fake();
	const scene = new Scene();
	const made = compileAhead(renderer, () => {
		renderer.clear();
		renderer.render(scene, new Camera());
	});
	expect(restored()).toBe(true);
	await rest(30);
	expect(state.used).toBe(0);
	state.ready = true;
	expect((await made).map((pass) => pass.scene)).toEqual([scene]);
	expect(state.used).toBe(1);
});

test("leaving the theme while its programs are being made ends the wait", async () => {
	const { state, programs, renderer } = fake();
	const made = compileAhead(renderer, () =>
		renderer.render(new Scene(), new Camera()),
	);
	await rest(20);
	programs.length = 0;
	expect(await made).toEqual([]);
	const { asked } = state;
	await rest(30);
	expect(state.asked).toBe(asked);
	expect(state.used).toBe(0);
});

test("the renderer draws again even if preparing fails", async () => {
	const { renderer, restored } = fake();
	await expect(
		compileAhead(renderer, () => {
			throw new Error("no");
		}),
	).rejects.toThrow("no");
	expect(restored()).toBe(true);
});

test("what is disposed of while it is drawn ahead is drawn no more", async () => {
	const { state, renderer } = fake();
	state.ready = true;
	const scene = new Scene();
	const materials = Array.from({ length: 6 }, () => new MeshBasicMaterial());
	for (const material of materials)
		scene.add(new Mesh(new BufferGeometry(), material));
	let drawn = 0;
	/** Drawn so many times, the theme is left while the card is waited for. */
	let leaveAfter = Infinity;
	const leave = () => materials.forEach((material) => material.dispose());
	Object.assign(renderer, {
		shadowMap: { enabled: false },
		getRenderTarget: () => new WebGLRenderTarget(8, 8),
		setRenderTarget: () => {},
		render: () => {
			if (++drawn === leaveAfter) queueMicrotask(leave);
		},
	});
	const draw = () => renderer.render(scene, new Camera());
	await drawAhead(renderer, draw);
	expect(drawn).toBe(6);
	drawn = 0;
	leaveAfter = 1;
	await drawAhead(renderer, draw);
	expect(drawn).toBe(1);
});
