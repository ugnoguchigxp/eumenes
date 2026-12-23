import {
	Light,
	Mesh,
	Line,
	Points,
	type Camera,
	type Material,
	type Object3D,
	type Scene,
	type WebGLRenderer,
	type WebGLRenderTarget,
} from "three";

/** Gives the page its turn. */
export const pause = () => new Promise((resolve) => setTimeout(resolve, 4));
/** The page gets its turn after this many milliseconds of preparing. */
const turn = 8;
/** A wait longer than this says that the card has real work to do: one thing at a time, then. */
const long = 40;
/** A layer nothing else is on. */
const alone = 31;

/** Those that at the moment draw nothing and only prepare what they are asked to draw. */
const preparing = new WeakSet<WebGLRenderer>();
/** Whether what is drawn now is only prepared (compileAhead): once each is enough then, and nothing is there after. */
export const onlyPrepares = (renderer: WebGLRenderer) =>
	preparing.has(renderer);

type Pass = {
	scene: Scene | Object3D;
	camera: Camera;
	target: WebGLRenderTarget | null;
};

/** Waits until the graphics card has done all it was asked to, while the page goes on. */
export async function done(renderer: WebGLRenderer) {
	const gl = renderer.getContext() as WebGL2RenderingContext;
	const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
	if (!sync) return;
	gl.flush();
	while (
		!gl.isContextLost() &&
		gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED
	)
		await pause();
	gl.deleteSync(sync);
}

/** One thing of each material in it, and its lights. */
function samples(scene: Object3D) {
	const things = new Map<Material, Object3D>();
	const lights: Object3D[] = [];
	scene.traverse((node) => {
		if (node instanceof Light) lights.push(node);
		if (!(
			node instanceof Mesh ||
			node instanceof Points ||
			node instanceof Line
		))
			return;
		for (const material of [node.material as Material | Material[]].flat())
			if (!things.has(material)) things.set(material, node);
	});
	return { things: new Set(things.values()), materials: things.keys(), lights };
}

/**
 * Draws one thing at a time, a few pixels large and out of sight, into the kind of picture it is
 * going to be drawn into: only then does the card finish what it needs for it. It stops once `gone`.
 */
async function drawOnce(
	renderer: WebGLRenderer,
	{ scene, camera, target }: Pass,
	gone: () => boolean,
) {
	if (!target) return;
	const small = target.clone();
	small.setSize(4, 4);
	const { things, lights } = samples(scene);
	const seen = camera.layers.mask;
	// A light's shadow has to be there for what is drawn with it.
	renderer.shadowMap.needsUpdate = renderer.shadowMap.enabled;
	/** Drawn before the card is waited for: more of them while it keeps up. */
	let batch = 1;
	let asked = 0;
	for (const thing of things) {
		const before = renderer.getRenderTarget();
		const culled = thing.frustumCulled;
		thing.frustumCulled = false;
		const hidden: Object3D[] = [];
		for (let node: Object3D | null = thing; node; node = node.parent)
			if (!node.visible) hidden.push(node);
		for (const node of hidden) node.visible = true;
		for (const node of [thing, ...lights]) node.layers.enable(alone);
		camera.layers.set(alone);
		renderer.setRenderTarget(small);
		renderer.render(scene, camera);
		renderer.setRenderTarget(before);
		camera.layers.mask = seen;
		for (const node of [thing, ...lights]) node.layers.disable(alone);
		for (const node of hidden) node.visible = false;
		thing.frustumCulled = culled;
		if (++asked < batch) continue;
		asked = 0;
		const since = performance.now();
		await done(renderer);
		if (gone()) break;
		batch = performance.now() - since > long ? 1 : Math.min(8, batch * 2);
	}
	await done(renderer);
	small.dispose();
}

/**
 * Has the graphics card make every program `draw` needs while the page goes on. `draw` runs once,
 * now, with a renderer that draws nothing and only prepares each pass where it would be drawn: what
 * is made is then what the real drawing asks for. A program's first use still waits for the card,
 * so each has it here, in turn, and not all together in the first picture. Nothing comes back if
 * what was to be drawn has been disposed of meanwhile.
 */
export async function compileAhead(
	renderer: WebGLRenderer,
	draw: () => void,
): Promise<Pass[]> {
	const known = new Set(renderer.info.programs);
	const passes: Pass[] = [];
	const { render, clear } = renderer;
	renderer.render = (scene, camera) => {
		renderer.compile(scene, camera);
		passes.push({ scene, camera, target: renderer.getRenderTarget() });
	};
	renderer.clear = () => {};
	preparing.add(renderer);
	try {
		draw();
	} finally {
		renderer.render = render;
		renderer.clear = clear;
		preparing.delete(renderer);
	}
	const made = (renderer.info.programs ?? []).filter(
		(program) => !known.has(program),
	) as unknown as { isReady(): boolean; getUniforms(): unknown }[];
	// Disposed of, a program is never ready: the theme was left.
	const kept = (program: unknown) =>
		!!renderer.info.programs?.includes(program as never);
	let since = -Infinity;
	for (const program of made) {
		while (kept(program) && !program.isReady()) await pause();
		if (performance.now() - since > turn) {
			// The other pictures' work may stand in the way of the answer.
			await done(renderer);
			since = performance.now();
		}
		if (!kept(program)) return [];
		program.getUniforms();
	}
	return passes;
}

/**
 * `compileAhead`, and each thing drawn once where it is not seen. Once what is drawn is disposed of (another
 * land was chosen meanwhile), nothing more of it is drawn: that would put it on the card again, to stay there.
 */
export async function drawAhead(renderer: WebGLRenderer, draw: () => void) {
	const passes = await compileAhead(renderer, draw);
	let gone = false;
	const leave = () => {
		gone = true;
	};
	const materials = new Set(
		passes.flatMap(({ scene }) => [...samples(scene).materials]),
	);
	for (const material of materials) material.addEventListener("dispose", leave);
	for (const pass of passes)
		if (!gone) await drawOnce(renderer, pass, () => gone);
	for (const material of materials)
		material.removeEventListener("dispose", leave);
}
