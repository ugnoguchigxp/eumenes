import {
	BackSide,
	Mesh,
	PerspectiveCamera,
	PlaneGeometry,
	Scene,
	type ShaderMaterial,
	ShaderMaterial as Material,
	SphereGeometry,
	Vector3,
	WebGLRenderer,
	WebGLRenderTarget,
} from "three";
import { atmosphere, inputsOf } from "../src/parts/climate/atmosphere";
import { defaultSceneryChoice } from "../src/parts/climate/choice";
import { common } from "../src/parts/climate/glsl";
import { createClimateUniforms } from "../src/parts/climate/three";
import { createSceneSky } from "../src/parts/sky/three";
import { createTreeKit } from "../src/parts/trees/kit";
import { species } from "../src/parts/trees/species";
import { ATLAS_COLS, ATLAS_W, SIDE } from "../src/parts/trees/sprays";
import { closeTreeStock } from "../src/parts/trees/stock";

type Spot = [number, number, number];
type State = {
	eye: Spot;
	to: Spot;
	/** The finenesses, and which sprigs are solid, are chosen as from here; from `eye` itself if left out. */
	chosenFrom?: Spot;
	/** Where the trees were last listed; there too if left out. */
	listedFrom?: Spot;
	/** Listed for a ride of so many metres along x, and not for the walk. */
	ahead?: number;
	/** 0 to 4 through the year. */
	season: number;
	/** PLANTED numbers for each tree. */
	trees: number[];
};

let W = 960;
let H = 540;
let renderer: WebGLRenderer;
let target: WebGLRenderTarget;
let camera: PerspectiveCamera;
let kit: ReturnType<typeof createTreeKit>;
let sprays: Uint8Array;
let layers: readonly (readonly number[])[];
/** The buffers there are on the card. */
const buffers = new Set<WebGLBuffer>();
const scene = new Scene();
const chosenFrom = { value: new Vector3() };
/** The walk lists its trees again after so many metres. */
const REFILL = 2;

function draw(state: State) {
	const { eye, to, season, trees } = state;
	const from = state.chosenFrom ?? eye;
	const listed = state.listedFrom ?? from;
	camera.position.set(...eye);
	camera.lookAt(...to);
	chosenFrom.value.set(...from);
	kit.season(season);
	const until =
		state.ahead === undefined ? { about: REFILL } : { ahead: state.ahead };
	kit.plant(trees, listed[0], listed[2], until);
	camera.updateMatrixWorld();
	kit.closeUp(camera, chosenFrom.value);
	renderer.setRenderTarget(target);
	renderer.render(scene, camera);
	const pixels = new Uint8Array(W * H * 4);
	renderer.readRenderTargetPixels(target, 0, 0, W, H, pixels);
	renderer.setRenderTarget(null);
	return pixels;
}

/** `pixels`, from the bottom row up, as a picture. */
function picture(pixels: Uint8Array, width: number, height: number) {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const image = new ImageData(width, height);
	for (let y = 0; y < height; y++)
		image.data.set(
			pixels.subarray((height - 1 - y) * width * 4, (height - y) * width * 4),
			y * width * 4,
		);
	for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
	canvas.getContext("2d")!.putImageData(image, 0, 0);
	return canvas.toDataURL("image/png");
}

const page = {
	async start(size: [number, number]) {
		[W, H] = size;
		const stock = await closeTreeStock();
		sprays = stock.sprays[0]!.data;
		layers = stock.layers;
		renderer = new WebGLRenderer({ antialias: false });
		renderer.setSize(W, H, false);
		const gl = renderer.getContext();
		const { createBuffer, deleteBuffer } = gl;
		gl.createBuffer = () => {
			const made = createBuffer.call(gl);
			buffers.add(made);
			return made;
		};
		gl.deleteBuffer = (buffer) => {
			if (buffer) buffers.delete(buffer);
			deleteBuffer.call(gl, buffer);
		};
		target = new WebGLRenderTarget(W, H, { samples: 4 });
		camera = new PerspectiveCamera(55, W / H, 0.1, 5000);
		const climate = createClimateUniforms();
		const sky = createSceneSky(renderer);
		const uniforms = {
			...climate.uniforms,
			...sky.map,
			uChosenFrom: chosenFrom,
		};
		const place = /* glsl */ `varying vec3 vAt;
			void main() { vAt = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
		scene.add(
			new Mesh(
				new SphereGeometry(4000),
				new Material({
					uniforms,
					side: BackSide,
					vertexShader: place,
					fragmentShader: `varying vec3 vAt; ${common}
						void main() { gl_FragColor = vec4(skyAt(normalize(vAt - cameraPosition)), 1.0); }`,
				}),
			),
			new Mesh(
				new PlaneGeometry(800, 800).rotateX(-Math.PI / 2),
				new Material({
					uniforms,
					vertexShader: place,
					fragmentShader: `varying vec3 vAt; ${common}
						void main() {
							vec3 way = cameraPosition - vAt;
							float far = length(way);
							vec3 light = uSkyAmbient + uSunColour * uSunStrength * uSunDir.y;
							gl_FragColor = vec4(fogged(vec3(0.33, 0.38, 0.2) * light, far, way / far), 1.0);
						}`,
				}),
			),
		);
		kit = createTreeKit(scene, renderer, uniforms, stock);
		// Where the finenesses are chosen from comes apart from where the picture is seen from.
		for (const { mesh } of kit.draws) {
			const material = mesh.material as ShaderMaterial;
			if (material.vertexShader.includes("uChosenFrom")) continue;
			const shader = material.vertexShader.replaceAll(
				"length(cameraPosition.xz",
				"length(uChosenFrom.xz",
			);
			if (shader !== material.vertexShader)
				material.vertexShader = `uniform vec3 uChosenFrom;\n${shader}`;
		}
		const light = atmosphere(
			inputsOf(new Date(2026, 3, 4, 11), {
				...defaultSceneryChoice,
				time: "day",
				season: "spring",
				weather: "clear",
			}),
		);
		climate.set(light, 0);
		sky.update(light.sky);
		return species.map(({ kind, seed }) => ({ kind, seed }));
	},
	shot: (state: State) => ({
		url: picture(draw(state), W, H),
		triangles: renderer.info.render.triangles,
		error: renderer.getContext().getError(),
	}),
	/**
	 * How different the picture of `state` is with its finenesses chosen as `other` has them: the share of
	 * its pixels that differ by more than 8 of 255, and the mean difference of 8 by 8 pixels together.
	 */
	change(
		state: State,
		other: Pick<State, "chosenFrom" | "listedFrom" | "ahead">,
	) {
		const now = draw(state);
		const then = draw({ ...state, ...other });
		const across = W >> 3;
		const down = H >> 3;
		const cells = new Float32Array(across * down * 3);
		// (Most of the picture is the same: its pixels are passed over whole.)
		const nowWhole = new Uint32Array(now.buffer);
		const thenWhole = new Uint32Array(then.buffer);
		let pixels = 0;
		for (let at = 0; at < nowWhole.length; at++) {
			if (nowWhole[at] === thenWhole[at]) continue;
			const x = Math.min(across - 1, (at % W) >> 3);
			const y = Math.min(down - 1, Math.floor(at / W) >> 3);
			let most = 0;
			for (let c = 0; c < 3; c++) {
				const d = now[at * 4 + c]! - then[at * 4 + c]!;
				most = Math.max(most, Math.abs(d));
				cells[(y * across + x) * 3 + c]! += d / 64;
			}
			if (most > 8) pixels++;
		}
		let mass = 0;
		for (let i = 0; i < cells.length; i += 3)
			mass += Math.max(
				Math.abs(cells[i]!),
				Math.abs(cells[i + 1]!),
				Math.abs(cells[i + 2]!),
			);
		return { pixels: pixels / (W * H), mass: mass / (cells.length / 3) };
	},
	/** The share of the picture that the trees take. */
	covered(state: State) {
		return this.together(state, state).covered;
	},
	/** The same, and how much of all that is covered in either is covered in both. */
	together(state: State, other: State) {
		const none = draw({ ...state, trees: [] });
		const [one, two] = [state, other].map((each) => draw(each));
		const seen = (at: Uint8Array, i: number) =>
			[0, 1, 2].some((c) => Math.abs(at[i + c]! - none[i + c]!) > 8);
		let covered = 0;
		let both = 0;
		let either = 0;
		for (let i = 0; i < none.length; i += 4) {
			const first = seen(one!, i);
			const second = seen(two!, i);
			if (first) covered++;
			if (first && second) both++;
			if (first || second) either++;
		}
		return { covered: covered / (W * H), alike: both / Math.max(1, either) };
	},
	/**
	 * How many buffers there are after `pictures` without a sprig, once `state` is seen, after so many again
	 * and once back; and in how many numbers the last picture differs from the first.
	 */
	rest(state: State, pictures: number) {
		const rest = () => {
			chosenFrom.value.y = 1000;
			for (let k = 0; k < pictures; k++) kit.closeUp(camera, chosenFrom.value);
			return buffers.size;
		};
		draw(state);
		const before = rest();
		const first = draw(state);
		const near = buffers.size;
		const rested = rest();
		const again = draw(state);
		const differ = again.reduce((n, c, i) => n + Number(c !== first[i]), 0);
		return { before, near, rested, back: buffers.size, differ };
	},
	/** Has the trees go, for good: how many buffers they had on the card, and how many are left of them. */
	leave(state: State) {
		draw(state);
		const all = buffers.size;
		kit.dispose();
		const left = buffers.size;
		for (const { geometry } of scene.children as Mesh[]) geometry.dispose();
		return { had: all - buffers.size, left: buffers.size, others: left };
	},
	/** The flowers' tiles of `model`: how full and how light each is, and what it looks like. */
	flowers(model: number) {
		const [, , first, count] = layers[model]!;
		return Array.from({ length: count! }, (_, k) => {
			const tile = first! + k;
			const own = new Uint8Array(SIDE * SIDE * 4);
			for (let y = 0; y < SIDE; y++) {
				const from =
					((Math.floor(tile / ATLAS_COLS) * SIDE + y) * ATLAS_W +
						(tile % ATLAS_COLS) * SIDE) *
					4;
				own.set(sprays.subarray(from, from + SIDE * 4), y * SIDE * 4);
			}
			let full = 0;
			let light = 0;
			for (let i = 0; i < own.length; i += 4) {
				const [bright, , twig, leaf] = own.subarray(i, i + 4);
				if (leaf! >= 128) {
					full++;
					light += bright! / 255;
				}
				const lit = Math.max((bright! * leaf!) / 255, twig! * 0.3);
				own.fill(lit, i, i + 3);
			}
			return {
				cover: full / (SIDE * SIDE),
				light: light / full,
				url: picture(own, SIDE, SIDE),
			};
		});
	},
};
export type TreesPage = typeof page;
declare global {
	interface Window {
		trees: TreesPage;
	}
}
window.trees = page;
