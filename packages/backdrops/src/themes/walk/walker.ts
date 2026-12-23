import { APRON, HALF, KERB, PAVEMENT, surfaceAt, type Road } from "./road";
import type { WalkPace } from "./environment";
import { steps } from "../../parts/steps";

/** Where one walks or jogs: along the middle of the pavement on the road's right. */
export const KEEP = HALF + APRON + KERB + (PAVEMENT - KERB) / 2;

/** How one goes along the road, at each pace. */
type Gait = {
	/** Metres a second, and the length of one step (for a bike, one turn of the pedals). */
	speed: number;
	stride: number;
	/** The eye's height over what one goes on, and how far right of the road's centre. */
	eye: number;
	keep: number;
	/** How much the eyes rise and fall with each step, and sway side to side. */
	bob: number;
	sway: number;
	/** How far ahead along the road the eyes rest. */
	ahead: number;
	/** Whether one leans into the bends, as on a bike. */
	leans: boolean;
	/** How often one looks round at a view: on a bike, seldom. */
	glances: number;
};
/** On foot, the figure's own steps (../../parts/steps.ts). */
export const gaits: Record<WalkPace, Gait> = {
	walk: {
		speed: steps.walk.stride * steps.walk.rate,
		stride: steps.walk.stride,
		eye: 1.6,
		keep: KEEP,
		bob: 0.022,
		sway: 0.012,
		ahead: 17,
		leans: false,
		glances: 1,
	},
	jog: {
		speed: steps.jog.stride * steps.jog.rate,
		stride: steps.jog.stride,
		eye: 1.62,
		keep: KEEP,
		bob: 0.06,
		sway: 0.02,
		ahead: 24,
		leans: false,
		glances: 0.6,
	},
	// On the asphalt, a little inside the edge line, with the traffic that is not there.
	bike: {
		speed: 7.5,
		stride: 5.6,
		eye: 1.45,
		keep: HALF - 0.75,
		bob: 0.004,
		sway: 0.008,
		ahead: 42,
		leans: true,
		glances: 0.3,
	},
};
/** The eye's height on foot, for tests. */
export const EYE = gaits.walk.eye;
/** How often the walker looks round to see whether the view has opened, in metres walked. */
const LOOK_EVERY = 4;
/** The companion walks this many metres ahead, on the parallel pavement. */
const COMPANION_AHEAD = 2;

const wrap = (a: number) => {
	let r = a % (2 * Math.PI);
	if (r > Math.PI) r -= 2 * Math.PI;
	if (r < -Math.PI) r += 2 * Math.PI;
	return r;
};

export type Pose = {
	/** The eye, in the world's metres. */
	eye: [number, number, number];
	/** Which way the eyes look: turned from +x towards +z, and up from level, in radians; head roll. */
	yaw: number;
	/** Pavement tangent at the companion relative to the rendered view, positive to the right. */
	roadYaw: number;
	/** Radians from left foot contact. Two steps span one clip cycle. */
	phase: number;
	/** Step motion in metres, shared by the camera and the chest-up figure. */
	bob: number;
	sway: number;
	pitch: number;
	roll: number;
	/** Metres walked. */
	walked: number;
	/** World-space travel velocity [vx, vy, vz] in m/s and scalar speed. */
	velocity: [number, number, number];
	speed: number;
};

/**
 * Someone going along the road on and on, on foot, jogging or on a road bike: their eyes follow
 * the road ahead round its bends, they bob a little with each step (or lean into the bends on the
 * bike), and where the land opens out to one side (down over the sea, across a valley, out over
 * the highland) they now and then turn their head to take it in. A change of pace comes in over
 * a few seconds: speeding up, and moving between the pavement and the road.
 */
export function createWalker(road: Road, start = 0, pace: WalkPace = "walk") {
	let walked = start;
	let target = gaits[pace];
	const gait: Gait = { ...target };
	let phase = 0;
	let lean = 0;
	let yaw = Number.NaN;
	let pitch = 0;
	let glance = 0;
	let glanceAim = 0;
	let lookedAt = Number.NEGATIVE_INFINITY;

	/** How open the view is towards `way` from the eye: the ground falling away, or water. */
	function openness(eye: Pose["eye"], way: number) {
		let open = 0;
		const world = road.world;
		for (const d of [60, 160, 420, 1000]) {
			const x = eye[0] + Math.cos(way) * d;
			const z = eye[2] + Math.sin(way) * d;
			const h = world.heightAt(x, z);
			// The ground well below the eye's level, seen over a drop: the further the better.
			const below = (eye[1] - Math.max(h, 0)) / d;
			open += Math.min(1, Math.max(0, below * 5 + (h < 0.5 ? 0.35 : 0)));
		}
		return open / 4;
	}

	function look(eye: Pose["eye"], heading: number, hairpin: number) {
		if (walked - lookedAt < LOOK_EVERY) return;
		lookedAt = walked;
		glanceAim = 0;
		// In a hairpin the eyes are on the road; and the walker looks round only now and then.
		if (hairpin) return;
		const mood = road.world.noise(walked / 140, 4.5, 2);
		if (mood < 1 - 0.5 * gait.glances) return;
		const left = openness(eye, heading - 1.05);
		const right = openness(eye, heading + 1.05);
		const ahead = openness(eye, heading);
		const best = Math.max(left, right);
		// Only a view that is wider to one side than ahead is worth turning for.
		if (best < 0.3 || best < ahead + 0.05) return;
		glanceAim = (right > left ? 1 : -1) * Math.min(0.55, 0.28 + best * 0.4);
	}

	return {
		get walked() {
			return walked;
		},
		/** The pace from now on: walking, jogging or riding. */
		set pace(next: WalkPace) {
			target = gaits[next];
		},
		/** Takes up the chosen pace at once, as before the first step. */
		settle() {
			Object.assign(gait, target);
		},
		/** Goes on for `seconds`, easing into the chosen pace. */
		step(seconds: number) {
			const toward = (key: keyof Omit<Gait, "leans">, tau: number) => {
				gait[key] += (target[key] - gait[key]) * (1 - Math.exp(-seconds / tau));
			};
			toward("speed", 2.5);
			toward("keep", 3);
			for (const key of [
				"stride",
				"eye",
				"bob",
				"sway",
				"ahead",
				"glances",
			] as const)
				toward(key, 2);
			gait.leans = target.leans;
			const metres =
				gait.speed * (1 + 0.04 * Math.sin(walked * 0.011)) * seconds;
			walked += metres;
			phase += (metres / gait.stride) * Math.PI;
		},
		/**
		 * Where the eyes are and which way they look after `seconds` since the last pose (0 for a still
		 * picture: no bobbing, and the eyes straight down the road).
		 */
		pose(seconds: number, still: boolean): Pose {
			road.extend(walked + gait.ahead + 60);
			const here = road.at(walked);
			const side = [-Math.sin(here.heading), Math.cos(here.heading)] as const;
			const bob = still ? 0 : gait.bob * (1 - Math.cos(2 * phase)) * 0.5;
			const sway = still ? 0 : gait.sway * Math.sin(phase);
			const eye: Pose["eye"] = [
				here.x + side[0] * (gait.keep + sway),
				here.y + surfaceAt(here, gait.keep) + gait.eye + bob,
				here.z + side[1] * (gait.keep + sway),
			];
			const there = road.at(walked + gait.ahead);
			const tSide = [
				-Math.sin(there.heading),
				Math.cos(there.heading),
			] as const;
			const tx = there.x + tSide[0] * 0.8 - eye[0];
			const tz = there.z + tSide[1] * 0.8 - eye[2];
			const ty = there.y + gait.eye - 0.25 - eye[1];
			const aimYaw = Math.atan2(tz, tx);
			const aimPitch = Math.atan2(ty, Math.hypot(tx, tz)) - 0.03;
			const settle =
				still || Number.isNaN(yaw) ? 1 : 1 - Math.exp(-seconds / 0.9);
			yaw = Number.isNaN(yaw) ? aimYaw : yaw + wrap(aimYaw - yaw) * settle;
			pitch += (aimPitch - pitch) * settle;
			// On the bike one leans into a bend as far as the speed and the bend ask.
			const leanAim = gait.leans
				? -Math.max(
						-0.35,
						Math.min(
							0.35,
							Math.atan((gait.speed * gait.speed * here.curve) / 9.8),
						),
					)
				: 0;
			lean += (leanAim - lean) * (still ? 1 : 1 - Math.exp(-seconds / 0.6));
			if (still) glance = 0;
			else {
				look(eye, here.heading, here.hairpin);
				glance += (glanceAim - glance) * (1 - Math.exp(-seconds / 2.6));
			}
			const speed = gait.speed;
			const viewYaw = yaw + glance;
			return {
				eye,
				yaw: viewYaw,
				roadYaw: wrap(road.at(walked + COMPANION_AHEAD).heading - viewYaw),
				phase,
				bob,
				sway,
				pitch: pitch + Math.abs(glance) * 0.05,
				roll: still ? lean : lean + 0.0025 * Math.sin(phase),
				walked,
				velocity: [
					Math.cos(here.heading) * speed,
					here.grade * speed,
					Math.sin(here.heading) * speed,
				],
				speed,
			};
		},
	};
}
export type Walker = ReturnType<typeof createWalker>;
/** What the figure that walks ahead has to know of the walker's going. */
export type CompanionGait = Pick<
	Pose,
	"speed" | "roadYaw" | "phase" | "bob" | "sway"
>;
