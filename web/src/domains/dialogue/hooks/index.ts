import {
	type QueryClient,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import type { DialogueClient } from "../../../../../client/dialogue";
import { useRef, useEffect, useState } from "react";
import type {
	Addressee,
	Submit,
	RunViewing,
} from "../../../../../api/domains/dialogue/contracts";
import { conversationKey } from "../../conversation";
import { invalidateSpecialistSession } from "./specialist";
import { queryRoots } from "../../../queryKeys";
const runsKey = (identity: string, id: string) =>
	[queryRoots.dialogue, identity, id, "runs"] as const;
export function invalidateDialogueViews(
	cache: QueryClient,
	identity: string,
	id: string,
) {
	void cache.invalidateQueries({ queryKey: conversationKey(identity, id) });
	void cache.invalidateQueries({ queryKey: runsKey(identity, id) });
	void cache.invalidateQueries({
		queryKey: [queryRoots.resources, identity, "conversation", id],
	});
}
export function useRuns(client: DialogueClient, id: string) {
	return useQuery({
		queryKey: runsKey(client.identity, id),
		queryFn: ({ signal }) => client.runs(id, signal),
		staleTime: 500,
		retry: 0,
	});
}
/** A heartbeat is transport metadata. Retry with the original wire payload for the same visible target. */
function viewingKey(viewing: RunViewing | undefined) {
	if (!viewing?.screen?.focus || viewing.screen.contentRevision === undefined)
		return JSON.stringify(viewing ?? null);
	const { sequence: _sequence, observedAt: _at, ...screen } = viewing.screen;
	return JSON.stringify({ ...viewing, screen });
}
function receiptId(id?: string) {
	try {
		const key = "projects.unacknowledged";
		if (id === undefined) return window.sessionStorage.getItem(key);
		if (id) window.sessionStorage.setItem(key, id);
		else window.sessionStorage.removeItem(key);
	} catch {
		/* Storage is optional. The open tab still owns the in-memory request. */
	}
	return null;
}
export function useSubmit(client: DialogueClient, id: string) {
	const cache = useQueryClient();
	const [receipt, track] = useState(() => receiptId());
	const [waiting, setWaiting] = useState<string | null>(null);
	useEffect(() => {
		const saved = receipt;
		if (!saved || !client.projectIntake) return;
		const controller = new AbortController();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const refresh = async () => {
			const state = await client.projectIntake!(saved, controller.signal).catch(
				() => null,
			);
			if (!state || controller.signal.aborted || state.conversationId !== id)
				return;
			if (!state.runId && ["queued", "running"].includes(state.status)) {
				setWaiting(saved);
				timer = setTimeout(refresh, 1000);
				return;
			}
			invalidateDialogueViews(cache, client.identity, id);
			setWaiting(null);
			if (receiptId() === saved) receiptId("");
		};
		timer = setTimeout(refresh, 500);
		return () => {
			controller.abort();
			clearTimeout(timer);
		};
	}, [cache, client, id, receipt]);
	const pending = useRef<{ client: DialogueClient; input: Submit } | null>(
		null,
	);
	const stopIntake = useMutation({
		mutationFn: async (receipt: string) => client.cancelProjectIntake(receipt),
		onSuccess: (run, requested) => {
			if (
				run.status === "cancelled" &&
				pending.current?.input.requestId === requested
			)
				pending.current = null;
			if (receiptId() === requested) receiptId("");
			track((value) => (value === requested ? null : value));
			invalidateDialogueViews(cache, client.identity, id);
		},
	});
	const mutation = useMutation({
		mutationFn: async (
			value:
				| string
				| {
						text: string;
						attachmentIds: string[];
						/** A retry of the same uploaded capture keeps its original observation and request ID. */
						withCapture?: boolean;
						preflightId?: string;
						/** The user's other files, already uploaded as shared files. */
						fileIds?: string[];
						viewing?: RunViewing;
						addressee?: Addressee;
				  },
		) => {
			const {
				text,
				attachmentIds,
				fileIds = [],
				viewing,
				addressee,
			} = typeof value === "string"
				? {
						text: value,
						attachmentIds: [],
						fileIds: [],
						viewing: undefined,
						addressee: undefined,
					}
				: value;
			const locale = document.documentElement.lang;
			const guidanceLanguage: "ja" | "en" | undefined =
				addressee &&
				("screen" in addressee || addressee.sessionId) &&
				(locale === "ja" || locale === "en")
					? locale
					: undefined;
			const previous = pending.current;
			const request =
				previous?.client === client &&
				previous.input.conversationId === id &&
				previous.input.text === text &&
				previous.input.guidanceLanguage === guidanceLanguage &&
				JSON.stringify(previous.input.attachmentIds ?? []) ===
					JSON.stringify(attachmentIds) &&
				JSON.stringify(previous.input.fileIds ?? []) ===
					JSON.stringify(fileIds) &&
				((typeof value !== "string" &&
					value.withCapture &&
					attachmentIds.length > 0) ||
					viewingKey(previous.input.viewing) === viewingKey(viewing)) &&
				JSON.stringify(previous.input.addressee ?? null) ===
					JSON.stringify(addressee ?? null)
					? previous
					: {
							client,
							input: {
								requestId:
									(typeof value !== "string" ? value.preflightId : undefined) ??
									crypto.randomUUID(),
								conversationId: id,
								text,
								...(guidanceLanguage ? { guidanceLanguage } : {}),
								...(attachmentIds.length ? { attachmentIds } : {}),
								...(fileIds.length ? { fileIds } : {}),
								...(viewing ? { viewing } : {}),
								...(addressee ? { addressee } : {}),
							},
						};
			// A failed acknowledgement does not prove that the server rejected the request.
			if (previous && request !== previous && client.projectIntake) {
				const saved = await client
					.projectIntake(previous.input.requestId)
					.catch(() => null);
				if (
					saved?.conversationId === id &&
					previous.input.text === text &&
					!saved.runId &&
					["queued", "running"].includes(saved.status)
				)
					throw new Error("request_conflict");
				if (saved?.conversationId === id && saved.runId) {
					pending.current = null;
					invalidateDialogueViews(cache, client.identity, id);
					if (previous.input.text === text) throw new Error("request_conflict");
				}
			}
			pending.current = request;
			receiptId(request.input.requestId);
			track(request.input.requestId);
			const run = await client.submit(request.input);
			if (receiptId() === request.input.requestId) receiptId("");
			track((value) => (value === request.input.requestId ? null : value));
			if (pending.current === request) pending.current = null;
			return run;
		},
		retry: false,
		onSuccess: () => {
			void cache.invalidateQueries({
				queryKey: conversationKey(client.identity, id),
			});
			void cache.invalidateQueries({ queryKey: runsKey(client.identity, id) });
		},
		// A refused send (the addressee changed) shows the current addressee again.
		onError: () => {
			void invalidateSpecialistSession(cache, client.identity, id);
		},
	});
	return {
		...mutation,
		waiting: waiting === receipt ? waiting : null,
		stopIntake,
	};
}
/** The latest utterance corrected and answered again; a retry of the same text keeps its requestId. */
export function useResubmit(client: DialogueClient, id: string) {
	const cache = useQueryClient();
	const pending = useRef<{
		messageId: string;
		text: string;
		requestId: string;
	} | null>(null);
	return useMutation({
		mutationFn: async (input: { messageId: string; text: string }) => {
			const previous = pending.current;
			const request =
				previous?.messageId === input.messageId && previous.text === input.text
					? previous
					: { ...input, requestId: crypto.randomUUID() };
			// A failed acknowledgement does not prove that the server refused the edit.
			pending.current = request;
			const run = await client.resubmit(id, request.messageId, {
				requestId: request.requestId,
				text: request.text,
			});
			if (pending.current === request) pending.current = null;
			return run;
		},
		retry: false,
		onSettled: () => {
			void cache.invalidateQueries({
				queryKey: conversationKey(client.identity, id),
			});
			void cache.invalidateQueries({ queryKey: runsKey(client.identity, id) });
		},
	});
}
export function useCancel(client: DialogueClient, id: string) {
	const cache = useQueryClient();
	return useMutation({
		mutationFn: (runId: string) => client.cancel(runId),
		retry: false,
		onSuccess: () => {
			void cache.invalidateQueries({ queryKey: runsKey(client.identity, id) });
		},
	});
}
