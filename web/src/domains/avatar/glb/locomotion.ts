import {
	AnimationClip,
	MathUtils,
	type AnimationAction,
	type AnimationMixer,
	type KeyframeTrack,
	type Object3D,
} from "three";
import { gaits } from "../walk/walker";
import type { AvatarGait } from "./gait";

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
		return (cycle: number, weight: number, idle: number) => {
			for (const action of [lower, upperBody]) {
				const amount = action === lower ? weight : weight * idle;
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
	const running = steps(run);
	const standing = new Map<AnimationAction, AnimationAction>();
	let cycle = 0;
	let jog = 0;
	return {
		/** Keep blinks and expressions, and let gestures take over the upper
		 * body. The rest of each conversation clip fades out as we set off. */
		conversation(clip: AnimationClip) {
			const keep = (track: KeyframeTrack) =>
				face(track) || (clip.name !== neutral && torso(track));
			const action = part(clip, clip.tracks.filter(keep));
			const rest = clip.tracks.filter((track) => !keep(track));
			if (rest.length) standing.set(action, part(clip, rest, "_standing"));
			return action;
		},
		update(gait: AvatarGait | null | undefined, amount: number, idle: number) {
			for (const [action, rest] of standing) {
				const weight = action.isScheduled() ? action.weight * (1 - amount) : 0;
				if (!weight) {
					if (rest.isScheduled()) rest.stop();
					continue;
				}
				rest.setLoop(action.loop, action.repetitions);
				rest.clampWhenFinished = action.clampWhenFinished;
				rest.paused = action.paused;
				rest.syncWith(action).setEffectiveWeight(weight).play();
			}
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
			walking(cycle, amount * (1 - jog), idle);
			running(cycle, amount * jog, idle);
		},
	};
}
