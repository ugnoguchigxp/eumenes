import type { QueryClient } from "@tanstack/react-query";
import type { VoiceTurn } from "../../../../../api/domains/voice-dialogue/contracts";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import type { AudioController } from "../../audio";
import type { VoiceIssue } from "./index";
import { queryRoots } from "../../../queryKeys";
import type { RecognitionCandidate } from "./input-session";
import { isCurrent, type VoiceMachine } from "./machine";
import type { InputLedger } from "./input-timing";

export function commitIdleInput(
	value: VoiceTurn,
	client: VoiceDialogueClient,
	cache: QueryClient,
	machine: VoiceMachine,
	inputEnabled: boolean,
	candidate: RecognitionCandidate | null,
	controller: AudioController | null,
	inputs: InputLedger,
	setError: (error: VoiceIssue) => void,
	screen?: { id: string; committed: (turn: VoiceTurn) => void },
) {
	const session = machine.get().session;
	if (
		!inputEnabled ||
		!session ||
		session.pending ||
		candidate ||
		controller?.isInputBusy?.() ||
		inputs.committing.has(value.utteranceId)
	)
		return;
	inputs.committing.add(value.utteranceId);
	// The transcript is on screen now (this runs with the render that shows it).
	const negotiation: [string?, true?] = screen ? [screen.id, true] : [];
	void client
		.voiceCommit(
			value.utteranceId,
			value.revision,
			undefined,
			inputs.shown(value.utteranceId),
			...negotiation,
		)
		.then((accepted) => {
			const state = machine.get();
			if (isCurrent(state, session.token) && !state.session?.inactive) {
				screen?.committed(accepted);
				cache.setQueryData(
					[queryRoots.voiceDialogue, client.identity, value.utteranceId],
					(old: VoiceTurn | undefined) =>
						old && old.revision > accepted.revision ? old : accepted,
				);
			}
		})
		.catch((e) => {
			// A segment that arrived meanwhile continues this input; it is sent with that one.
			if (e instanceof Error && e.message === "voice_input_stale") return;
			const state = machine.get();
			if (isCurrent(state, session.token) && !state.session?.inactive)
				setError({ cause: e, turn: value });
		});
}
