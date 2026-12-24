import {
	AdditiveBlending,
	DirectionalLight,
	DoubleSide,
	Euler,
	Float32BufferAttribute,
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
	RingGeometry,
	SphereGeometry,
	Vector3,
	type Scene,
	type WebGLRenderer,
} from "three";
import { pause } from "../../parts/compile-ahead";
import { ballAxes, minus, unit, type SpaceCamera, type Vec3 } from "./camera";
import { area, dress, placed, type Hide } from "./dress";
import type { CraftKind, Moored } from "../../parts/craft/kinds";
import {
	buildCraft,
	buildMoorings,
	disposeCraft,
} from "../../parts/craft/three";
import { SWARM_STAR, lit, shown, type Layout } from "./layout";
import type { StarSystem } from "./systems";
import {
	mooringsInView,
	othersInView,
	passage,
	type Pose,
	type Traffic,
} from "./traffic";
import type { SpaceFrame } from "./voyage";

/** The craft's place in the order: over the worlds and the debris, under the dust. */
const order = 6;
/** The star's light on a craft; everything else that lights it is a small share of this. */
const starlight = 4.2;
/** What the sky all round gives, and the most a lit world beside the craft adds, as shares of the star's. */
export const AMBIENT = 0.08;
const planetShine = 0.3;
const shadowSize = 1024;

/** A round that fills any gate's opening (parts/craft/gate.ts): dim in its middle, brighter outwards. */
function curtainShape() {
	const shape = new RingGeometry(0, 0.63, 48, 6);
	const places = shape.getAttribute("position");
	const light = Array.from({ length: places.count }, (_, i) => {
		const far = Math.hypot(places.getX(i), places.getY(i)) / 0.63;
		return 0.3 + 0.7 * far ** 2.4;
	});
	shape.setAttribute(
		"color",
		new Float32BufferAttribute(
			light.flatMap((value) => [value, value, value]),
			3,
		),
	);
	return shape;
}

/** What is to be built: a craft of its kind, or what lies moored round one. */
type Order = {
	kind: CraftKind | "Moorings";
	design: number;
	things?: Moored[];
};
type Craft = Order & { model: Object3D; hide: Hide };

function make({ kind, design, things = [] }: Order): Craft {
	const model =
		kind === "Moorings"
			? buildMoorings(design, things)
			: buildCraft(kind, design);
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
	return { kind, design, model, hide };
}

/**
 * The craft of a system: the facility the viewer passes with its ship, facilities far off, one in
 * orbit, ships on their lanes, and the small things moored round a facility. Each stands at its true distance and is lit by the system's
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
	let plan: Traffic | undefined;
	/** The facility, its ship, the others in the order of the plan and the moorings; undefined until built. */
	let crafts: (Craft | undefined)[] = [];
	let waiting: (Order & { slot: number })[] = [];
	/** Whether the last frame has built one. */
	let built = false;
	/** One of each make-up of material, never shown: their programs stay for the craft to come. */
	const samples = new Group();
	samples.visible = false;
	/** What fills a gate while its ship goes through: pale light, stronger towards the ring. */
	const veil = new MeshBasicMaterial({
		vertexColors: true,
		transparent: true,
		blending: AdditiveBlending,
		depthWrite: false,
		side: DoubleSide,
	});
	const curtain = new Mesh(curtainShape(), veil);
	curtain.renderOrder = order;
	curtain.visible = false;
	curtain.frustumCulled = false;
	scene.add(curtain);
	/** Whether the shadow picture holds the shadow of anything. */
	let shaded = false;

	function release(list: (Craft | undefined)[]) {
		for (const craft of list) {
			if (!craft) continue;
			group.remove(craft.model);
			disposeCraft(craft.model);
		}
	}
	/** What is to be built for a plan. */
	function wanted(next: Traffic) {
		const list = [
			next.landmark && { kind: next.landmark, design: next.design },
			next.ship && { kind: next.ship, design: next.shipDesign },
			...next.others.map(({ kind, design }) => ({ kind, design })),
			next.moorings && {
				kind: "Moorings" as const,
				design: next.moorings.round.design,
				things: next.moorings.things,
			},
		];
		return list.flatMap((item, slot) => (item ? [{ slot, ...item }] : []));
	}
	function build({ slot, ...order }: (typeof waiting)[number]) {
		try {
			const craft = make(order);
			crafts[slot] = craft;
			group.add(craft.model);
		} catch (error) {
			// It is left out, but says why: a bug here would otherwise only show as an empty sky.
			console.error("voyage: a craft could not be built", order.kind, error);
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
		async prepare() {
			const kinds: CraftKind[] = ["Station", "Colony", "Freighter", "Swarm"];
			// Building one takes a while: the page gets its turn before each.
			for (const kind of kinds) {
				await pause();
				samples.add(make({ kind, design: 7 }).model);
			}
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
			/** How strongly the gate shines as its ship goes through: 0 not at all, 1 most. */
			glow: number,
		) {
			if (plan !== next) {
				// In another shape of the area the same craft stand elsewhere: they are kept.
				const old = crafts;
				crafts = Array.from({ length: 3 + next.others.length });
				waiting = wanted(next).filter(({ slot, kind, design }) => {
					// (What is moored lies elsewhere round its facility: that is built anew.)
					const at = old.findIndex(
						(craft) =>
							kind !== "Moorings" &&
							craft?.kind === kind &&
							craft.design === design,
					);
					if (at < 0) return true;
					[crafts[slot]] = old.splice(at, 1);
					return false;
				});
				release(old);
				plan = next;
			}
			// One in every other frame, so that no frame waits long; a still picture has no later frame.
			if (!frame.moving) for (const order of waiting.splice(0)) build(order);
			built = !built && waiting.length > 0;
			if (built) build(waiting.shift()!);
			area.value.set(view.aspect, height / 2);
			const pass = passage(next, frame, view);
			const poses = [
				pass?.main ?? null,
				pass?.vessel ?? null,
				...othersInView(next, frame, view),
				mooringsInView(next, frame, view),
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
			curtain.visible = glow > 0 && next.landmark === "Gate" && !!pass?.main;
			if (curtain.visible) {
				const gate = crafts[0]?.model;
				curtain.visible = !!gate;
				if (gate) {
					curtain.position.copy(gate.position);
					curtain.quaternion.copy(gate.quaternion);
					curtain.scale.copy(gate.scale);
				}
				veil.color.setRGB(0.5, 0.68, 0.74).multiplyScalar(0.62 * glow);
			}
			// The light is set even where no craft is: the rocks of a belt are lit by it too.
			const swarm = next.landmark === "Swarm" && !!pass;
			const towardsSun = unit(minus(layout.sun.at, from));
			key.color.setRGB(...sunlight);
			key.intensity = swarm ? 0 : starlight;
			heart.color.setRGB(...sunlight);
			heart.intensity = swarm ? starlight * 2.6 : 0;
			if (swarm) placed(pass.main.at, heart.position);
			around.intensity = starlight * AMBIENT;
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
			// The programs read the shadow picture even where nothing throws one: it is made once, and
			// once more when the last shadow has gone out of it.
			renderer.shadowMap.needsUpdate = large || shaded || !key.shadow.map;
			shaded = large;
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
			release(crafts);
			disposeCraft(samples);
			curtain.geometry.dispose();
			veil.dispose();
			key.shadow.dispose();
		},
	};
}
