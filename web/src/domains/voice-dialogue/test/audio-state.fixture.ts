import type { UpdateAudio } from "../../audio";

type Change = Parameters<UpdateAudio>[0];

/** Stands in for the audio provider: keeps what the hook under test told it. */
export function audioState() {
	let state: Change = { phase: "idle", level: 0 };
	return {
		update: (change: Change) => {
			state = { ...state, ...change };
		},
		current: () => state,
	};
}
