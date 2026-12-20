import type { QueryClient } from "@tanstack/react-query";
import type { RunViewing } from "../../../../../api/domains/dialogue/contracts";
import type { VoiceTurn } from "../../../../../api/domains/voice-dialogue/contracts";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import type { VoiceIssue } from "./index";
import { queryRoots } from "../../../queryKeys";
import { invalidateDialogueViews } from "../../dialogue";
import { isCurrent, type VoiceMachine } from "./machine";
import type { InputLedger } from "./input-timing";

export type VoiceDraft = {
	viewing: () => RunViewing | undefined | Promise<RunViewing | undefined>;
	busy: boolean;
	rejected?: string;
	sendImages?: (
		commit: (ids: string[]) => Promise<VoiceTurn | undefined>,
		files?: undefined,
		draft?: undefined,
		preflight?: () => Promise<{
			requestId: string;
			text: string;
			viewing?: RunViewing;
		}>,
	) => Promise<VoiceTurn | undefined>;
};

export async function commitIdleInput(
	value: VoiceTurn,
	client: VoiceDialogueClient,
	cache: QueryClient,
	machine: VoiceMachine,
	idle: () => boolean,
	suspendInput: () => void,
	inputs: InputLedger,
	setError: (error: VoiceIssue) => void,
	screen?: { id: string; committed: (turn: VoiceTurn) => void },
	draft?: VoiceDraft,
) {
	const session = machine.get().session;
	const id = value.utteranceId;
	if (!session || session.pending || !idle() || inputs.committing.has(id))
		return;
	if (draft?.rejected) return suspendInput();
	inputs.committing.add(id);
	const current = () => {
		const state = machine.get();
		return isCurrent(state, session.token) && !state.session?.inactive;
	};
	// Capture the screen and timing when the transcript appears, before any upload.
	const timing = inputs.shown(id);
	const shown = draft?.viewing();
	const commit = async (ids?: string[]) => {
		const viewing = await shown;
		// A new segment, edit or stopped microphone may have superseded this draft.
		if (!current() || !idle() || machine.get().session?.pending) {
			inputs.committing.delete(id);
			return;
		}
		return client.voiceCommit(
			id,
			value.revision,
			viewing,
			timing,
			screen?.id,
			screen ? true : undefined,
			ids,
		);
	};
	try {
		const accepted = await (draft?.sendImages
			? draft.sendImages(commit, undefined, undefined, async () => ({
					requestId: id,
					text: value.text ?? " ",
					viewing: await shown,
				}))
			: commit());
		if (!accepted || !current()) return;
		if (draft?.sendImages && !accepted.runId)
			throw new Error(accepted.error ?? "voice_input_not_ready");
		screen?.committed(accepted);
		cache.setQueryData(
			[queryRoots.voiceDialogue, client.identity, id],
			(old: VoiceTurn | undefined) =>
				old && old.revision > accepted.revision ? old : accepted,
		);
		if (accepted.runId) invalidateDialogueViews(cache, client.identity, "main");
	} catch (e) {
		// A segment that arrived meanwhile continues this input; it is sent with that one.
		if (e instanceof Error && e.message === "voice_input_stale") return;
		if (!current()) return;
		if (draft?.sendImages) {
			if (!idle()) return;
			suspendInput();
		}
		setError({ cause: e, turn: value });
	}
}
