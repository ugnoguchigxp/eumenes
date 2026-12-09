import { afterEach, expect } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import type { InferencePort } from "../../inference";
import { createQueue, migrations as queueMigrations } from "../../queue";
import type {
	SessionReplyProposal,
	SessionTurnAddress,
} from "../../tool-runtime";
import {
	createPersonModels,
	createPersonReplays,
	createPersonModelSession,
	createPersonEvaluations,
	enqueueCapture,
	migrations,
	registerCaptureJobs,
	registerReplayJobs,
} from "..";
import type {
	DecisionTree,
	InterviewUpdate,
	SourceMessage,
} from "../contracts";

const owner = { scope: "a-scope", principal: "a-person" };
export const noUpdate: InterviewUpdate = {
	evidence: [],
	trees: [],
	questions: [],
	resolved: [],
	deferred: [],
	deferredTopics: [],
};
export const condition = "すでに向かっている人はいますか？";
export const subject = "予定変更の連絡";
export const first = "向かっている人に、次の場所が決まる前に一報しました。";
export const question =
	"誰も出発していなかったら、変更先を決める前に伝えますか？";
export const third = "それなら変更先を決めてからまとめて伝えます。";
export const tree: DecisionTree = {
	id: "notice",
	topic: subject,
	scene: "複数人の予定が変わる",
	root: "travel",
	nodes: [
		{
			id: "travel",
			kind: "condition",
			focus: "すでに出発した人",
			condition: "旧集合場所へ向かっている人がいる",
			ask: condition,
			yes: "now",
			no: "later",
			unknown: null,
			evidenceIds: ["e1", "e2"],
		},
		{
			id: "now",
			kind: "answer",
			focus: "先に知らせる相手",
			response: "まず向かっている人に一報します。",
			reason: null,
			evidenceIds: ["e1"],
		},
		{
			id: "later",
			kind: "answer",
			focus: "変更先の確定",
			response: "変更先を決めてからまとめて知らせます。",
			reason: null,
			evidenceIds: ["e2"],
		},
	],
};

export function personModelHarness() {
	const resources: Array<() => Promise<void>> = [];
	afterEach(async () => {
		for (const close of resources.splice(0)) await close();
	});

	return async function harness(now = Date.now) {
		const path = mkdtempSync(join(tmpdir(), "eumenes-person-model-"));
		const store = openStore(join(path, "db.sqlite"), [
			...queueMigrations,
			...migrations,
		]);
		const queue = createQueue(store, {
			now,
			resources: { "inference.llm": 1, "inference.aux": 1 },
		});
		resources.push(async () => {
			await queue.close();
			await store.close();
			rmSync(path, { recursive: true, force: true });
		});
		const sources = new Map<string, SourceMessage>();
		const inputs: unknown[] = [];
		const outputSchemas: unknown[] = [];
		const outputExamples: unknown[] = [];
		const answers: Array<unknown | ((data: unknown) => unknown)> = [];
		const inference = {
			captureUserControlInTransaction: () => crypto.randomUUID(),
			captureBackgroundControlInTransaction: () => crypto.randomUUID(),
			executeControl: async (requestId, messages, signal, control, session) => {
				const data = JSON.parse(messages.at(-1)!.content);
				inputs.push(data);
				outputSchemas.push(control?.outputSchema);
				const example = messages[0]?.content.split("\nOUTPUT_FORMAT=")[1];
				outputExamples.push(example ? JSON.parse(example) : undefined);
				const output = answers.shift();
				if (!output) throw new Error("fixture_output_missing");
				return {
					requestId,
					attemptId: crypto.randomUUID(),
					value: JSON.stringify(
						typeof output === "function"
							? await output(data, session, signal)
							: output,
					),
				};
			},
			acceptInTransaction: () => true,
		} satisfies Pick<
			InferencePort,
			| "captureUserControlInTransaction"
			| "captureBackgroundControlInTransaction"
			| "executeControl"
			| "acceptInTransaction"
		>;
		const deps = {
			owner,
			queue,
			inference,
			now: () => new Date(now()).toISOString(),
			source: (_db: unknown, id: string) => sources.get(id) ?? null,
			updatePublication() {},
		};
		const models = createPersonModels(deps);
		const replays = createPersonReplays(deps);
		const evaluations = createPersonEvaluations(deps);
		const session = createPersonModelSession({
			...deps,
			enqueueCapture: (db, row, rev) => enqueueCapture(queue, db, row, rev),
		});
		registerCaptureJobs(deps);
		registerReplayJobs(deps);
		const { modelId } = await store.write((db) =>
			models.createInTransaction(db, {
				name: "検証用の人物",
				topics: [subject],
			}),
		);
		const sessionId = crypto.randomUUID();
		const work = await store.write((db) =>
			session.openInTransaction(db, { sessionId, targetRef: modelId }),
		);
		const view = () => store.read((db) => models.getInTransaction(db, modelId));
		const edit = () => {
			const model = view();
			return {
				modelId,
				expectedRevision: model.revision,
				generation: model.generation,
			};
		};
		const capture = (state: "start" | "pause" | "withdraw") =>
			store.write((db) =>
				models.captureInTransaction(db, { ...edit(), state }),
			);
		function source(text: string, role: "user" | "assistant") {
			const message: SourceMessage = {
				...owner,
				id: crypto.randomUUID(),
				revision: crypto.randomUUID(),
				text,
				role,
				conversationId: "fixture",
				createdAt: deps.now(),
			};
			sources.set(message.id, message);
			return message;
		}
		async function address(text: string, previousReplyId?: string) {
			const input = source(text, "user");
			const turn: SessionTurnAddress = {
				...owner,
				scopeKey: owner.scope,
				sessionId,
				workRef: work.workRef,
				runId: crypto.randomUUID(),
				epoch: 1,
				acceptedAt: deps.now(),
				conversationId: input.conversationId,
				input: { id: input.id, revision: input.revision },
				previousReplyId,
			};
			await store.write((db) =>
				session.turnObserver.receivedInTransaction(db, turn),
			);
			return turn;
		}
		async function reply(
			turn: SessionTurnAddress,
			text: string,
			proposal?: SessionReplyProposal,
		) {
			const output = source(text, "assistant");
			await store.write((db) => {
				session.beginTurnInTransaction(db, turn.workRef, turn.runId);
				if (proposal) {
					const prompt = session.turnObserver.promptInTransaction(db, turn);
					expect(prompt).not.toBeNull();
					expect(
						session.turnObserver.canReplyInTransaction(
							db,
							turn,
							prompt!.stamp,
							proposal,
						),
					).toBe(true);
				}
				session.turnObserver.repliedInTransaction(db, turn, {
					...output,
					proposal,
				});
				session.turnObserver.endedInTransaction(db, turn.workRef, turn.runId);
				session.endTurnInTransaction(db, turn.workRef, turn.runId);
			});
			return output;
		}
		async function drain() {
			for (let attempt = 0; attempt < 100; attempt++) {
				await queue.tick();
				if (queue.stats().openJobs === 0) return;
				await new Promise((resolve) => setImmediate(resolve));
			}
			throw new Error("fixture_queue_not_settled");
		}
		return {
			store,
			queue,
			sources,
			inputs,
			outputSchemas,
			outputExamples,
			answers,
			models,
			replays,
			evaluations,
			session,
			view,
			edit,
			capture,
			address,
			reply,
			drain,
		};
	};
}
