import { readFileSync } from "node:fs";
import {
	SkinnedMesh,
	Vector3,
	type AnimationClip,
	type Camera,
	type Object3D,
	type Scene,
	type WebGLRenderer,
} from "three";
import { expect, test, vi } from "bun:test";
import { parseEmbeddedGlb } from "../../../components/domains/glb-scene";
import { flightRig, maidInstance } from "../glb/flight-rig";
import { createFlightStage } from "../glb/flight-stage";
import { createProjectorStage } from "../glb/projector-stage";
import {
	SEAT_TARGET,
	createVoyage,
	jump,
	project,
} from "@eumenes/backdrops/testing";
import { PROJECTOR, solveBridge } from "@eumenes/backdrops/themes/space";
import { projectionFrame } from "../glb/flight-view";
import { createGlbMotion } from "../glb/motion";

const bytes = (name: string) =>
	new Uint8Array(readFileSync("web/public/avatars/" + name + ".glb")).buffer;
const cruise = "motion_cockpit_cruise";
const voyage = "motion_cockpit_voyage";

function loopSeam(clip: AnimationClip) {
	let largest = 0;
	for (const track of clip.tracks) {
		const n = track.getValueSize();
		const v = track.values;
		// q and -q denote the same orientation after one revolution.
		const sign =
			track.name.endsWith(".quaternion") &&
			v.slice(0, n).reduce((dot, x, i) => dot + x * v[v.length - n + i]!, 0) < 0
				? -1
				: 1;
		for (let i = 0; i < n; i++)
			largest = Math.max(
				largest,
				Math.abs(v[i]! - sign * v[v.length - n + i]!),
			);
	}
	return largest;
}

test("one rig supplies the 42 existing clips and the ten cockpit takes, aligned with the props within 50 kB", async () => {
	const controls = bytes("cockpit");
	const projection = bytes("hologram-base");
	expect(controls.byteLength + projection.byteLength).toBeLessThanOrEqual(
		50000,
	);
	const [maid, seat, base] = await Promise.all(
		[bytes("maid"), controls, projection].map(parseEmbeddedGlb),
	);
	const names = maid!.animations.map((c) => c.name);
	expect(new Set(names).size).toBe(52);
	const takes = maid!.animations.filter((c) =>
		c.name.startsWith("motion_cockpit_"),
	);
	expect(takes.map((c) => c.name)).toEqual(
		[
			"voyage",
			"idle",
			"panel",
			"helm",
			"close",
			"jump",
			"tunnel",
			"rest",
			"look",
			"cruise",
		].map((k) => "motion_cockpit_" + k),
	);
	expect(seat!.animations.map((c) => [c.name, c.duration])).toEqual(
		takes.map((c) => [c.name, c.duration]),
	);
	for (const clips of [takes, seat!.animations]) {
		expect(clips.find((c) => c.name === voyage)?.duration).toBe(30);
		const loop = clips.find((c) => c.name === cruise)!;
		expect(loop.duration).toBe(18);
		expect(loopSeam(loop)).toBeLessThan(1e-5);
	}
	const pulse = base!.animations.find(
		(c) => c.name === "motion_projector_loop",
	)!;
	expect(pulse.duration).toBe(6);
	expect(loopSeam(pulse)).toBeLessThan(1e-5);
});

test("the voyage clock prepares naturally, keeps the hood down for the entire tunnel, then rests and resumes", () => {
	const route = createVoyage(54);
	let pull = 0,
		entry = 0,
		exit = 0,
		prepared = false;
	const tick = 1 / 24;
	for (let i = 0; i < 55 * 24; i++) {
		const sky = route.step(tick, false);
		const f = route.flight;
		expect(f.clock).toBe(sky.clock);
		expect(f.tunnel).toBe(sky.tunnel);
		if (f.clip === cruise) {
			if (exit) {
				expect(f.clock - exit).toBeCloseTo(8, 1);
				expect(f.time).toBeLessThan(0.08);
				return;
			}
			continue;
		}
		if (!prepared) {
			expect(f.time).toBeCloseTo(14, 1);
			prepared = true;
		}
		if (!pull && f.time >= 17) pull = f.clock;
		if (!entry && sky.jumps) {
			entry = f.clock;
			expect(f.time).toBe(18);
			expect(Math.abs(entry - pull - 1)).toBeLessThan(2 * tick);
		}
		if (sky.tunnel > 0) {
			expect(f.time).toBeGreaterThanOrEqual(18);
			expect(f.time).toBeLessThan(22);
		}
		if (!exit && f.time >= 22) {
			exit = f.clock;
			expect(exit - entry).toBeCloseTo(sky.through, 1);
		}
	}
	throw new Error("pilot did not return to cruise");
});

test.each([jump.tunnel, jump.longest])(
	"a %ss tunnel uses the whole take and reduced motion returns to still cruise",
	(length) => {
		const route = createVoyage();
		route.depart(length);
		for (let i = 0; i < 48; i++) if (route.step(1 / 24, false).jumps) break;
		expect(route.flight.time).toBe(18);
		for (let i = 0; i < Math.floor(length * 24); i++) route.step(1 / 24, false);
		expect(route.flight.time).toBeCloseTo(22, 1);
		route.step(1 / 24, false);
		expect(route.flight.time).toBe(22);
		route.step(1, true);
		const still = route.flight;
		expect(still).toMatchObject({ clip: cruise, time: 0, tunnel: 0 });
		route.step(10, true);
		expect(route.flight).toEqual(still);
	},
);

test("the hands track the helm, then relax under the open hood independently of the speaking maid", async () => {
	const [maid, seat] = await Promise.all([
		parseEmbeddedGlb(bytes("maid")),
		parseEmbeddedGlb(bytes("cockpit")),
	]);
	const rig = flightRig(maid, seat);
	const speaker = maidInstance(maid.scene);
	const talk = createGlbMotion(speaker, maid.animations);
	const jaw = (root: Object3D) =>
		root.getObjectByName("Face_Mouth") as SkinnedMesh;
	const face = jaw(speaker),
		other = jaw(rig.pilot);
	expect(face.skeleton.bones).toHaveLength(70);
	expect(face.skeleton.bones[0]).not.toBe(other.skeleton.bones[0]);
	expect(face.material).not.toBe(other.material);
	expect(face.morphTargetInfluences).not.toBe(other.morphTargetInfluences);
	expect(face.geometry.attributes.position).not.toBe(
		other.geometry.attributes.position,
	);
	expect(face.geometry.attributes.skinWeight).toBe(
		other.geometry.attributes.skinWeight,
	);
	expect(face.geometry.index).toBe(other.geometry.index);
	const pose = (time: number) =>
		rig.pose({ clip: voyage, time, clock: time, tunnel: 0 });
	const at = (name: string) =>
		rig.pilot.getObjectByName(name)!.getWorldPosition(new Vector3());
	const helm = seat.scene.getObjectByName("Helm")!;
	const hood = seat.scene.getObjectByName("Canopy")!;
	pose(17);
	const from = helm.position.z;
	const grip = at("Wrist_R_JNT").z;
	for (let i = 0; i <= 24; i++) {
		pose(17 + i / 24);
		const delta = helm.position.z - from;
		expect(at("Wrist_R_JNT").z - grip + delta).toBeCloseTo(0, 3);
		expect(hood.quaternion.x).toBeCloseTo(0, 4);
	}
	expect(helm.position.z - from).toBeCloseTo(0.112, 3);
	const head = at("Head_JNT");
	for (let i = 0; i < 24; i++) talk.update(i / 24, "speaking", 0.9);
	expect(at("Head_JNT")).toEqual(head);
	expect(face.morphTargetInfluences![0]).toBeGreaterThan(0.1);
	expect(other.morphTargetInfluences![0]).toBe(0);
	pose(24);
	expect(hood.quaternion.x).toBeLessThan(-0.4);
	expect(helm.position.z).toBeCloseTo(from, 3);
	expect(at("Wrist_R_JNT").y).toBeLessThan(0.82);
	pose(25);
	expect(at("Head_JNT").y).toBeLessThan(head.y - 0.01);
	rig.pose({ clip: cruise, time: 0, clock: 31, tunnel: 0 });
	const pilotGeometry = vi.spyOn(other.geometry, "dispose");
	const mainGeometry = vi.spyOn(face.geometry, "dispose");
	rig.dispose();
	expect(pilotGeometry).toHaveBeenCalled();
	expect(mainGeometry).not.toHaveBeenCalled();
	expect(face.geometry.index).not.toBeNull();
	talk.update(2, "neutral", 0);
	talk.dispose();
});

const shaders = [
	{
		id: "standard",
		label: "標準",
		createSession: () => ({ activate() {}, deactivate() {} }),
	},
];

test("switching away while props load cancels them and does not revive the old deck", async () => {
	const maid = await parseEmbeddedGlb(bytes("maid"));
	const stage = createFlightStage(maid, shaders);
	const signals: AbortSignal[] = [];
	const redraw = vi.fn();
	const f = createVoyage().flight;
	vi.stubGlobal("fetch", async (url: string, opts: { signal: AbortSignal }) => {
		signals.push(opts.signal);
		return new Response(
			bytes(url.includes("cockpit") ? "cockpit" : "hologram-base"),
		);
	});
	try {
		stage.ask(f, redraw);
		stage.ask(f, redraw);
		stage.ask(undefined, redraw);
		expect(signals).toHaveLength(2);
		expect(signals.every((s) => s.aborted)).toBe(true);
		stage.ask(f, redraw);
		await vi.waitFor(() => expect(stage.active).toBe(true));
		expect(redraw).toHaveBeenCalledTimes(1);
		stage.ask(undefined, redraw);
		expect(stage.active).toBe(false);
	} finally {
		stage.dispose();
		vi.unstubAllGlobals();
	}
});

const figure = {
	bottom: 0,
	top: 1.6,
	centerX: 0,
	width: 0.63,
	faceX: 0,
	faceY: 1.45,
};
const views = [
	[1280, 720, 0],
	[1280, 720, -0.24],
	[420, 820, 0],
] as const;

test.each(views)(
	"without a ship the projector alone is fetched, and its light shows at the soles in a %s x %s view with x=%s",
	async (w, h, x) => {
		const asked: string[] = [];
		vi.stubGlobal("fetch", async (url: string) => {
			asked.push(url);
			return new Response(bytes("hologram-base"));
		});
		const stage = createProjectorStage(shaders);
		try {
			await stage.ask({ clock: 0 }, () => {});
			expect(asked).toEqual(["/avatars/hologram-base.glb"]);
			expect(stage.active).toBe(true);
			const frame = projectionFrame({ x, y: 0, zoom: 1 }, w / h, figure, false);
			let origin: Vector3 | undefined;
			const renderer = {
				render(scene: Scene, camera: Camera) {
					scene.updateMatrixWorld(true);
					camera.updateMatrixWorld(true);
					origin = scene
						.getObjectByName("ProjectionOrigin")!
						.getWorldPosition(new Vector3())
						.project(camera);
				},
				clearDepth: vi.fn(),
			} as unknown as WebGLRenderer;
			stage.draw(renderer, { figure, frame }, "hologram", 0);
			expect(renderer.clearDepth).toHaveBeenCalledOnce();
			expect(origin!.x).toBeCloseTo((-2 * frame.x) / frame.width, 5);
			expect(origin!.x).toBeCloseTo(2 * x, 5);
			expect(origin!.y).toBeCloseTo((-2 * frame.y) / frame.height, 5);
			// There is room for all of it under the figure.
			expect(origin!.y).toBeGreaterThan(-0.8);
			await stage.ask(undefined, () => {});
			expect(stage.active).toBe(false);
		} finally {
			stage.dispose();
			vi.unstubAllGlobals();
		}
	},
);

test("a projector that cannot be had is asked for once, and the figure is told", async () => {
	const fetched = vi.fn(async () => new Response(null, { status: 404 }));
	vi.stubGlobal("fetch", fetched);
	const stage = createProjectorStage(shaders);
	const redraw = vi.fn();
	try {
		await stage.ask({ clock: 0 }, redraw);
		await stage.ask({ clock: 1 }, redraw);
		expect([stage.active, stage.missing]).toEqual([false, true]);
		expect(fetched).toHaveBeenCalledOnce();
		expect(redraw).toHaveBeenCalledOnce();
	} finally {
		stage.dispose();
		vi.unstubAllGlobals();
	}
});

test.each(views)(
	"the projector follows the soles in a %s x %s view with x=%s",
	(w, h, x) => {
		const frame = projectionFrame({ x: x!, y: 0, zoom: 1 }, w! / h!, figure);
		const horizontal = 0.5 - frame.x / frame.width,
			feet = 0.5 + frame.y / frame.height;
		const { camera, eye, seat, pad } = solveBridge({
			width: w!,
			height: h!,
			horizontal,
			feet,
			span: frame.height,
		});
		const shown = (at: { x: number; z: number }, height: number) =>
			project(camera, [at.x, height - eye, at.z])!;
		const light = shown(
			pad!,
			(PROJECTOR.light / PROJECTOR.radius) * pad!.radius,
		);
		expect((light.x / camera.aspect + 1) / 2).toBeCloseTo(horizontal, 5);
		expect((1 - light.y) / 2).toBeCloseTo(feet, 5);
		const pilot = shown(seat, SEAT_TARGET.height);
		expect(pilot.y).toBeLessThan(-0.6);
		expect(pilot.x * light.x).toBeLessThan(0);
	},
);
