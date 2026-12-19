import { Mesh, type Object3D } from "three";
import type { VowelMix } from "../../audio";
import { createExpressionMask } from "./expression-mask";

const vowelNames = ["A", "I", "U", "E", "O"] as const;
// The five poses from the batler preview, in a/i/u/e/o order.
const batlerJaw: VowelMix = [0.85, 0.008, 0.015, 0.34, 0.46];
const batlerSpread: VowelMix = [0.09, 0.94, 0, 0.64, 0];
const batlerRound: VowelMix = [0, 0, 0.78, 0, 0.84];
const batlerSmile: VowelMix = [0, 0.19, 0.015, 0.07, 0];
// The older VowelA…O keys shape the lips around a separate jaw opening.
// The rigged maid's five vowel poses already include the jaw.
const nativeJaw: VowelMix = [0.68, 0.24, 0.16, 0.42, 0.52];

function targets(root: Object3D) {
	const items: Array<{
		weights: number[];
		open: number;
		native: Array<number | undefined>;
		fullPoses: boolean;
		mask?: (amount: number) => void;
		batler?: {
			spread: number;
			round: number;
			surprise?: number;
			smile?: number;
			authoredSmile?: number;
		};
	}> = [];
	root.traverse((mesh) => {
		if (!(mesh instanceof Mesh)) return;
		const dict = mesh.morphTargetDictionary;
		const weights = mesh.morphTargetInfluences;
		if (!dict || !weights) return;
		const open = dict.Talk ?? dict.ParamMouthOpenY;
		if (open === undefined) return;
		const fullPoses = dict.Talk !== undefined;
		const native = vowelNames.map(
			(key) => dict[fullPoses ? key : "Vowel" + key],
		);
		const spread = dict.SpeechSpread;
		const round = dict.SpeechRound;
		items.push({
			weights,
			open,
			native,
			fullPoses,
			mask: fullPoses
				? createExpressionMask(mesh, [open, ...native])
				: undefined,
			batler:
				spread !== undefined && round !== undefined
					? {
							spread,
							round,
							surprise: dict.SoftSurprise,
							smile: dict["Mouth form"],
						}
					: undefined,
		});
	});
	return items;
}

function smooth(value: number) {
	const t = Math.min(1, Math.max(0, value));
	return t * t * (3 - 2 * t);
}

function blend(amounts: VowelMix, shape: VowelMix) {
	return amounts.reduce((sum, weight, i) => sum + weight * shape[i]!, 0);
}

export function createMouthMotion(root: Object3D) {
	const items = targets(root);
	const hasBatlerShapes = items.some(({ batler }) => batler);
	let level = 0;
	return {
		dispose() {
			for (const { mask } of items) mask?.(0);
		},
		restore() {
			for (const { weights, batler } of items) {
				if (batler?.smile !== undefined && batler.authoredSmile !== undefined) {
					weights[batler.smile] = batler.authoredSmile;
					batler.authoredSmile = undefined;
				}
			}
		},
		update(time: number, dt: number, mouth: number, vowels?: VowelMix) {
			const open = Number.isFinite(mouth)
				? Math.max(0, Math.min(0.7, mouth))
				: 0;
			if (hasBatlerShapes) {
				const target = open / 0.7;
				const response = target > level ? 0.05 : 0.075;
				level =
					time === 0
						? 0
						: level + (target - level) * (1 - Math.exp(-dt / response));
			}
			const travel = smooth((level - 0.018) / (0.78 - 0.018));
			const jaw = smooth((level - 0.22) / (0.84 - 0.22));
			const rounding = 1 - smooth((level - 0.08) / (0.49 - 0.08));
			const envelope = time > 0 ? smooth((open - 0.016) / 0.25) : 0;
			const quiet = vowels
				? 0.27 *
					(1 -
						Math.min(
							1,
							vowels.reduce((sum, value) => sum + value, 0),
						))
				: 1;
			for (const {
				weights,
				open: openIndex,
				native,
				fullPoses,
				mask,
				batler,
			} of items) {
				if (batler) {
					weights[openIndex] = travel * jaw * 0.83 * quiet;
					weights[batler.spread] =
						travel * (1 - jaw) * (1 - rounding) * 0.94 * quiet;
					weights[batler.round] = travel * (1 - jaw) * rounding * quiet;
					if (vowels) {
						weights[openIndex] =
							weights[openIndex]! + envelope * blend(vowels, batlerJaw);
						weights[batler.spread] =
							weights[batler.spread]! + envelope * blend(vowels, batlerSpread);
						weights[batler.round] =
							weights[batler.round]! + envelope * blend(vowels, batlerRound);
						if (batler.smile !== undefined) {
							batler.authoredSmile = weights[batler.smile] ?? 0;
							weights[batler.smile] = Math.min(
								1,
								batler.authoredSmile + envelope * blend(vowels, batlerSmile),
							);
						}
					}
					if (batler.surprise !== undefined)
						weights[batler.surprise] =
							(weights[batler.surprise] ?? 0) *
							(1 - Math.max(travel, envelope * (1 - quiet)));
				} else {
					mask?.(envelope);
					const active = vowels && native.every((index) => index !== undefined);
					weights[openIndex] = active
						? open * quiet +
							(fullPoses ? 0 : envelope * blend(vowels, nativeJaw))
						: open;
					for (const [i, index] of native.entries()) {
						if (index !== undefined)
							weights[index] = active ? envelope * vowels[i]! : 0;
					}
				}
			}
		},
	};
}
