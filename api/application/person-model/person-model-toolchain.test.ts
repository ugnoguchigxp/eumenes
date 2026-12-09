import { expect, test } from "bun:test";
import { artifactDefinitionV1 } from "../../domains/capabilities/contracts";
import type { ActionRequestView } from "../../domains/tool-runtime";
import { harness } from "../toolchain/toolchain.fixture";

const ARTIFACT = "artifact:person-model.workspace@1";
const SOURCE = "person-model-workspace";
const topic = "予定変更の連絡";
const example =
	"向かっている人がいれば先に一報し、いなければ変更先を決めてから伝えます。";

test("one registered workspace sends only its own adopted turns to the model and shares a revocable saved result", async () => {
	const h = await harness({
		specialist: () => ({
			action: "reply",
			text: "連絡の順番を変えているんですね。",
		}),
		personModel: () => ({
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
		}),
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
		const say = (text: string, target?: string, show = !!target) =>
			h.request("/api/runs", {
				requestId: crypto.randomUUID(),
				conversationId: "main",
				text,
				addressee: show
					? { screen: ARTIFACT }
					: { sessionId: null, epoch: null },
				viewing: show
					? {
							...(target
								? { artifactRevisionId: ARTIFACT, targetRef: target }
								: {}),
							screen: {
								artifactRevisionId: ARTIFACT,
								sessionId: crypto.randomUUID(),
								sequence: 1,
								observedAt: new Date().toISOString(),
								phase: "ready",
							},
						}
					: { screen: null },
			});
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
		expect((await say("対象がない発言", undefined, true)).status).toBe(409);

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
		for (
			let i = 0;
			i < 80 && !(await source(modelId)).data.model?.trees.length;
			i++
		) {
			await h.queue.tick();
			await Bun.sleep(5);
		}
		const capture = (await source(modelId)).data.model?.captures[0];
		const captureJob = h.queue.list({ kind: "person-model.capture" }).items[0];
		expect({
			capture,
			job: captureJob?.state,
			error: captureJob?.errorCode,
		}).toEqual({
			capture: { runId: run!.id, status: "applied" },
			job: "completed",
			error: null,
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
		await h.close();
	}
});
