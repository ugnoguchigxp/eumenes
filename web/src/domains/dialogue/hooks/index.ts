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
function receiptId(key: string, id?: string) {
	try {
		if (id === undefined) return window.sessionStorage.getItem(key);
		if (id) window.sessionStorage.setItem(key, id);
		else window.sessionStorage.removeItem(key);
	} catch {
		/* The current tab can still recover from memory. */
	}
	return null;
}
type Receipt = Awaited<ReturnType<DialogueClient["projectIntake"]>>;
const active = (s: Receipt) => s.status === "queued" || s.status === "running";
const canRestage = (s: Receipt) =>
	s.status === "failed" &&
	!s.runId &&
	s.projectEffect === "none" &&
	s.projectFailure !== "view_changed" &&
	s.projectFailure !== "target_required";
type Pending = { client: DialogueClient; input: Submit };
const projectsView = (viewing?: RunViewing) =>
	!!viewing?.screen?.artifactRevisionId.startsWith("artifact:projects.");

export function useSubmit(client: DialogueClient, id: string) {
	const cache = useQueryClient();
	const key = JSON.stringify(["projects.unacknowledged", client.identity, id]);
	const [receipt, track] = useState(() => receiptId(key));
	const [waiting, setWaiting] = useState<string | null>(null);
	const [unknown, setUnknown] = useState<string | null>(null);
	const [epoch, bump] = useState(0);
	const generation = useRef(0);
	const pending = useRef<Pending | null>(null);
	const inProgress = useRef(false);
	const clear = (saved: string) => {
		if (receiptId(key) === saved) receiptId(key, "");
		if (pending.current?.input.requestId === saved) pending.current = null;
		track((v) => (v === saved ? null : v));
		setUnknown((v) => (v === saved ? null : v));
		setWaiting((v) => (v === saved ? null : v));
	};
	const [loadedKey, setLoadedKey] = useState(key);
	if (loadedKey !== key) {
		setLoadedKey(key);
		track(receiptId(key));
		setWaiting(null);
		setUnknown(null);
	}
	useEffect(() => {
		generation.current++;
		pending.current = null;
	}, [key]);

	useEffect(() => {
		const saved = receipt;
		if (!saved || !client.projectIntake) return;
		const controller = new AbortController();
		const sequence = generation.current;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let misses = 0;
		let knownRun: string | null = null;
		const refresh = async () => {
			const state = await client
				.projectIntake(saved, controller.signal)
				.catch(() => null);
			if (controller.signal.aborted || sequence !== generation.current) return;
			if (!state || state.conversationId !== id) {
				if (++misses < 4) timer = setTimeout(refresh, 500 * 2 ** misses);
				else if (
					receiptId(key) === saved ||
					(pending.current?.input.requestId === saved &&
						projectsView(pending.current.input.viewing))
				)
					setUnknown(saved);
				return;
			}
			if (active(state)) {
				misses = 0;
				setUnknown(null);
				if (state.runId && knownRun !== state.runId) {
					knownRun = state.runId;
					invalidateDialogueViews(cache, client.identity, id);
				}
				setWaiting(state.runId ? null : saved);
				timer = setTimeout(refresh, 1000);
				return;
			}
			invalidateDialogueViews(cache, client.identity, id);
			setWaiting(null);
			if (state.projectEffect === "unknown") {
				setUnknown(saved);
				return;
			}
			setUnknown(null);
			// A lost response is resolved by the explicit retry. Do not silently forget
			// a committed action while the user's draft is still in the composer.
			if (
				!pending.current &&
				state.status === "completed" &&
				state.projectEffect === "none"
			) {
				if (receiptId(key) === saved) receiptId(key, "");
				track((v) => (v === saved ? null : v));
			}
		};
		timer = setTimeout(refresh, 500);
		return () => {
			controller.abort();
			clearTimeout(timer);
		};
	}, [cache, client, id, key, receipt, epoch]);
	const stopIntake = useMutation({
		mutationFn: async (saved: string) =>
			client.cancelProjectIntake(saved, unknown === saved ? id : undefined),
		onSuccess: (run, saved) => {
			if (saved !== receipt && saved !== pending.current?.input.requestId)
				return;
			if (
				run.status === "cancelled" &&
				run.projectEffect !== "committed" &&
				run.projectEffect !== "unknown"
			) {
				generation.current++;
				clear(saved);
			} else if (run.projectEffect === "committed") setUnknown(null);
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
			if (inProgress.current) throw Error("request_conflict");
			inProgress.current = true;
			try {
				const previous = pending.current;
				const unresolved =
					receiptId(key) ??
					(previous?.client === client && previous.input.conversationId === id
						? previous.input.requestId
						: null);
				const samePayload =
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
						JSON.stringify(addressee ?? null);
				let reuse = true;
				if (unresolved && client.projectIntake) {
					const mine = ++generation.current;
					const state = await client
						.projectIntake(unresolved)
						.catch(() => null);
					if (mine !== generation.current) throw Error("request_conflict");
					const project =
						projectsView(previous?.input.viewing) || !!receiptId(key);
					if (state && state.conversationId === id) {
						if (active(state)) {
							bump((v) => v + 1);
							throw Error("request_conflict");
						}
						if (state.projectEffect === "unknown") {
							setUnknown(unresolved);
							throw Error("project_outcome_unknown");
						}
						reuse = canRestage(state);
						if (!reuse) {
							clear(unresolved);
							invalidateDialogueViews(cache, client.identity, id);
							if (
								state.projectEffect === "committed" ||
								state.status === "completed" ||
								(!state.projectEffect && !!state.runId)
							) {
								if (samePayload && state.runId) return client.run(state.runId);
								throw Error("project_already_applied");
							}
						}
					} else if (project) {
						const accepted = await client
							.runs(id)
							.then((runs) => runs.find((r) => r.requestId === unresolved))
							.catch(() => undefined);
						if (mine !== generation.current) throw Error("request_conflict");
						if (!accepted || accepted.projectIntake) {
							setUnknown(unresolved);
							throw Error("project_outcome_unknown");
						}
						// Ordinary dispatch is idempotent for the same payload.
					}
				}
				const request =
					reuse && samePayload
						? previous
						: {
								client,
								input: {
									requestId:
										(typeof value !== "string"
											? value.preflightId
											: undefined) ?? crypto.randomUUID(),
									conversationId: id,
									text,
									...(guidanceLanguage ? { guidanceLanguage } : {}),
									...(attachmentIds.length ? { attachmentIds } : {}),
									...(fileIds.length ? { fileIds } : {}),
									...(viewing ? { viewing } : {}),
									...(addressee ? { addressee } : {}),
								},
							};
				pending.current = request;
				const requestId = request.input.requestId;
				const isProject = projectsView(request.input.viewing);
				if (isProject) receiptId(key, requestId);
				track(requestId);
				setUnknown(null);
				bump((v) => v + 1);
				try {
					const run = await client.submit(request.input);
					if (pending.current === request) clear(requestId);
					return run;
				} catch (error) {
					if (isProject && pending.current === request) {
						const state = await client
							.projectIntake(requestId)
							.catch(() => null);
						if (
							pending.current === request &&
							state?.conversationId === id &&
							state.projectFailure
						)
							throw Error("project_" + state.projectFailure);
					}
					throw error;
				}
			} finally {
				inProgress.current = false;
			}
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
		unknown: unknown === receipt ? unknown : null,
		recheck: () => {
			setUnknown(null);
			bump((v) => v + 1);
		},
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
