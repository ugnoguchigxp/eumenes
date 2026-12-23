import {
	AnimationClip,
	MathUtils,
	type AnimationAction,
	type AnimationMixer,
	type KeyframeTrack,
	type Object3D,
} from "three";
import { gaits } from "@eumenes/backdrops/themes/walk";
import type { AvatarGait } from "./gait";
import type { LabPose } from "@eumenes/backdrops/themes/ai-lab";
import { labMotion } from "./lab-motion";

/** Share bindings with conversation so the mixer also restores the resting
 * values of tracks that only exist in a walk (e.g. the dress morphs). */
export function createLocomotion(
	root: Object3D,
	mixer: AnimationMixer,
	clips: AnimationClip[],
	neutral: string,
) {
	const walk = clips.find((clip) => clip.name === "motion_walk");
	const run = clips.find((clip) => clip.name === "motion_run");
	if (!walk || !run) return;

	const upper = new Set<string>();
	root.getObjectByName("Spine_JNT")?.traverse((node) => upper.add(node.name));
	const torso = (track: KeyframeTrack) => upper.has(track.name.split(".")[0]!);
	const face = (track: KeyframeTrack) => /^Face[_.]/.test(track.name);
	const part = (clip: AnimationClip, tracks: KeyframeTrack[], suffix = "") =>
		mixer.clipAction(
			new AnimationClip(clip.name + suffix, clip.duration, tracks),
		);

	function steps(clip: AnimationClip) {
		const tracks = clip.tracks.filter((track) => !face(track));
		const lower = part(
			clip,
			tracks.filter((track) => !torso(track)),
		);
		const upperBody = part(clip, tracks.filter(torso), "_upper");
		/** `lead`: the upper body runs whatever the conversation does. */
		return (cycle: number, weight: number, idle: number, lead = false) => {
			for (const action of [lower, upperBody]) {
				const amount = action === lower || lead ? weight : weight * idle;
				if (!amount) {
					if (action.isScheduled()) action.stop();
					continue;
				}
				action.paused = true;
				action.time = cycle * clip.duration;
				action.setEffectiveWeight(amount).play();
			}
		};
	}

	const walking = steps(walk);
	const room = labMotion(clips, mixer);
	const runningSteps = steps(run);
	/** Parts of each conversation clip that follow its action: the gesture's
	 * upper body, and the rest, which fades out as we set off. */
	const following = new Map<
		AnimationAction,
		{ gesture: boolean; upper?: AnimationAction; rest?: AnimationAction }
	>();
	let cycle = 0;
	let jog = 0;
	let running = 0;
	const follow = (
		action: AnimationAction,
		part: AnimationAction | undefined,
		share: number,
		influence = action.weight,
	) => {
		if (!part) return;
		const weight = action.isScheduled() ? influence * share : 0;
		if (!weight) {
			if (part.isScheduled()) part.stop();
			return;
		}
		part.setLoop(action.loop, action.repetitions);
		part.clampWhenFinished = action.clampWhenFinished;
		part.paused = action.paused;
		part.syncWith(action).setEffectiveWeight(weight).play();
	};
	return {
		/** How far the run has taken over the upper body from the conversation, 0 to 1. */
		get running() {
			return running;
		},
		/** Keep blinks and expressions. Walking, gestures take over the upper
		 * body; running, the run keeps it. */
		conversation(clip: AnimationClip) {
			const tracks = (
				keep: (track: KeyframeTrack) => boolean,
				suffix: string,
			) => {
				const kept = clip.tracks.filter(keep);
				return kept.length ? part(clip, kept, suffix) : undefined;
			};
			const gesture = clip.name !== neutral;
			const action = part(clip, clip.tracks.filter(face));
			following.set(action, {
				gesture,
				upper: tracks((t) => !face(t) && torso(t), "_upper"),
				rest: tracks((t) => !face(t) && !torso(t), "_standing"),
			});
			return action;
		},
		update(
			gait: AvatarGait | null | undefined,
			amount: number,
			idle: number,
			lab?: LabPose,
			dt = 0,
		) {
			const conversation = 1 - room(lab, dt);
			// Both clips start on the left foot. Sample the exact step drawn by
			// the road, even when the background and the model render at different rates.
			if (gait) {
				cycle = (gait.phase / (2 * Math.PI)) % 1;
				jog = MathUtils.smoothstep(
					gait.speed,
					gaits.walk.speed,
					gaits.jog.speed,
				);
			}
			running = amount * jog;
			for (const [action, { gesture, upper, rest }] of following) {
				if (lab) {
					// At the desk keep both feet planted and the skirt still.
					// Leave room for the monitor by bringing the hands closer.
					const reach = 0.68;
					const hands = gesture
						? action.weight * reach
						: 1 - (1 - idle) * reach;
					follow(action, upper, conversation, hands);
					follow(action, rest, conversation, gesture ? 0 : 1);
				} else {
					follow(action, upper, gesture ? 1 - running : 1 - amount);
					follow(action, rest, 1 - amount);
				}
			}
			// The upper bodies add up to one: the gestures' share the run takes
			// over goes to the run, on top of its share of the idle.
			walking(cycle, amount * (1 - jog), idle);
			runningSteps(cycle, running, idle, true);
		},
	};
}
