import { Quaternion, Vector3, type Object3D } from "three";
import type { AvatarMotion } from "../../../../../api/domains/delivery/contracts";
import { GLB_CHEST_UP_ZOOM } from "../framing";
import { gaits, type CompanionGait } from "@eumenes/backdrops/themes/walk";

export type AvatarGait = CompanionGait;

/** By this speed (m/s) the rider is back in the ordinary pose. */
const RIDE = 4.6;
/** A glance back by itself reaches this share of the full turn. */
const GLANCE = 0.6;
/** How long the figure stays turned after its voice ends, or after thinking, in seconds. */
const AFTER_SPEAKING = 3;
const AFTER_THINKING = 4;
/** Shares within each group: the head and neck lead, the chest follows. */
const turning = [
	{ joint: "Spine_JNT", share: 5 / 16, lead: false },
	{ joint: "Chest_JNT", share: 6 / 16, lead: false },
	{ joint: "Thorax_JNT", share: 5 / 16, lead: false },
	{ joint: "Neck_JNT", share: 33 / 68, lead: true },
	{ joint: "Head_JNT", share: 35 / 68, lead: true },
] as const;

const smooth = (x: number) => {
	const t = Math.min(1, Math.max(0, x));
	return t * t * (3 - 2 * t);
};
const rad = (degrees: number) => (degrees * Math.PI) / 180;
const between = (low: number, high: number) =>
	low + Math.random() * (high - low);

/** The walk supplies the view direction and a little chest-up motion.
 * The GLB owns the limbs, clothes and gestures. */
export function createCompanion(root: Object3D, hasFootsteps: boolean) {
	const turners = turning.flatMap(({ joint, share, lead }) => {
		const bone = root.getObjectByName(joint);
		return bone?.parent
			? [{ bone, share, lead, base: new Quaternion(), applied: false }]
			: [];
	});
	const axis = new Vector3();
	const turn = new Quaternion();
	const standing = root.position.clone();
	let walking = 0;
	/** How far another figure had come, whose place this one takes. */
	let handed = 0;
	/** 0 at a walk, 1 at a jog: running, only the face looks back. */
	let running = 0;
	let shoulders = 0;
	let roadYaw = 0;
	let halfTurn = -Math.PI;
	/** Positive turns back over the left shoulder, negative over the right. */
	let shoulder = 1;
	/** How far the upper body has turned back: the head and neck, and the chest after them. */
	let headBack = 0;
	let chestBack = 0;
	let engagedAt = Number.NEGATIVE_INFINITY;
	let holdFor = AFTER_THINKING;
	let glanceUntil = Number.NEGATIVE_INFINITY;
	let nextGlance: number | undefined;

	return {
		get walking() {
			return walking;
		},
		/** On from where another figure is, not from standing still; from the next moment on. */
		walkOn(share: number) {
			handed = share;
		},
		/** Undo our overlay before the mixer runs, then face along the pavement. */
		begin(
			dt: number,
			gait: AvatarGait | null | undefined,
			still: boolean,
			zoom = 1,
		) {
			for (const t of turners) {
				if (t.applied) t.bone.quaternion.copy(t.base);
				t.applied = false;
			}
			const speed = gait?.speed ?? 0;
			const goal =
				gait && !still
					? 1 - smooth((speed - gaits.jog.speed) / (RIDE - gaits.jog.speed))
					: 0;
			if (goal && gait) {
				// Keep the same half turn throughout a walk. Crossing straight ahead from
				// +179° to −179° then turns the figure through its back by just two degrees.
				if (!walking) {
					halfTurn = gait.roadYaw > 0 ? Math.PI : -Math.PI;
					roadYaw = gait.roadYaw;
					walking = handed;
				} else {
					roadYaw += (gait.roadYaw - roadYaw) * (1 - Math.exp(-dt / 0.12));
				}
			}
			handed = 0;
			const ease = still ? 1 : 1 - Math.exp(-dt / 0.35);
			// Without a walk the last pace is kept while the figure eases out of it.
			if (gait)
				running = smooth(
					(speed - gaits.walk.speed) / (gaits.jog.speed - gaits.walk.speed),
				);
			walking += (goal - walking) * ease;
			if (Math.abs(walking - goal) < 1e-3) walking = goal;
			// Only models without walking clips need the chest-up sway. Keep
			// the displacement small on screen even when zooming into the face.
			root.position.copy(standing);
			shoulders = 0;
			if (!hasFootsteps && gait && walking && zoom >= GLB_CHEST_UP_ZOOM) {
				const amount = (walking * GLB_CHEST_UP_ZOOM) / zoom;
				root.position.x -= gait.sway * amount * 0.6;
				root.position.y -= gait.bob * amount * 0.5;
				shoulders = gait.sway * amount * 4;
			}
			return (halfTurn - roadYaw) * walking;
		},
		/** A look back over one shoulder, layered over the GLB's conversation pose. */
		apply(
			time: number,
			dt: number,
			motion: AvatarMotion,
			speaking: boolean,
			gesture: boolean,
		) {
			if (!walking) {
				headBack = chestBack = 0;
				nextGlance = undefined;
				return;
			}
			// Attention: turned back while the conversation goes on, a while after, and now and then.
			const engaged =
				speaking || gesture || (motion !== "neutral" && motion !== "listening");
			if (engaged) {
				engagedAt = time;
				holdFor = speaking ? AFTER_SPEAKING : AFTER_THINKING;
			}
			const turned = time - engagedAt < holdFor;
			nextGlance ??= time + between(20, 60);
			if (turned) nextGlance = Math.max(nextGlance, time + between(20, 60));
			else if (time >= nextGlance) {
				glanceUntil = time + between(1.5, 3);
				nextGlance = glanceUntil + between(20, 60);
			}
			const aim = turned ? 1 : time < glanceUntil ? GLANCE : 0;
			// Pick a shoulder only once the last look has ended. Close to straight
			// ahead, keep the previous one rather than reacting to camera sway.
			if (aim && chestBack < 0.01 && Math.abs(roadYaw) > rad(2))
				shoulder = roadYaw > 0 ? -1 : 1;
			const ease = (now: number, rise: number) =>
				now + (aim - now) * (1 - Math.exp(-dt / (aim > now ? rise : 0.4)));
			headBack = ease(headBack, 0.12);
			chestBack = ease(chestBack, 0.2);

			// Aim just past the shoulder. Keep the neck and head within their authored
			// 85° range and let the torso supply the extra turn on a straight path.
			// Running, the body keeps running ahead and only the face turns, a little
			// (55°): a glance over the shoulder.
			const distance = Math.PI + shoulder * roadYaw;
			const back = Math.min(rad(145), Math.max(0, distance - rad(25)));
			const head = Math.min(rad(85 - 30 * running), back * 0.68);
			const torso = (back - head) * (1 - running);
			const swing = shoulders * (1 - headBack);
			for (const t of turners) {
				// Counter the shoulder swing at the neck so the gaze follows the path.
				const angle =
					t.share *
					(shoulder * walking * (t.lead ? head * headBack : torso * chestBack) +
						(t.lead ? -swing : swing));
				if (!angle) continue;
				t.base.copy(t.bone.quaternion);
				t.applied = true;
				t.bone.parent!.getWorldQuaternion(turn).invert();
				axis.set(0, 1, 0).applyQuaternion(turn);
				t.bone.quaternion.premultiply(turn.setFromAxisAngle(axis, angle));
			}
		},
	};
}
