import { expect, test } from "bun:test";
import { artifactDefinitionV1 } from "../../domains/capabilities/contracts";
import {
	createContinuityService,
	historyOnlyEvent,
	hypotheticalEvent,
} from "../../domains/continuity";
import type { LarmCallOptions } from "../../domains/larm";
import type { ActionRequestView } from "../../domains/tool-runtime";
import { harness } from "../toolchain/toolchain.fixture";

const ARTIFACT = "artifact:person-model.workspace@1";
const SOURCE = "person-model-workspace";
const topic = "予定変更の連絡";
const example =
	"向かっている人がいれば先に一報し、いなければ変更先を決めてから伝えます。";

function workspace(h: Awaited<ReturnType<typeof harness>>) {
	const source = async (target?: string) => {
		const response = await h.request(
			`/api/toolchain-artifacts/${encodeURIComponent(ARTIFACT)}/sources/${SOURCE}${target ? `?target=${target}` : ""}`,
		);
		expect(response.status).toBe(200);
		return (await response.json()) as {
			revision: number;
			data: {
				model: {
					generation: number;
					trees: unknown[];
					captures: Array<{ runId: string; status: string }>;
					evidence: Array<{ quote: string }>;
					questions: Array<{ id: string; status: string }>;
				} | null;
			};
		};
	};
	const action = async (
		actionId: string,
		fields: Record<string, string | boolean>,
		targetRef?: string,
	) => {
		const current = await source(targetRef);
		const body = {
			version: 1,
			eventId: crypto.randomUUID(),
			eventCreatedAt: new Date().toISOString(),
			eventExpiresAt: new Date(Date.now() + 60_000).toISOString(),
			artifactId: "person-model-test-tab",
			artifactRevisionId: ARTIFACT,
			source: SOURCE,
			sourceRevision: current.revision,
			actionId,
			scopeRef: h.toolchain.actionRequests.scopeRef,
			...(targetRef ? { targetRef } : {}),
			input: {
				...(targetRef
					? {
							expectedRevision: String(current.revision),
							generation: String(current.data.model!.generation),
						}
					: {}),
				...fields,
			},
		};
		const response = await h.request("/api/toolchain-actions", body);
		const submitted = (await response.json()) as ActionRequestView;
		expect(submitted.status ?? submitted).toBe("accepted");
		return {
			event: body,
			receipt: submitted.result?.receipt as {
				modelId: string;
				version?: number;
				publicationId?: string;
			},
		};
	};
	const say = (
		text: string,
		target?: string,
		options: {
			show?: boolean;
			tab?: string;
			sequence?: number;
			conversationId?: string;
		} = {},
	) => {
		const show = options.show ?? !!target;
		return h.request("/api/runs", {
			requestId: crypto.randomUUID(),
			conversationId: options.conversationId ?? "main",
			text,
			addressee: show ? { screen: ARTIFACT } : { sessionId: null, epoch: null },
			viewing: show
				? {
						...(target
							? { artifactRevisionId: ARTIFACT, targetRef: target }
							: {}),
						screen: {
							artifactRevisionId: ARTIFACT,
							sessionId: options.tab ?? crypto.randomUUID(),
							sequence: options.sequence ?? 1,
							observedAt: new Date().toISOString(),
							phase: "ready",
						},
					}
				: { screen: null },
		});
	};
	return { source, action, say };
}

test("one registered workspace sends only its own adopted turns to the model and shares a revocable saved result", async () => {
	const captureStarted = Promise.withResolvers<LarmCallOptions | undefined>();
	const preemptCapture = Promise.withResolvers<void>();
	let captureAttempts = 0;
	const h = await harness({
		specialist: () => ({
			action: "reply",
			text: "連絡の順番を変えているんですね。",
		}),
		personModel: async (_messages, _signal, options) => {
			if (++captureAttempts === 1) {
				captureStarted.resolve(options);
				await preemptCapture.promise;
				throw new Error("larm_preempted");
			}
			return {
				evidence: [
					{ id: "e1", kind: "attention", quote: example, contextIds: [] },
				],
				trees: [
					{
						id: "change",
						topic,
						scene: "集合場所が変わる",
						root: "left",
						nodes: [
							{
								kind: "condition",
								id: "left",
								focus: "移動中の人",
								condition: "出発した人がいる",
								ask: null,
								yes: "early",
								no: "later",
								unknown: null,
								evidenceIds: ["e1"],
							},
							{
								kind: "answer",
								id: "early",
								focus: "個別連絡",
								response: "先に一報します。",
								reason: null,
								evidenceIds: ["e1"],
							},
							{
								kind: "answer",
								id: "later",
								focus: "変更先",
								response: "決めてから伝えます。",
								reason: null,
								evidenceIds: ["e1"],
							},
						],
					},
				],
				questions: [],
				resolved: [],
				deferred: [],
				deferredTopics: [],
			};
		},
	});
	try {
		const catalogResponse = await h.request("/api/toolchain-artifacts");
		const catalog = (await catalogResponse.json()) as {
			artifacts: Array<{ artifactRevisionId: string }>;
		};
		expect(
			catalog.artifacts.filter(
				({ artifactRevisionId }) => artifactRevisionId === ARTIFACT,
			),
		).toHaveLength(1);
		const definitionResponse = await h.request(
			`/api/toolchain-artifacts/${encodeURIComponent(ARTIFACT)}`,
		);
		expect(definitionResponse.ok).toBe(true);
		const definition = (await definitionResponse.json()) as {
			artifact: unknown;
		};
		expect(artifactDefinitionV1.safeParse(definition.artifact).success).toBe(
			true,
		);
		const { source, action, say } = workspace(h);
		const plain = await say(example);
		expect(plain.status).toBe(202);
		await h.dialogue.waitForTerminal(
			((await plain.json()) as { id: string }).id,
			{ timeoutMs: 5000 },
		);
		expect(
			h.store.read((db) =>
				db.query("SELECT id FROM person_model_captures").all(),
			),
		).toHaveLength(0);
		expect(
			(await say("対象がない発言", undefined, { show: true })).status,
		).toBe(409);

		const displayName = "引継ぎ対象の検証名";
		const created = await action("create", {
			name: displayName,
			topics: topic,
		});
		const modelId = created.receipt.modelId;
		const ledger = h.store.read((db) =>
			db
				.query<{ canonical_input_json: string }, [string]>(
					"SELECT canonical_input_json FROM tool_action_requests WHERE event_id=?",
				)
				.get(created.event.eventId),
		);
		expect(ledger?.canonical_input_json).not.toContain(displayName);
		expect(ledger?.canonical_input_json).not.toContain(topic);
		await action("capture", { state: "start" }, modelId);
		const dedicated = await say(example, modelId);
		expect(dedicated.status).toBe(202);
		const run = await h.dialogue.waitForTerminal(
			((await dedicated.json()) as { id: string }).id,
			{ timeoutMs: 5000 },
		);
		expect(run?.status).toBe("completed");
		expect(run?.specialistSessionId).toBeTruthy();
		const initialCapture = await captureStarted.promise;
		expect(initialCapture).toMatchObject({
			sessionRole: "auxiliary",
			yields: true,
			jsonSchema: {
				properties: {
					evidence: {
						items: {
							properties: {
								kind: { enum: ["experience", "attention", "expression"] },
							},
						},
					},
					trees: {
						items: {
							properties: { topic: { enum: [topic] } },
							required: expect.arrayContaining([
								"id",
								"topic",
								"scene",
								"root",
								"nodes",
							]),
						},
					},
					questions: { items: { properties: { topic: { enum: [topic] } } } },
				},
			},
		});
		expect(initialCapture?.jsonSchema?.properties).not.toHaveProperty(
			"treePatches",
		);
		expect(
			h.queue.list({ kind: "person-model.capture" }).items[0],
		).toMatchObject({
			state: "running",
			lane: "background",
		});
		expect(h.queue.stats().resources["inference.aux"]?.inUse).toBe(1);
		const concurrent = await say("採録の処理中に普段の会話を続けます。");
		expect(concurrent.status).toBe(202);
		const ordinary = await h.dialogue.waitForTerminal(
			((await concurrent.json()) as { id: string }).id,
			{ timeoutMs: 3000 },
		);
		expect(ordinary?.status).toBe("completed");
		expect(ordinary?.specialistSessionId).toBeNull();
		expect((await source(modelId)).data.model?.captures).toEqual([
			{ runId: run!.id, status: "queued" },
		]);
		preemptCapture.resolve();
		for (
			let i = 0;
			i < 100 && !(await source(modelId)).data.model?.trees.length;
			i++
		) {
			await h.queue.tick();
			await Bun.sleep(25);
		}
		const capture = (await source(modelId)).data.model?.captures[0];
		const captureJob = h.queue.list({ kind: "person-model.capture" }).items[0];
		expect({
			capture,
			job: captureJob?.state,
			error: captureJob?.errorCode,
			attempt: captureJob?.attempt,
		}).toEqual({
			capture: { runId: run!.id, status: "applied" },
			job: "completed",
			error: null,
			attempt: 2,
		});
		const saved = await action(
			"save",
			{
				selection: JSON.stringify([
					{ treeId: "change", nodeIds: ["left", "early", "later"] },
				]),
			},
			modelId,
		);
		const version = String(saved.receipt.version);
		await action("permit", { version, allow: true }, modelId);
		await h.memory!.setEnabled(true);
		const published = await action("share", { version }, modelId);
		const publicationId = published.receipt.publicationId!;
		expect(
			h.store.read((db) =>
				h.personModel!.resource.getInTransaction(db, publicationId),
			),
		).toMatchObject({ targetRef: modelId });
		expect(h.memory!.list().map(({ text }) => text)).toContain(
			"人物モデルの確認版を保存した。",
		);
		await h.memory!.setEnabled(false);
		await action("unshare", {}, modelId);
		await h.memory!.setEnabled(true);
		expect(
			h.store.read((db) =>
				h.personModel!.resource.getInTransaction(db, publicationId),
			),
		).toBeNull();
		expect(h.memory!.list().map(({ text }) => text)).not.toContain(
			"人物モデルの確認版を保存した。",
		);
		const away = await say("普段の会話に戻ります。");
		expect(away.status).toBe(202);
		const regular = await h.dialogue.waitForTerminal(
			((await away.json()) as { id: string }).id,
			{ timeoutMs: 5000 },
		);
		expect(regular?.specialistSessionId).toBeNull();
	} finally {
		preemptCapture.resolve();
		await h.close();
	}
}, 10_000);

test("model targets stay isolated and a question survives the specialist session expiring", async () => {
	const firstA = "向かっている人には、変更先が決まる前に電話します。";
	const firstB = "窓口が閉まる時刻を先に確認します。";
	const outside = "この発言は普段の担当に渡してください。";
	const backToA = "連絡の順番の話を続けましょう。";
	const question = "誰も出発していなければ、いつ連絡しますか？";
	const shortAnswer = "それなら変更先が決まってからです。";
	const questionId = "when_no_one_left";
	const started = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	const h = await harness({
		specialist: (messages) => {
			const latest = messages.at(-1)?.content;
			if (latest === outside) return { action: "pass" };
			if (
				latest === backToA &&
				messages.some(
					({ content }) =>
						content.startsWith("WORK_DATA=") && content.includes(questionId),
				)
			)
				return {
					action: "reply",
					proposal: { id: questionId, excerpt: question, hypothetical: true },
				};
			return { action: "reply", text: "何を先に見るか分かりました。" };
		},
		personModel: async (messages) => {
			const data = JSON.parse(messages.at(-1)!.content);
			const { id, text } = data.input;
			if (text === firstA) {
				started.resolve();
				await release.promise;
			}
			const evidenceId = id.slice(0, 8);
			if (text === shortAnswer) {
				expect(data.currentQuestion).toBe(questionId);
				expect(data.premises).toContainEqual(
					expect.objectContaining({ role: "assistant", text: question }),
				);
			}
			return {
				evidence:
					text === backToA
						? []
						: [
								{
									id: evidenceId,
									kind: text === shortAnswer ? "conditional" : "attention",
									passageId: "p1",
									contextIds: [],
								},
							],
				trees: [],
				questions:
					text === firstA
						? [
								{
									id: questionId,
									topic,
									condition: "誰も出発していないとき",
									difference: "連絡する時点",
									opportunity: "連絡の順番の話を続けるとき",
									question,
									evidenceIds: [evidenceId],
								},
							]
						: [],
				resolved:
					text === shortAnswer
						? [{ id: questionId, evidenceIds: [evidenceId] }]
						: [],
				deferred: [],
				deferredTopics: [],
			};
		},
	});
	try {
		const { action, say, source } = workspace(h);
		const send = async (request: Promise<Response>) => {
			const response = await request;
			expect(response.status).toBe(202);
			const run = await h.dialogue.waitForTerminal(
				((await response.json()) as { id: string }).id,
				{ timeoutMs: 3000 },
			);
			expect(run?.status).toBe("completed");
			return run!;
		};
		const readCapture = async (modelId: string, runId: string) => {
			for (let attempt = 0; attempt < 75; attempt++) {
				const model = (await source(modelId)).data.model!;
				const capture = model.captures.find(({ runId: id }) => id === runId);
				if (capture && capture.status !== "queued") {
					expect(capture.status).toBe("applied");
					return model;
				}
				await h.queue.tick();
				await Bun.sleep(20);
			}
			throw new Error("person_model_capture_not_settled");
		};
		const create = async (name: string, topics: string) => {
			const {
				receipt: { modelId },
			} = await action("create", { name, topics });
			await action("capture", { state: "start" }, modelId);
			return modelId;
		};
		const a = await create("連絡の技能", topic);
		const b = await create("窓口の技能", "窓口への連絡");
		const tabA = crypto.randomUUID();
		const tabB = crypto.randomUUID();
		const runA = await send(say(firstA, a, { tab: tabA, sequence: 1 }));
		await started.promise;
		const forwarded = await send(say(outside, a, { tab: tabA, sequence: 2 }));
		expect(forwarded.specialistSessionId).toBeNull();
		const runB = await send(say(firstB, b, { tab: tabB, sequence: 1 }));
		expect(runA.specialistSessionId).toBeTruthy();
		expect(runB.specialistSessionId).toBeTruthy();
		expect(runB.specialistSessionId).not.toBe(runA.specialistSessionId);
		const modelB = await readCapture(b, runB.id);
		expect(modelB.captures).toEqual([{ runId: runB.id, status: "applied" }]);
		expect(modelB.evidence.map(({ quote }) => quote)).toEqual([firstB]);
		expect(modelB.questions).toHaveLength(0);
		expect((await source(a)).data.model?.captures).toEqual([
			{ runId: runA.id, status: "queued" },
		]);
		release.resolve();
		const modelA = await readCapture(a, runA.id);
		expect(modelA.evidence.map(({ quote }) => quote)).toEqual([firstA]);
		expect(modelA.questions).toMatchObject([
			{ id: questionId, status: "ready" },
		]);
		const resumed = await send(
			say(backToA, a, {
				tab: tabA,
				sequence: 3,
				conversationId: "resumed-interview",
			}),
		);
		expect(resumed.specialistSessionId).toBeTruthy();
		expect(resumed.specialistSessionId).not.toBe(runA.specialistSessionId);
		expect(h.dialogue.answerText(resumed.id)).toBe(question);
		expect((await readCapture(a, resumed.id)).questions).toMatchObject([
			{ id: questionId, status: "waiting" },
		]);
		await h.store.write((db) =>
			h.dialogue.sweepSpecialistSessionsInTransaction(
				db,
				new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
			),
		);
		expect(h.dialogue.specialistSession("resumed-interview")).toBeNull();
		const answered = await send(
			say(shortAnswer, a, {
				tab: tabA,
				sequence: 4,
				conversationId: "resumed-interview",
			}),
		);
		expect(answered.specialistSessionId).toBeTruthy();
		expect(answered.specialistSessionId).not.toBe(resumed.specialistSessionId);
		const complete = await readCapture(a, answered.id);
		expect(complete.evidence.map(({ quote }) => quote)).toEqual([
			firstA,
			shortAnswer,
		]);
		expect(complete.questions).toMatchObject([
			{ id: questionId, status: "resolved" },
		]);
		const events = createContinuityService().events;
		expect(
			h.store.read((db) =>
				events
					.ofMessageInTransaction(db, answered.inputMessageId)
					.some(
						(event) =>
							hypotheticalEvent(event, "answer") && historyOnlyEvent(event),
					),
			),
		).toBe(true);
		expect(
			(await source(b)).data.model?.evidence.map(({ quote }) => quote),
		).toEqual([firstB]);
	} finally {
		release.resolve();
		await h.close();
	}
}, 10_000);

test("an interview turn that fails gets the host's notice, which the interview never records as a reply", async () => {
	const h = await harness({
		// No text: rejected, and rejected again after the repair.
		specialist: () => ({ action: "reply" }),
		personModel: async () => {
			throw new Error("person_model_capture_unexpected");
		},
	});
	try {
		const { action, say } = workspace(h);
		const created = await action("create", { name: "検証名", topics: topic });
		const modelId = created.receipt.modelId;
		await action("capture", { state: "start" }, modelId);
		const said = await say(example, modelId);
		expect(said.status).toBe(202);
		const run = await h.dialogue.waitForTerminal(
			((await said.json()) as { id: string }).id,
			{ timeoutMs: 5000 },
		);
		expect(run).toMatchObject({
			status: "completed",
			error: "specialist_invalid_contract",
		});
		expect(h.dialogue.answerText(run!.id)).toBe(
			"うまく進められませんでした。作業は変えていません。もう一度言ってもらえますか。",
		);
		expect(
			h.store.read((db) =>
				db.query("SELECT id FROM person_model_captures").all(),
			),
		).toHaveLength(0);
		expect(h.queue.list({ kind: "person-model.capture" }).items).toHaveLength(
			0,
		);
	} finally {
		await h.close();
	}
});
