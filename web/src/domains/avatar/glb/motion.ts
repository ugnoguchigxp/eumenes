import {
	AnimationMixer,
	LoopOnce,
	Mesh,
	Quaternion,
	Vector3,
	type AnimationAction,
	type AnimationClip,
	type Object3D,
} from "three";
import type {
	AvatarMotion,
	DeliveryEmotion,
} from "../../../../../api/domains/delivery/contracts";
import type { AvatarCue } from "../contracts";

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
	const targets: Array<{
		weights: number[];
		open: number;
		vowels: number[];
		trace?: { spread: number; round: number; surprise?: number };
	}> = [];
	root.traverse((mesh) => {
		if (!(mesh instanceof Mesh)) return;
		const dict = mesh.morphTargetDictionary;
		const weights = mesh.morphTargetInfluences;
		if (!dict || !weights || dict.ParamMouthOpenY === undefined) return;
		const vowels = Object.entries(dict)
			.filter(([name]) => /^Vowel[AIUEO]$/.test(name))
			.map(([, index]) => index);
		const spread = dict.SpeechSpread;
		const round = dict.SpeechRound;
		const trace =
			spread !== undefined && round !== undefined
				? { spread, round, surprise: dict.SoftSurprise }
				: undefined;
		targets.push({ weights, open: dict.ParamMouthOpenY, vowels, trace });
	});
	return targets;
}

// The sadness clip only moves the face and the head a little. While it plays, the upper body
// leans forward about the figure's left-right axis on top of the pose the mixer wrote. The angles
// are the total at the peak, shared by the joints from the waist up to the head; a joint the
// model lacks is skipped. A bow drops quickly, holds and comes back; a downcast pose drops slowly.
const leaning = [
	{ joint: "Spine_JNT", bow: 6, lower: 3 },
	{ joint: "Chest_JNT", bow: 7, lower: 4 },
	{ joint: "Neck_JNT", bow: 7, lower: 5 },
	{ joint: "Head_JNT", bow: 10, lower: 6 },
] as const;
const postures = {
	bow: { rise: 0.15, hold: 0.6 },
	lower: { rise: 0.35, hold: 0.75 },
} as const;

function smooth(x: number) {
	const t = Math.min(1, Math.max(0, x));
	return t * t * (3 - 2 * t);
}

function lean(progress: number, { rise, hold }: (typeof postures)[Posture]) {
	if (progress < rise) return smooth(progress / rise);
	if (progress < hold) return 1;
	return smooth((1 - progress) / (1 - hold));
}

type Posture = keyof typeof postures;

/** A gesture that an emotion started; it plays to its end whatever happens to the cue. */
type HeldGesture = {
	action: AnimationAction;
	key: string;
	utterance?: string;
	/** The run whose answer the gesture expresses, and the emotion it was started for. */
	runId?: string;
	emotion: string;
};

function leaningJoints(root: Object3D) {
	return leaning.flatMap(({ joint, bow, lower }) => {
		const bone = root.getObjectByName(joint);
		return bone?.parent
			? [{ bone, bow, lower, base: new Quaternion(), applied: false }]
			: [];
	});
}

export function createGlbMotion(
	root: Object3D,
	clips: AnimationClip[],
	downcast = { leanScale: 1, chestTiltDegrees: 0 },
) {
	const mixer = new AnimationMixer(root);
	const mouths = mouthTargets(root);
	const hasSpeechShapes = mouths.some(({ trace }) => trace);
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
	const sadness = actions.get(motions.downcast);
	const joints = leaningJoints(root);
	const frame = root.getObjectByName("Root_JNT") ?? root;
	const axis = new Vector3();
	const parentTurn = new Quaternion();
	const chestTiltAxis = new Vector3();
	const turn = new Quaternion();
	let posture: Posture = "lower";
	let held: HeldGesture | undefined;
	let lastTime = 0;
	let lastGesture: string | undefined;
	let speechLevel = 0;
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
			// The previous frame's lean is undone for a joint the mixer does not write.
			for (const joint of joints) {
				if (joint.applied) joint.bone.quaternion.copy(joint.base);
				joint.applied = false;
			}
			const emotion = cue?.emotion === "none" ? undefined : cue?.emotion;
			const name = motions[emotion ? emotions[emotion] : motion];
			const gesture =
				name !== motions.neutral && name !== motions.speaking
					? actions.get(name)
					: undefined;
			const utterance = cue ? (cue.gestureKey ?? cue.key) : undefined;
			// The same answer reached by another cue (its text, then its reading) carries on.
			const sameAnswer =
				!!held &&
				!!emotion &&
				!!cue?.runId &&
				cue.runId === held.runId &&
				emotion === held.emotion;
			// A still frame, another utterance or thinking cuts the emotion's gesture short.
			if (
				held &&
				(time === 0 ||
					(cue
						? utterance !== held.utterance && !sameAnswer
						: motion === "thinking"))
			)
				held = undefined;
			const key = gesture
				? `${utterance ?? "phase"}:${emotion ?? motion}`
				: undefined;
			if (gesture && emotion) {
				if (held && sameAnswer) {
					held.key = key!;
					held.utterance = utterance;
				} else if (key !== held?.key) {
					gesture.reset().play();
					held = {
						action: gesture,
						key: key!,
						utterance,
						runId: cue?.runId,
						emotion,
					};
					if (gesture === sadness)
						posture = emotion === "apologetic" ? "bow" : "lower";
					lastGesture = key;
				}
			} else if (!held?.action.isRunning()) {
				if (gesture && key !== lastGesture) {
					gesture.reset().play();
					if (gesture === sadness) posture = "lower";
				}
				lastGesture = key;
			}
			const speaking = cue?.speaking ?? (motion === "speaking" || mouth > 0);
			const target = held?.action.isRunning()
				? held.action
				: gesture?.isRunning()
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
			if (sadness?.isScheduled()) {
				const amount =
					(posture === "lower" ? downcast.leanScale : 1) *
					sadness.weight *
					lean(sadness.time / sadness.getClip().duration, postures[posture]);
				if (amount > 0) {
					const facing = frame.getWorldQuaternion(turn);
					axis.set(1, 0, 0).applyQuaternion(facing);
					chestTiltAxis.set(0, 0, 1).applyQuaternion(facing);
					for (const joint of joints) {
						const { bone, base } = joint;
						base.copy(bone.quaternion);
						joint.applied = true;
						bone.parent!.getWorldQuaternion(parentTurn).invert();
						turn.setFromAxisAngle(
							axis.clone().applyQuaternion(parentTurn),
							(amount * joint[posture] * Math.PI) / 180,
						);
						bone.quaternion.premultiply(turn);
						if (
							posture === "lower" &&
							bone.name === "Chest_JNT" &&
							downcast.chestTiltDegrees
						) {
							turn.setFromAxisAngle(
								chestTiltAxis.applyQuaternion(parentTurn),
								(amount * downcast.chestTiltDegrees * Math.PI) / 180,
							);
							bone.quaternion.premultiply(turn);
						}
					}
				}
			}
			const level = Number.isFinite(mouth)
				? Math.max(0, Math.min(0.7, mouth))
				: 0;
			if (hasSpeechShapes) {
				const targetLevel = level / 0.7;
				const response = targetLevel > speechLevel ? 0.05 : 0.075;
				speechLevel =
					time === 0
						? 0
						: speechLevel +
							(targetLevel - speechLevel) * (1 - Math.exp(-dt / response));
			}
			const travel = smooth((speechLevel - 0.018) / (0.78 - 0.018));
			const jaw = smooth((speechLevel - 0.22) / (0.84 - 0.22));
			const rounding = 1 - smooth((speechLevel - 0.08) / (0.49 - 0.08));
			for (const { weights, open, vowels, trace } of mouths) {
				for (const index of vowels) weights[index] = 0;
				if (trace) {
					// Start with a small lip shape before giving the jaw its full range.
					weights[open] = travel * jaw * 0.83;
					weights[trace.spread] = travel * (1 - jaw) * (1 - rounding) * 0.94;
					weights[trace.round] = travel * (1 - jaw) * rounding;
					if (trace.surprise !== undefined)
						weights[trace.surprise] =
							(weights[trace.surprise] ?? 0) * (1 - travel);
				} else {
					weights[open] = level;
				}
			}
		},
		dispose() {
			mixer.stopAllAction();
			mixer.uncacheRoot(root);
		},
	};
}
