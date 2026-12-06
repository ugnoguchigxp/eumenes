import { useCallback, useEffect, useRef } from "react";
import type { DuelSide } from "./match";

const files = import.meta.glob<string>("./sounds/*.wav", {
	eager: true,
	query: "?url",
	import: "default",
});
const LANDING_URL = files["./sounds/land.wav"];
const CHAIN_URL = files["./sounds/chain.wav"];

/** Each board's sound sits on its own side: the user's tank is on the left, the agent's on the right. */
const PAN: Record<DuelSide, number> = { user: -0.35, agent: 0.35 };
/** The user's own sounds stand a little in front of the agent's. */
const LANDING_GAIN: Record<DuelSide, number> = { user: 0.9, agent: 0.7 };
const CHAIN_GAIN: Record<DuelSide, number> = { user: 0.8, agent: 0.6 };
/** Each step of a chain is a whole tone higher than the one before, up to an octave above the first clear. */
const CHAIN_STEP_SEMITONES = 2;
const CHAIN_MAX_SEMITONES = 12;

export type DuelSound = {
	/** Call from a user gesture: browsers start audio only after one. */
	unlock(): void;
	land(side: DuelSide): void;
	/** A clear of the given chain step (1 for the first clear). */
	chain(side: DuelSide, chain: number): void;
	close(): void;
};

/**
 * The duel's sound effects, played in this browser tab only. Without Web Audio (tests, old browsers) it stays
 * silent; a sound that has not loaded yet is skipped rather than played late.
 */
export function createDuelSound(): DuelSound {
	const Context =
		typeof AudioContext === "undefined" ? undefined : AudioContext;
	let context: AudioContext | undefined;
	let landing: AudioBuffer | undefined;
	let chainBuffer: AudioBuffer | undefined;
	let closed = false;

	async function decode(ctx: AudioContext, url: string | undefined) {
		if (!url) return undefined;
		try {
			const response = await fetch(url);
			if (!response.ok) return undefined;
			return await ctx.decodeAudioData(await response.arrayBuffer());
		} catch {
			return undefined;
		}
	}
	async function load(ctx: AudioContext) {
		const [land, chain] = await Promise.all(
			[LANDING_URL, CHAIN_URL].map((url) => decode(ctx, url)),
		);
		if (closed) return;
		landing = land;
		chainBuffer = chain;
	}
	function play(
		buffer: AudioBuffer | undefined,
		side: DuelSide,
		gain: number,
		rate = 1,
	) {
		const ctx = context;
		if (!ctx || ctx.state !== "running" || !buffer) return;
		const source = ctx.createBufferSource();
		source.buffer = buffer;
		source.playbackRate.value = rate;
		const volume = ctx.createGain();
		volume.gain.value = gain;
		const pan = ctx.createStereoPanner();
		pan.pan.value = PAN[side];
		source.connect(volume).connect(pan).connect(ctx.destination);
		source.start();
	}

	return {
		unlock() {
			if (!Context || closed) return;
			if (!context) {
				context = new Context();
				void load(context);
			}
			if (context.state === "suspended") void context.resume();
		},
		land(side) {
			play(landing, side, LANDING_GAIN[side]);
		},
		chain(side, chain) {
			const semitones = Math.min(
				CHAIN_MAX_SEMITONES,
				Math.max(0, chain - 1) * CHAIN_STEP_SEMITONES,
			);
			play(chainBuffer, side, CHAIN_GAIN[side], 2 ** (semitones / 12));
		},
		close() {
			closed = true;
			landing = undefined;
			chainBuffer = undefined;
			void context?.close();
			context = undefined;
		},
	};
}

/** The screen's sound effects, made on first use and closed with the screen. */
export function useDuelSound(): () => DuelSound {
	const ref = useRef<DuelSound | null>(null);
	useEffect(
		() => () => {
			ref.current?.close();
			ref.current = null;
		},
		[],
	);
	return useCallback(() => {
		ref.current ??= createDuelSound();
		return ref.current;
	}, []);
}
