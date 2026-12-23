import {
	BoxGeometry,
	CylinderGeometry,
	HalfFloatType,
	LinearFilter,
	LinearMipmapLinearFilter,
	Mesh,
	PerspectiveCamera,
	Scene,
	Vector2,
	Vector3,
	WebGLRenderTarget,
	type IUniform,
	type Texture,
	type WebGLRenderer,
} from "three";
import { ASPECT, RADIUS, SPIN, type RingRoad } from "./kinds";
import { ROW, hubOf, outsideOf } from "./outside";
import {
	createBackdrop,
	outsideLook,
	placed,
	skyward,
	turned,
} from "./outside-three";

/** The picture's elements from top to bottom. */
const HIGH = 480;
/** Half of what it takes in from top to bottom, as a tangent. */
const REACH = 0.31;
/** Metres: what is smaller cannot be told from so far off. */
const LEAST = 4;
/** Pictures of the walk to one of these: at fewer the ring would be seen to turn in steps. */
const EVERY = 2;
/** Where the buoy lies, and what it looks at, from the ring's middle: it sees the ring aslant and wide, and the planet beyond it. It does not turn. */
const FROM = [-1090, 860, -700] as const;
const TO = [60, 0, 60] as const;

const largest = (rows: readonly number[]) => {
	const kept: number[] = [];
	for (let i = 0; i < rows.length; i += ROW)
		if (Math.max(rows[i + 4]!, rows[i + 5]!, rows[i + 6]!) > LEAST)
			for (let k = 0; k < ROW; k++) kept.push(rows[i + k]!);
	return kept;
};

/**
 * The whole station as a buoy off its port sees it now, for the screens: the ring's true outside
 * (./outside.ts) with its axis and its port. It is drawn anew only while a screen is near.
 */
export function createBuoy(
	renderer: WebGLRenderer,
	room: IUniform,
	first: RingRoad,
) {
	const target = new WebGLRenderTarget(Math.round(HIGH * ASPECT), HIGH, {
		type: HalfFloatType,
		samples: 4,
		generateMipmaps: true,
		minFilter: LinearMipmapLinearFilter,
		magFilter: LinearFilter,
	});
	target.texture.anisotropy = 4;
	const around = new Vector2();
	const sky = skyward();
	const uniforms: Record<string, IUniform> = {
		uClock: { value: 0 },
		uRing: { value: new Vector3(0, 0, RADIUS) },
		uStand: { value: 0 },
		uAxis: { value: new Vector2(0, RADIUS) },
		uAround: { value: around },
		uRoom: room,
		...sky.uniforms,
	};
	const scene = new Scene();
	const units = {
		boxes: new BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
		rounds: new CylinderGeometry(0.5, 0.5, 1, 12).translate(0, 0.5, 0),
	};
	const looks = {
		boxes: outsideLook(uniforms, { AFAR: 1 }),
		rounds: outsideLook(uniforms, { AFAR: 1, ROUND: 1 }),
	};
	const backdrop = createBackdrop(uniforms);
	let meshes: Mesh[] = [];
	const clear = () => {
		for (const mesh of meshes) mesh.geometry.dispose();
		scene.clear();
	};
	const lay = (road: RingRoad) => {
		clear();
		const [ring, hub] = [outsideOf(road), hubOf()];
		meshes = (["boxes", "rounds"] as const).map((list) => {
			const rows = largest([...ring[list], ...hub[list]]);
			const { geometry, buffer } = placed(units[list], rows.length);
			buffer.set(rows);
			geometry.instanceCount = rows.length / ROW;
			const mesh = new Mesh(geometry, looks[list]);
			mesh.frustumCulled = false;
			return mesh;
		});
		scene.add(...meshes, backdrop);
	};
	lay(first);
	const camera = new PerspectiveCamera(
		(2 * Math.atan(REACH) * 180) / Math.PI,
		ASPECT,
		60,
		4000,
	);
	const place = (at: readonly [number, number, number], turn: number) => {
		const [x, y, z] = turned(at, turn);
		return new Vector3(x, y + RADIUS, z);
	};
	let count = 0;
	return {
		texture: target.texture as Texture,
		along: lay,
		/** Before each picture, `clock` seconds on; only at every other does it look again. */
		look(clock: number, still: boolean) {
			if (!still && count++ % EVERY) return;
			const turn = clock * SPIN;
			uniforms.uClock!.value = clock;
			around.set(turn % (2 * Math.PI), 0);
			sky.turn(turn);
			camera.position.copy(place(FROM, turn));
			camera.up.set(0, 0, 1);
			camera.lookAt(place(TO, turn));
			const before = renderer.getRenderTarget();
			renderer.setRenderTarget(target);
			renderer.clear();
			renderer.render(scene, camera);
			renderer.setRenderTarget(before);
		},
		dispose() {
			clear();
			for (const list of ["boxes", "rounds"] as const) {
				units[list].dispose();
				looks[list].dispose();
			}
			backdrop.geometry.dispose();
			backdrop.material.dispose();
			target.dispose();
		},
	};
}
