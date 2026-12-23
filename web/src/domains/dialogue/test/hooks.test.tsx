import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, test } from "bun:test";
import type {
	Run,
	Submit,
} from "../../../../../api/domains/dialogue/contracts";
import type { DialogueClient } from "../../../../../client/dialogue";
import { ApiConnectionError } from "../../../../../client/transport";
import { useResubmit, useSubmit } from "..";

const cleanup: Array<() => void> = [];
afterEach(() => {
	for (const close of cleanup.splice(0)) close();
});
function setup() {
	const accepted = new Map<string, Run>();
	const submitted: Submit[] = [];
	const resubmitted: string[] = [];
	let loseResponse = true;
	const api: DialogueClient = {
		cancelProjectIntake: async () => {
			throw Error("not_found");
		},
		projectIntake: async () => {
			throw Error("not_found");
		},
		preflightAttachment: async () => ({ allowed: true }),
		readInitiativeControl: async () => {
			throw Error("not_used");
		},
		setInitiativeControl: async () => {
			throw Error("not_used");
		},
		identity: "http://127.0.0.1:8787",
		debugDiagnostics: async () => ({ entries: [], omitted: 0 }),
		debugDiagnosticDetail: async () => {
			throw new Error("not_used");
		},
		runs: async () => [...accepted.values()],
		watchRun: async () => {},
		run: async (id) => accepted.get(id)!,
		runContext: async () => {
			throw new Error("not_used");
		},
		contextCapture: async () => {
			throw new Error("not_used");
		},
		cancel: async (id) => accepted.get(id)!,
		clearRecent: async () => ({ ok: true as const }),
		reportStatus: async () => null,
		ackReport: async () => null,
		reportScreen: async () => ({ accepted: true }),
		runErrorReport: async (id) => ({ runId: id, text: "" }),
		specialistSession: async () => ({ session: null }),
		specialistCommand: async () => {
			throw new Error("not_used");
		},
		specialistRetarget: async () => {
			throw new Error("not_used");
		},
		async resubmit(_conversationId, _messageId, input) {
			resubmitted.push(input.requestId);
			if (resubmitted.length === 1) throw new ApiConnectionError();
			return [...accepted.values()][0]!;
		},
		async submit(input: Submit) {
			submitted.push(structuredClone(input));
			let run = accepted.get(input.requestId);
			if (run && run.inputMessageId !== input.text)
				throw new Error("request_conflict");
			if (!run) {
				run = {
					id: input.requestId,
					requestId: input.requestId,
					conversationId: input.conversationId,
					utteranceId: null,
					status: "queued",
					revision: 0,
					inputMessageId: input.text,
					answerMessageId: null,
					error: null,
					jobId: null,
					deadlineAt: null,
					specialistSessionId: null,
					sourceKind: "manual",
					scheduleId: null,
					occurrenceId: null,
					createdAt: "2026-10-08T00:00:00Z",
					updatedAt: "2026-10-08T00:00:00Z",
				};
				accepted.set(input.requestId, run);
			}
			if (loseResponse) {
				loseResponse = false;
				throw new ApiConnectionError();
			}
			return run;
		},
	};
	const cache = new QueryClient();
	const wrapper = ({ children }: PropsWithChildren) => (
		<QueryClientProvider client={cache}>{children}</QueryClientProvider>
	);
	const hook = renderHook(() => useSubmit(api, "main"), { wrapper });
	const edit = renderHook(() => useResubmit(api, "main"), { wrapper });
	cleanup.push(() => {
		hook.unmount();
		edit.unmount();
		cache.clear();
	});
	return {
		api,
		hook,
		accepted,
		submitted,
		resubmitted,
		resubmit: async (text: string) => {
			await act(async () => {
				await edit.result.current.mutateAsync({ messageId: "m1", text });
			});
		},
		send: async (
			text: Parameters<typeof hook.result.current.mutateAsync>[0],
		) => {
			let run: Run | undefined;
			await act(async () => {
				run = await hook.result.current.mutateAsync(text);
			});
			return run!;
		},
	};
}
test("resending after a lost acknowledgement reuses the accepted run; a later send is new", async () => {
	const h = setup();
	await expect(h.send("こんにちは")).rejects.toThrow("api_connection_failed");
	expect(h.accepted.size).toBe(1);
	const originalId = [...h.accepted.keys()][0];
	const retried = await h.send("こんにちは");
	expect(retried.id).toBe<unknown>(originalId);
	expect(h.accepted.size).toBe(1);
	const next = await h.send("こんにちは");
	expect(next.id).not.toBe(originalId);
	expect(h.accepted.size).toBe(2);
});
test("a lost acknowledgement for the same host-issued focus keeps the initial request and screen across heartbeats", async () => {
	const h = setup();
	const sessionId = crypto.randomUUID();
	const send = (sequence: number) =>
		h.send({
			text: "この案を要望に入れて",
			attachmentIds: [],
			viewing: {
				screen: {
					sessionId,
					sequence,
					observedAt: new Date(sequence * 30_000).toISOString(),
					artifactRevisionId: "artifact:projects.workspace@2",
					phase: "ready",
					selection: "selected",
					focus: "original_ref",
					contentRevision: 7,
				},
			},
		});
	await expect(send(1)).rejects.toThrow("api_connection_failed");
	const retried = await send(2);
	expect(retried.id).toBe<unknown>([...h.accepted.keys()][0]);
	expect(h.accepted.size).toBe(1);
	expect(h.submitted).toHaveLength(2);
	expect(h.submitted[1]).toEqual(h.submitted[0]);
	expect(h.submitted[1]?.viewing?.screen?.sequence).toBe(1);
});

test("a lost receipt for the same automatically captured image keeps its request across observations", async () => {
	const h = setup();
	const sessionId = crypto.randomUUID();
	const send = (sequence: number) =>
		h.send({
			text: "今の画面は？",
			attachmentIds: ["shot"],
			withCapture: true,
			viewing: {
				screen: {
					sessionId,
					sequence,
					observedAt: new Date().toISOString(),
					artifactRevisionId: "artifact:fixture@1",
					phase: "ready",
				},
			},
		});
	await expect(send(1)).rejects.toThrow("api_connection_failed");
	const retried = await send(2);
	expect(retried.id).toBe<unknown>([...h.accepted.keys()][0]);
	expect(h.accepted.size).toBe(1);
});
test("editing a message after an uncertain send starts a different request", async () => {
	const h = setup();
	await expect(h.send("最初のメッセージ")).rejects.toThrow(
		"api_connection_failed",
	);
	const changed = await h.send("編集したメッセージ");
	expect(changed.inputMessageId).toBe("編集したメッセージ");
	expect(h.accepted.size).toBe(2);
});
test("an edit resent after a lost acknowledgement keeps its requestId; a changed text is a new request", async () => {
	const h = setup();
	// One accepted run for the edit to answer with.
	await h.send("こんにちは").catch(() => {});
	await expect(h.resubmit("直した")).rejects.toThrow("api_connection_failed");
	await h.resubmit("直した");
	expect(h.resubmitted[1]).toBe(h.resubmitted[0]);
	await h.resubmit("もう一度直した");
	expect(h.resubmitted[2]).not.toBe(h.resubmitted[0]);
});

test("a queued submission can be stopped before an answer run exists, and a new send gets a new id", async () => {
	const { api, hook, send } = setup();
	const gate = Promise.withResolvers<Run>();
	const entered = Promise.withResolvers<string>();
	api.submit = async (i) => {
		entered.resolve(i.requestId);
		return gate.promise;
	};
	api.projectIntake = async () => ({
		conversationId: "main",
		status: "queued",
		runId: null,
		planId: null,
	});
	api.cancelProjectIntake = async (id) => ({ id, status: "cancelled" }) as Run;
	let work!: Promise<Run>;
	act(() => {
		work = hook.result.current.mutateAsync("要望を保存");
	});
	const id = await entered.promise;
	await waitFor(() => expect(hook.result.current.waiting).toBe(id), {
		timeout: 2000,
	});
	await act(async () => {
		await hook.result.current.stopIntake.mutateAsync(id);
	});
	expect(hook.result.current.waiting).toBeNull();
	await act(async () => {
		gate.reject(new Error("cancelled"));
		await expect(work).rejects.toThrow("cancelled");
	});
	api.submit = async (i) => ({ id: i.requestId }) as Run;
	expect((await send("要望を保存")).id).not.toBe(id);
});

const projectDraft = (focus = "one") => ({
	text: "要望を保存",
	attachmentIds: [],
	viewing: {
		screen: {
			sessionId: "trial-window",
			sequence: 1,
			observedAt: new Date().toISOString(),
			artifactRevisionId: "artifact:projects.workspace@3",
			phase: "ready" as const,
			selection: "selected" as const,
			focus,
			contentRevision: 1,
		},
	},
});
test("a changed project selection cannot post again during a failed lookup, including after reload", async () => {
	sessionStorage.clear();
	const h = setup();
	h.api.runs = async () => [];
	await expect(h.send(projectDraft())).rejects.toThrow("api_connection_failed");
	await expect(h.send(projectDraft("new"))).rejects.toThrow(
		"project_outcome_unknown",
	);
	expect(h.submitted).toHaveLength(1);
	const other = setup();
	await expect(other.send(projectDraft("new"))).rejects.toThrow(
		"project_outcome_unknown",
	);
	expect(other.submitted).toHaveLength(0);
	expect(JSON.stringify(sessionStorage)).not.toContain("要望を保存");
	sessionStorage.clear();
});
test.each(["failed", "interrupted", "cancelled"])(
	"project retry after %s checks the receipt before choosing the ID",
	async (status) => {
		sessionStorage.clear();
		const h = setup();
		await expect(h.send(projectDraft())).rejects.toThrow(
			"api_connection_failed",
		);
		const first = h.submitted[0]!.requestId;
		let looked = false;
		h.api.projectIntake = async (id) => {
			expect(id).toBe(first);
			looked = true;
			return {
				status,
				conversationId: "main",
				runId: null,
				planId: null,
				projectEffect: "none",
				projectFailure: "not_applied",
			};
		};
		const again = await h.send(projectDraft());
		expect(looked).toBe(true);
		expect(again.requestId === first).toBe(status === "failed");
	},
);
test("a committed project change is displayed without posting again", async () => {
	sessionStorage.clear();
	const h = setup();
	await expect(h.send(projectDraft())).rejects.toThrow("api_connection_failed");
	h.api.projectIntake = async (id) => ({
		status: "failed",
		conversationId: "main",
		runId: id,
		planId: crypto.randomUUID(),
		projectEffect: "committed",
	});
	await h.send(projectDraft());
	expect(h.submitted).toHaveLength(1);
});

test("a changed target with identical text keeps its draft when the first save has already committed", async () => {
	sessionStorage.clear();
	const h = setup();
	await expect(h.send(projectDraft())).rejects.toThrow("api_connection_failed");
	h.api.projectIntake = async (id) => ({
		status: "completed",
		conversationId: "main",
		runId: id,
		planId: null,
		projectEffect: "committed",
	});
	await expect(h.send(projectDraft("different"))).rejects.toThrow(
		"project_already_applied",
	);
	expect(h.submitted).toHaveLength(1);
	expect(sessionStorage.length).toBe(0);
});
