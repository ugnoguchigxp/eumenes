import {
	AnimationMixer,
	LoopOnce,
	Mesh,
	type AnimationClip,
	type Object3D,
} from "three";
import type {
	AvatarMotion,
	DeliveryEmotion,
} from "../../../../../api/domains/delivery/contracts";
import type { AvatarCue } from "../controller";

// Both exports carry the same ten authored actions. Use only accepted delivery
// metadata, never the text of a conversation, to choose a gesture.
const motions = {
	neutral: "motion_neutral",
	speaking: "motion_speaking",
	thinking: "motion_curious",
	listening: "motion_agreeing",
	greeting: "motion_greeting",
	agreeing: "motion_agreeing",
	joyful: "emotion_enjoyment",
	surprised: "motion_surprised",
	shy: "motion_shy",
	curious: "emotion_curiosity",
	distant: "motion_curious",
	downcast: "emotion_sadness",
	sleepy: "emotion_sadness",
} as const satisfies Record<AvatarMotion, string>;

const emotions: Record<Exclude<DeliveryEmotion, "none">, AvatarMotion> = {
	warmth: "agreeing",
	joy: "joyful",
	empathy: "downcast",
	curiosity: "curious",
	surprise: "surprised",
	enjoyment: "joyful",
	wry: "shy",
	admiration: "surprised",
	relief: "agreeing",
	shy: "shy",
	confusion: "curious",
	sadness: "downcast",
	apologetic: "downcast",
	worry: "downcast",
	dislike: "distant",
	anger: "distant",
};

function mouthTargets(root: Object3D) {
	const targets: Array<{ weights: number[]; open: number; vowels: number[] }> =
		[];
	root.traverse((mesh) => {
		if (!(mesh instanceof Mesh)) return;
		const dict = mesh.morphTargetDictionary;
		const weights = mesh.morphTargetInfluences;
		if (!dict || !weights || dict.ParamMouthOpenY === undefined) return;
		const vowels = Object.entries(dict)
			.filter(([name]) => /^Vowel[AIUEO]$/.test(name))
			.map(([, index]) => index);
		targets.push({ weights, open: dict.ParamMouthOpenY, vowels });
	});
	return targets;
}

export function createGlbMotion(root: Object3D, clips: AnimationClip[]) {
	const mixer = new AnimationMixer(root);
	const mouths = mouthTargets(root);
	const actions = new Map(
		clips.map((clip) => [clip.name, mixer.clipAction(clip)]),
	);
	const idle = actions.get(motions.neutral);
	if (!idle) throw new Error("Missing neutral motion");
	idle.play();
	for (const [name, action] of actions) {
		if (action === idle) continue;
		action.setEffectiveWeight(0);
		if (name !== motions.speaking) {
			action.setLoop(LoopOnce, 1);
			action.clampWhenFinished = true;
		}
	}
	let lastTime = 0;
	let lastGesture: string | undefined;
	return {
		update(
			time: number,
			motion: AvatarMotion,
			mouth: number,
			intensity = 1,
			cue?: AvatarCue | null,
		) {
			const dt = Math.min(0.1, Math.max(0, time - lastTime));
			lastTime = time;
			const emotion = cue?.emotion === "none" ? undefined : cue?.emotion;
			const name = motions[emotion ? emotions[emotion] : motion];
			const gesture =
				name !== motions.neutral && name !== motions.speaking
					? actions.get(name)
					: undefined;
			const key = gesture
				? `${cue?.gestureKey ?? cue?.key ?? "phase"}:${emotion ?? motion}`
				: undefined;
			if (gesture && key !== lastGesture) gesture.reset().play();
			lastGesture = key;
			const speaking = cue?.speaking ?? (motion === "speaking" || mouth > 0);
			const target = gesture?.isRunning()
				? gesture
				: speaking
					? actions.get(motions.speaking)
					: undefined;
			if (target && !target.isRunning()) target.reset().play();

			// Keep idle ticking under gestures. Blend from all remaining weights on
			// interruption, including when a second cue arrives during a fade.
			const ease = time === 0 ? 1 : 1 - Math.exp(-dt / 0.16);
			const strength = Number.isFinite(intensity)
				? Math.min(1, Math.max(0, intensity))
				: 1;
			let total = 0;
			for (const action of actions.values()) {
				if (action === idle || !action.isScheduled()) continue;
				const goal = action === target ? strength : 0;
				const weight = action.weight + (goal - action.weight) * ease;
				if (!goal && weight < 0.001) {
					action.stop().setEffectiveWeight(0);
					continue;
				}
				action.setEffectiveWeight(weight);
				total += weight;
			}
			if (time === 0) idle.reset();
			idle.setEffectiveWeight(Math.max(0, 1 - total));
			mixer.update(dt);
			// Authored vowels must not keep moving after playback stops. Preserve
			// smiles, eyes and brows from the clip on every face/lip mesh.
			for (const { weights, open, vowels } of mouths) {
				for (const index of vowels) weights[index] = 0;
				weights[open] = Number.isFinite(mouth)
					? Math.max(0, Math.min(0.7, mouth))
					: 0;
			}
		},
		dispose() {
			mixer.stopAllAction();
			mixer.uncacheRoot(root);
		},
	};
}
