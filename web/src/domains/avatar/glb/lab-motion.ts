import {
	AnimationClip,
	type AnimationAction,
	type AnimationMixer,
} from "three";
import type { LabPose } from "@eumenes/backdrops/themes/ai-lab";

/** The lower body, arms, dress and hair play in lockstep. The conversation mixer
 * still owns every facial track, including vowels, throughout a walk. */
export function labMotion(clips: AnimationClip[], mixer: AnimationMixer) {
	const actions = new Map<string, AnimationAction>();
	let ready = false;
	return (pose?: LabPose, dt = 0) => {
		if (!pose) {
			if (ready)
				for (const action of actions.values())
					action.stop().setEffectiveWeight(0);
			ready = false;
			return 0;
		}
		const { activity, sample } = pose;
		const name = activity === "walk" ? "motion_walk" : "motion_lab_" + activity;
		if (activity !== "desk" && !actions.has(name)) {
			const clip = clips.find((c) => c.name === name);
			if (!clip) return 0;
			const tracks = clip.tracks.filter((t) => !/^Face[_.]/.test(t.name));
			const action = mixer.clipAction(
				new AnimationClip("lab/" + name, clip.duration, tracks),
			);
			actions.set(name, action.setEffectiveWeight(0));
		}
		const ease = ready ? 1 - Math.exp(-dt / 0.105) : 1;
		ready = true;
		let total = 0;
		for (const [key, action] of actions) {
			const active = key === name;
			const amount = action.weight + ((active ? 1 : 0) - action.weight) * ease;
			if (!active && amount < 0.001) {
				if (action.isScheduled()) action.stop().setEffectiveWeight(0);
				continue;
			}
			action.paused = true;
			if (active)
				action.time =
					activity === "walk" ? sample * action.getClip().duration : sample;
			action.setEffectiveWeight(amount).play();
			total += amount;
		}
		return Math.min(1, total);
	};
}
