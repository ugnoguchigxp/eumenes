import {
	DirectionalLight,
	Euler,
	Group,
	HemisphereLight,
	Matrix4,
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
	Object3D,
	PCFShadowMap,
	PointLight,
	Quaternion,
	SphereGeometry,
	Vector2,
	Vector3,
	type Scene,
	type WebGLRenderer,
} from "three";
import { disposeObject } from "../../../components/domains/glb-scene";
import { ballAxes, minus, unit, type SpaceCamera, type Vec3 } from "./camera";
import { buildCraft, type CraftKind } from "./craft";
import { SWARM_STAR, lit, shown, type Layout } from "./layout";
import type { StarSystem } from "./systems";
import { othersInView, passage, type Pose, type Traffic } from "./traffic";
import type { SpaceFrame } from "./voyage";

/** The craft's place in the order: over the worlds and the debris, under the dust. */
const order = 6;
/** The star's light on a craft; everything else that lights it is a small share of this. */
const starlight = 4.2;
/** What the sky all round gives, and the most a lit world beside the craft adds, as shares of the star's. */
export const AMBIENT = 0.03;
const planetShine = 0.3;
const shadowSize = 1024;

/** three.js looks along -z where the voyage flies along +z. */
const placed = (at: Vec3, into = new Vector3()) =>
	into.set(at[0], at[1], -at[2]);

/** The world's disc on the screen that hides a craft, shared by all its materials. */
type Hide = { value: Vector3 };
const area = { value: new Vector2(1, 1) };

/**
 * Fits a craft's material to the common picture: its light is brought to the screen's own scale,
 * which the last step expects, and what lies behind a world's disc is left out.
 */
function dress(material: MeshStandardMaterial, hide: Hide) {
	material.onBeforeCompile = (shader) => {
		shader.uniforms.uHide = hide;
		shader.uniforms.uArea = area;
		shader.fragmentShader = shader.fragmentShader
			.replace(
				"void main() {",
				`uniform vec3 uHide;
uniform vec2 uArea;
void main() {
	if (uHide.z > 0.0
		&& length(gl_FragCoord.xy / uArea.y - vec2(uArea.x, 1.0) - uHide.xy) < uHide.z) discard;`,
			)
			.replace(
				"#include <opaque_fragment>",
				`#include <opaque_fragment>
	gl_FragColor.rgb = pow(max(gl_FragColor.rgb, vec3(0.0)), vec3(0.45454545));`,
			);
	};
	material.customProgramCacheKey = () => "voyage-craft";
}

type Craft = { model: Object3D; hide: Hide };

function make(kind: CraftKind, design: number): Craft {
	const model = buildCraft(kind, design);
	const hide: Hide = { value: new Vector3() };
	model.traverse((part) => {
		if (!(part instanceof Mesh)) return;
		part.renderOrder = order;
		part.receiveShadow = true;
		dress(part.material as MeshStandardMaterial, hide);
	});
	if (kind === "Swarm") {
		// The star is drawn with the sky. Only depth hides the collectors behind its disc.
		const star = new Mesh(
			new SphereGeometry(SWARM_STAR, 48, 24),
			new MeshBasicMaterial({ colorWrite: false }),
		);
		star.renderOrder = order - 0.1;
		model.add(star);
	}
	model.visible = false;
	return { model, hide };
}

/**
 * The craft of a system: the facility the viewer passes with its ship, facilities far off, one in
 * orbit and ships on their lanes. Each stands at its true distance and is lit by the system's
 * star from where the star stands; the near ones throw shadows on themselves and each other.
 */
export function createFleet(renderer: WebGLRenderer, scene: Scene) {
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = PCFShadowMap;
	renderer.shadowMap.autoUpdate = false;
	const group = new Group();
	const key = new DirectionalLight(0xffffff, starlight);
	key.castShadow = true;
	key.shadow.mapSize.set(shadowSize, shadowSize);
	const shine = new DirectionalLight(0xffffff, 0);
	/** Inside a swarm the light comes from its middle. */
	const heart = new PointLight(0xffffff, 0, 0, 0);
	const around = new HemisphereLight(0xffffff, 0xffffff, 0);
	scene.add(group, key, key.target, shine, shine.target, heart, around);
	const basis = new Matrix4();
	const turn = new Quaternion();
	const euler = new Euler();
	const x = new Vector3();
	const y = new Vector3();
	const z = new Vector3();
	let built = "";
	let plan: Traffic | undefined;
	/** The facility, its ship, and the others in the order of the plan; undefined until built. */
	let crafts: (Craft | undefined)[] = [];
	let waiting: { slot: number; kind: CraftKind; design: number }[] = [];
	/** One of each make-up of material, never shown: their programs stay for the craft to come. */
	const samples = new Group();
	samples.visible = false;

	function release() {
		for (const craft of crafts) {
			if (!craft) continue;
			group.remove(craft.model);
			disposeObject(craft.model);
		}
		crafts = [];
	}
	/** What is to be built for a plan: the same list for the same system in another shape of area. */
	function wanted(next: Traffic) {
		const list = [
			next.landmark && { kind: next.landmark, design: next.design },
			next.ship && { kind: next.ship, design: next.shipDesign },
			...next.others.map(({ kind, design }) => ({ kind, design })),
		];
		return list.flatMap((item, slot) => (item ? [{ slot, ...item }] : []));
	}
	function build({ slot, kind, design }: (typeof waiting)[number]) {
		try {
			const craft = make(kind, design);
			crafts[slot] = craft;
			group.add(craft.model);
		} catch (error) {
			// It is left out, but says why: a bug here would otherwise only show as an empty sky.
			console.error("voyage: a craft could not be built", kind, error);
		}
	}
	function place({ model, hide }: Craft, pose: Pose) {
		placed(pose.at, model.position);
		const axes = ballAxes(pose.facing);
		basis.makeBasis(
			placed(axes.right, x),
			placed(axes.up, y),
			placed(axes.back, z),
		);
		euler.set(pose.pitch, pose.yaw, pose.roll, "ZXY");
		model.quaternion
			.setFromRotationMatrix(basis)
			.multiply(turn.setFromEuler(euler));
		model.scale.setScalar(pose.half);
		const { behind } = pose;
		hide.value.set(behind?.x ?? 0, behind?.y ?? 0, behind?.r ?? 0);
	}
	const casts = (craft: Craft | undefined, on: boolean) =>
		craft?.model.traverse((part) => {
			part.castShadow = on;
		});

	return {
		/** Materials of every make-up, for their programs to be built beforehand. */
		prepare() {
			const kinds: CraftKind[] = ["Station", "Colony", "Freighter", "Swarm"];
			for (const kind of kinds) samples.add(make(kind, 7).model);
			group.add(samples);
		},
		/** The programs are built: only the materials are kept, to hold on to them. */
		prepared() {
			samples.traverse((part) => {
				if (part instanceof Mesh) part.geometry.dispose();
			});
		},
		draw(
			frame: SpaceFrame,
			system: StarSystem,
			layout: Layout,
			next: Traffic,
			view: SpaceCamera,
			from: Vec3,
			sunlight: Vec3,
			height: number,
		) {
			if (plan !== next) {
				const list = wanted(next);
				const list_ = `${system.index} ${JSON.stringify(list)}`;
				if (list_ !== built) {
					release();
					crafts = Array.from({ length: 2 + next.others.length });
					waiting = list;
					built = list_;
				}
				plan = next;
			}
			// One a frame, so that no frame waits long; a still picture has no later frame.
			for (
				let some = frame.moving ? 1 : waiting.length;
				some > 0 && waiting.length;
				some--
			)
				build(waiting.shift()!);
			area.value.set(view.aspect, height / 2);
			const pass = passage(next, frame);
			const poses = [
				pass?.main ?? null,
				pass?.vessel ?? null,
				...othersInView(next, frame),
			];
			let some = false;
			for (const [slot, craft] of crafts.entries()) {
				if (!craft) continue;
				const pose = poses[slot];
				craft.model.visible = !!pose;
				if (!pose) continue;
				some = true;
				place(craft, pose);
			}
			group.visible = some;
			if (!some) return;
			const swarm = next.landmark === "Swarm" && !!pass;
			const towardsSun = unit(minus(layout.sun.at, from));
			key.color.setRGB(...sunlight);
			key.intensity = swarm ? 0 : starlight;
			heart.color.setRGB(...sunlight);
			heart.intensity = swarm ? starlight * 2.6 : 0;
			if (swarm) placed(pass.main.at, heart.position);
			around.intensity = starlight * AMBIENT * Math.PI;
			// The near facility and its ship, whichever is there, throw shadows.
			const near = swarm ? null : (pass?.main ?? pass?.vessel);
			const large = !!near && near.half / Math.hypot(...near.at) > 0.02;
			casts(crafts[0], large);
			casts(crafts[1], large);
			const middle = near?.at ?? [0, 0, 0];
			const wide = near
				? near.half * 1.1 +
					(pass?.main && pass.vessel
						? Math.hypot(...minus(pass.vessel.at, pass.main.at)) +
							pass.vessel.half
						: 0)
				: 1;
			placed(middle, key.target.position);
			placed(towardsSun, key.position)
				.multiplyScalar(wide * 3)
				.add(key.target.position);
			const { camera } = key.shadow;
			camera.left = camera.bottom = -wide;
			camera.right = camera.top = wide;
			camera.near = wide * 0.5;
			camera.far = wide * 5.5;
			camera.updateProjectionMatrix();
			key.shadow.normalBias = (wide * 2.5) / shadowSize;
			key.shadow.bias = -0.0008;
			// The programs read the shadow picture even where nothing throws one: it is made once.
			renderer.shadowMap.needsUpdate = large || !key.shadow.map;
			// The day side of the system's own world shines on what is near it.
			const at = system.worlds.findIndex(({ role }) => role === "main");
			const body = layout.worlds[at];
			const world = system.worlds[at];
			shine.intensity = 0;
			if (!body || !world || swarm) return;
			const size = shown(view, body, from)?.r ?? 0;
			shine.intensity =
				starlight *
				planetShine *
				Math.min(1, size / 0.7) *
				lit(body.at, layout.sun.at, from);
			shine.color.setRGB(
				world.paint[0][0] * sunlight[0],
				world.paint[0][1] * sunlight[1],
				world.paint[0][2] * sunlight[2],
			);
			placed(middle, shine.target.position);
			placed(unit(minus(minus(body.at, from), middle)), shine.position).add(
				shine.target.position,
			);
		},
		dispose() {
			release();
			disposeObject(samples);
			key.shadow.dispose();
		},
	};
}
