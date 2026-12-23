import type { QueryClient } from "@tanstack/react-query";
import type { RunViewing } from "../../../../../api/domains/dialogue/contracts";
import type { VoiceTurn } from "../../../../../api/domains/voice-dialogue/contracts";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import type { VoiceIssue } from "./index";
import { queryRoots } from "../../../queryKeys";
import { invalidateDialogueViews } from "../../dialogue";
import { isCurrent, type VoiceMachine } from "./machine";
import { sameVoiceInput } from "./input-session";
import type { InputLedger } from "./input-timing";

export type VoiceDraft = {
	viewing: () => RunViewing | undefined | Promise<RunViewing | undefined>;
	busy: boolean;
	rejected?: string;
	sendImages?: (
		commit: (ids: string[]) => Promise<VoiceTurn | undefined>,
		files?: undefined,
		draft?: { utteranceId: string },
		preflight?: () => Promise<{
			requestId: string;
			text: string;
			viewing?: RunViewing;
			imagesOnly: true;
		}>,
		stillCurrent?: () => boolean,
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
	screen?: {
		id: string;
		reserve: () => ((turn: VoiceTurn) => void) | undefined;
	},
	draft?: VoiceDraft,
	sending?: (id: string, pending: boolean) => void,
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
	const stillCurrent = () =>
		current() && idle() && !machine.get().session?.pending;
	try {
		const text = value.text;
		if (
			!text?.trim() ||
			value.sessionId !== session.id ||
			value.generation !== session.generation
		)
			throw new Error("voice_input_not_ready");
		const onReceipt = screen?.reserve();
		sending?.(id, true);
		const shown = draft?.viewing();
		const commit = async (ids?: string[]) => {
			const viewing = await shown;
			// A new segment, edit or stopped microphone may have superseded this draft.
			if (!stillCurrent()) return;
			if (draft?.sendImages && !ids?.length)
				throw new Error("artifact_capture_unavailable");
			const receipt = await client.voiceCommit(
				id,
				value.revision,
				viewing,
				timing,
				screen?.id,
				onReceipt ? true : undefined,
				ids,
			);
			// Returning a run link consumes the reserved images. Check its ownership
			// here, even if a newer recording is already in progress in this session.
			if (!current()) return;
			if (!sameVoiceInput(receipt, value) || receipt.revision < value.revision)
				throw new Error("voice_input_not_ready");
			if (!receipt.runId)
				throw new Error(receipt.error ?? "voice_input_not_ready");
			return receipt;
		};
		const accepted = await (draft?.sendImages
			? draft.sendImages(
					commit,
					undefined,
					{ utteranceId: id },
					async () => ({
						requestId: id,
						text,
						viewing: await shown,
						imagesOnly: true as const,
					}),
					stillCurrent,
				)
			: commit());
		if (!accepted) {
			// Losing the reserved picture must not let the next render send
			// this same recognition without it, or with a different tab.
			if (draft?.sendImages && stillCurrent())
				throw new Error("artifact_capture_unavailable");
			inputs.committing.delete(id);
			return;
		}
		if (!current()) return;
		const latest = cache.setQueryData<VoiceTurn>(
			[queryRoots.voiceDialogue, client.identity, id],
			(old: VoiceTurn | undefined) =>
				old && old.revision > accepted.revision ? old : accepted,
		);
		if (latest && latest.runId === accepted.runId) onReceipt?.(latest);
		invalidateDialogueViews(cache, client.identity, "main");
	} catch (e) {
		// A segment that arrived meanwhile continues this input; it is sent with that one.
		if (!stillCurrent()) return;
		suspendInput();
		setError({ cause: e, turn: value });
	} finally {
		if (current()) sending?.(id, false);
	}
}
