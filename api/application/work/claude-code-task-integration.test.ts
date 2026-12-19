import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../infrastructure/sqlite";
import {
	createCapabilities,
	migrations as capabilityMigrations,
} from "../../domains/capabilities";
import {
	createQueue,
	migrations as queueMigrations,
} from "../../domains/queue";
import type { DecisionInference } from "../../domains/inference";
import {
	createClaudeCode,
	migrations,
	type Runner,
} from "../../domains/claude-code";
import type { Observation, Start } from "../../domains/claude-code/contracts";
import type { ExecutionReference } from "../../domains/tool-runtime";

import { bundleHostOf } from "../toolchain/toolchain-adapters";
import { createAdapterRegistry } from "../../domains/tool-runtime";
import { createClaudeCodeTaskAdapter } from "./claude-code-task-adapter";

async function fixture(
	imageProof?: boolean,
	startup: Array<"timeout" | "wait"> = [],
) {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-claude-task-"));
	const store = openStore(join(dir, "db"), [
		...capabilityMigrations,
		...queueMigrations,
		...migrations,
	]);
	let service: ReturnType<typeof createClaudeCode>;
	const adapter = createClaudeCodeTaskAdapter(() => service);
	const imageAdapter = createClaudeCodeTaskAdapter(() => service, "image");
	const capabilities = createCapabilities(store, new Set(["claude-code"]), {
		bundleHost: () =>
			bundleHostOf(createAdapterRegistry([adapter, imageAdapter])),
	});
	await capabilities.seed();
	const queue = createQueue(store, { pollMs: 5 });
	let observed: Observation | null = null;
	let stoppable = false;
	let replies = 0;
	let starts = 0;
	let held = "";
	const questionId = crypto.randomUUID();
	const image = {
		path: join(dir, "selected.png"),
		format: "png" as const,
		digest: "a".repeat(64),
	};
	const reference: ExecutionReference = {
		ref: "eumenes://scratch/selected",
		owner: "scratch",
		id: "selected",
		revision: "version",
		digest: "reference",
		label: "selected.png",
		kind: "resource",
		preview: "selected.png",
	};
	const started: Start[] = [];
	const notices: string[] = [];
	const attempts: number[] = [];
	const runner: Runner = {
		ready: () => true,
		async start(spec) {
			const { id, deadline } = spec;
			started.push(spec);
			starts++;
			if (imageProof !== undefined) {
				observed = {
					executionId: id,
					seq: 1,
					state: "finished",
					managedExecutionStopped: true,
					summary: "紫の三角形が見えました。",
					structuredEvidence: imageProof
						? [
								{
									ref: `${id}:1`,
									kind: "read",
									executionId: id,
									targetRevision: image.digest,
									text: "selected image opened",
									passed: true,
								},
							]
						: [],
				};
				return observed;
			}
			observed = {
				executionId: id,
				seq: 1,
				state: "waiting",
				managedExecutionStopped: false,
				question: {
					id: questionId,
					prompt: "Which expected value?",
					expiresAt: deadline,
					inputSchema: { type: "string" },
				},
			};
			return observed;
		},
		async inspect() {
			return observed;
		},
		async reply(_id, _operationId, question, answer) {
			expect(question).toBe(questionId);
			expect(answer).toBe("Use the current value.");
			replies++;
			observed = {
				...observed!,
				seq: 2,
				state: "running",
				question: undefined,
			};
			return observed;
		},
		async stop() {
			if (!stoppable) return observed;
			return {
				...observed!,
				seq: 3,
				state: "stopped",
				managedExecutionStopped: true,
			};
		},
	};
	const inference = {
		captureUserControlInTransaction: ((_, input) => {
			expect(input.subject).toMatch(/^claude-code:[\da-f-]+-0-\d+$/);
			expect(input.deadline).toBeGreaterThan(Date.now());
			expect(input.deadline).toBeLessThanOrEqual(Date.now() + 120_000);
			attempts.push(input.attemptMs!);
			return "request";
		}) satisfies NonNullable<
			DecisionInference["captureUserControlInTransaction"]
		>,
		executeControl: (async (_, _messages, _signal, contract) => {
			expect(contract?.outputSchema).toMatchObject({
				type: "object",
				required: ["decision"],
				additionalProperties: false,
			});
			const scripted = startup[attempts.length - 1];
			if (scripted === "timeout") throw new Error("local_timeout");
			return {
				requestId: "request",
				attemptId: "attempt",
				value: JSON.stringify({
					decision: {
						action: scripted === "wait" ? "wait" : "invoke",
						summary: "作業判断",
						memo: "",
						...(scripted === "wait"
							? {}
							: { instruction: "Use the requested value." }),
					},
				}),
			};
		}) satisfies NonNullable<DecisionInference["executeControl"]>,
		acceptInTransaction: () => true,
	} satisfies DecisionInference;
	service = createClaudeCode({ store, queue, capabilities, inference, runner });
	service.configure({
		imageInTransaction: (_db, conversationId, ref) =>
			conversationId === "conversation" && ref.id === reference.id
				? image
				: undefined,
		validSourceInTransaction: () => true,
		validReferenceInTransaction: () => true,
		controlSourceInTransaction: (_db, _conversation, messageId) => ({
			messageId,
			request: "Use the current value.",
			digest: "verified",
		}),
		deliverInTransaction: (_db, view) => {
			notices.push(view.status);
			return true;
		},
		revokeInTransaction() {},
		workspace: {
			hold(_db, workId) {
				held ||= workId;
				return held === workId;
			},
			release(_db, workId, confirmed) {
				if (held === workId && confirmed) held = "";
			},
		},
	});
	queue.start();
	const start = (references: ExecutionReference[]) =>
		store.write((db) =>
			(imageProof === undefined
				? adapter
				: imageAdapter
			).task!.startInTransaction(db, {
				source: {
					runId: "run",
					messageId: "message",
					conversationId: "conversation",
					request: "Work",
					digest: "digest",
				},
				request: "Work",
				references,
				toolchainRevisionId:
					imageProof === undefined
						? "toolchain:claude-code.request@7"
						: "toolchain:claude-code.image-read@1",
				bindingRevisionId:
					imageProof === undefined
						? "binding:claude-code.managed@1"
						: "binding:claude-code.image-read@1",
			}),
		);
	if (imageProof !== undefined) {
		const check = imageAdapter.task!.referenceRequirement!;
		expect(adapter.task!.referenceRequirement).toBeUndefined();
		store.readSnapshot((db) => {
			expect(check.validInTransaction(db, "conversation", [])).toBe(false);
			expect(
				check.validInTransaction(db, "conversation", [reference, reference]),
			).toBe(false);
			expect(check.validInTransaction(db, "other", [reference])).toBe(false);
			expect(
				check.validInTransaction(db, "conversation", [
					{ ...reference, id: "other" },
				]),
			).toBe(false);
			expect(check.validInTransaction(db, "conversation", [reference])).toBe(
				true,
			);
		});
		await expect(start([])).rejects.toThrow("claude_image_reference_invalid");
		await expect(
			start([reference, { ...reference, id: "other" }]),
		).rejects.toThrow("claude_image_reference_invalid");
	}
	const work = await start(imageProof === undefined ? [] : [reference]);
	const view = () =>
		store.readSnapshot((db) => service.task.viewInTransaction(db, work.id)!);
	const waitFor = async (matches: () => boolean) => {
		for (let spins = 0; spins < 100; spins++) {
			await service.recover();
			if (matches()) return;
			await Bun.sleep(5);
		}
		throw new Error(
			`Unexpected task state: ${view().status}, starts=${starts}`,
		);
	};
	return {
		view,
		waitFor,
		notices,
		started,
		attempts,
		stats: () => ({ starts, replies, held }),
		confirmStop: () => {
			stoppable = true;
		},
		control: (action: string, extra = {}) =>
			store.write((db) =>
				service.task.controlInTransaction(
					db,
					"conversation",
					{
						workRef: work.id,
						expectedRevision: service.task.viewInTransaction(db, work.id)!
							.revision,
						action,
						...extra,
					},
					"response",
				),
			),
		async close() {
			await service.close();
			await queue.close(200);
			await store.close();
			rmSync(dir, { recursive: true, force: true });
		},
	};
}

test("a registered Claude task asks, resumes the same execution, and waits for confirmed stop", async () => {
	const f = await fixture();
	try {
		await f.waitFor(() => f.notices.includes("waiting_user"));
		const waiting = f.view();
		expect(waiting.conversationSummary).toBe("next_turn");
		expect(waiting.question?.prompt).toBe("Which expected value?");
		await expect(
			f.control("answer", {
				questionRef: crypto.randomUUID(),
				input: "Use the current value.",
			}),
		).rejects.toThrow("invalid_answer");
		await f.control("answer", {
			questionRef: waiting.question!.id,
			input: "Use the current value.",
		});
		await f.waitFor(() => f.stats().replies === 1);
		expect(f.stats().starts).toBe(1);
		expect((await f.control("cancel")).status).toBe("stopping");
		await f.waitFor(() => f.view().status === "stopping");
		expect(f.stats().held).toBeTruthy();
		f.confirmStop();
		await f.waitFor(() => f.notices.includes("cancelled"));
		expect(f.view().stop).toBe("confirmed");
		expect(f.stats()).toEqual({ starts: 1, replies: 1, held: "" });
	} finally {
		await f.close();
	}
});

test("an ordinary Claude task retries a timed out startup judgment and starts one runner", async () => {
	const f = await fixture(undefined, ["timeout"]);
	try {
		await f.waitFor(() => f.notices.includes("waiting_user"));
		expect(f.attempts).toEqual([60_000, 60_000]);
		expect(f.started).toHaveLength(1);
	} finally {
		await f.close();
	}
});

test("a wait without a runner consumes the same startup retry budget as a timeout", async () => {
	const f = await fixture(undefined, ["timeout", "wait", "wait"]);
	try {
		await f.waitFor(() => f.notices.includes("partial"));
		expect(f.attempts).toEqual([60_000, 60_000, 60_000]);
		expect(f.started).toHaveLength(0);
	} finally {
		await f.close();
	}
});

test.each([true, false])(
	"managed image read sends one read-only file and requires proof of opening it (%s)",
	async (proof) => {
		const f = await fixture(proof);
		try {
			await f.waitFor(() => f.notices.includes(proof ? "completed" : "failed"));
			expect(f.started).toHaveLength(1);
			expect(f.started[0]).toMatchObject({
				readOnly: true,
				image: { format: "png", digest: "a".repeat(64) },
			});
			expect(f.view().result?.summary).toContain(
				proof ? "紫の三角形" : "読み取れません",
			);
		} finally {
			await f.close();
		}
	},
);
