import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	ArchiveFailure,
	type ArchivedDocument,
} from "../../domains/markdown/contracts";
import type { ArchivePort } from "../../domains/markdown";
import { createScratchStore } from "../../domains/scratch";
import type {
	Observation,
	Runner,
	Start,
} from "../../domains/claude-code/contracts";
import { waitFor } from "../../infrastructure/wait-for";
import { createNoteDocuments } from "../agency/note-documents";
import { composeSay, agendaFixture } from "../agency/always-on.fixture";
import { items, until, works } from "../media/assignment.fixture";
import {
	afterUtterance,
	candidatesOf,
	searchThenDelegate,
	toolResults,
} from "../toolchain/conversation-script.fixture";
import { markdownComposeHost } from "./compose-host";
import { liveDiagnosticRunner } from "./diagnostic-claude.fixture";

const conversationId = "ao";
const mapStart = "地図では港の住所を表示してください。";
const policy =
	"方針を変えます。God’s Eye Viewは参考にし、概略航路として掲載してください。";
const make =
	"前に地図の話をした時から、関連する調査メモをMarkdownにまとめ、Doclingに保存して文書リンクを返してください。";
const newDraft = "作った文書を開いて、共同編集で注記を足してください。";
const repair = "文書のエラーをClaude Codeで調べてください。";
const modelQuestion = "地図の住所を表示すると話した発言からでよいですか？";
const clarification =
	"はい。港の住所を表示すると話したところからでお願いします。";
const title = "港の地図と概略航路";
const earlierRedisplay = "さっき作った文書を見せてください。";
const redisplay = `この会話で作った「${title}」の文書リンクをもう一度見せてください。`;
const notes = [
	"桟橋は北岸",
	"鳥瞰表示の縮尺",
	"住所は港南一丁目",
	"航路は北から進入",
	"航行可否は未確認",
	"2026-11-28時点の公開地図",
];

function archiveFixture() {
	const files = new Map<string, ArchivedDocument>();
	let unavailable = false;
	const archive: ArchivePort = {
		available: () => true,
		binding: () => "fixture-docling",
		async capabilities() {
			if (unavailable)
				throw new ArchiveFailure("markdown_archive_unavailable", "failed", 503);
			return {
				maxMarkdownBytes: 8_388_608,
				maxRecoveryBytes: 8_388_608,
				maxRequestBytes: 20_971_520,
				maxPageSize: 100,
			};
		},
		async list() {
			return {
				items: [...files.values()].map((file) => file.entry),
				namespaces: ["eumenes"],
				nextCursor: null,
			};
		},
		async read(id) {
			return (
				files.get(id) ??
				Promise.reject(new ArchiveFailure("markdown_not_found", "failed", 404))
			);
		},
		async save(input) {
			const {
				sourceId,
				title,
				namespace,
				path,
				contentDigest,
				markdown,
				recovery,
			} = input;
			const entry = {
				sourceId,
				title,
				namespace,
				path,
				contentDigest,
				revision: `"${"a".repeat(64)}"`,
			};
			files.set(sourceId, { entry, markdown, recovery });
			return entry;
		},
	};
	return {
		archive,
		fail() {
			unavailable = true;
		},
		recover() {
			unavailable = false;
		},
	};
}

for (const saved of [true, false]) {
	test(`the conversation produces an accessible Markdown file and forwards a recorded 503 (Docling saved=${saved})`, async () => {
		const root = mkdtempSync(join(tmpdir(), "eumenes-markdown-accept-"));
		const scratch = createScratchStore({
			root: join(root, "scratch"),
			freeBytes: () => 20 * 1024 ** 3,
		});
		scratch.start();
		const upstream = archiveFixture();
		let live: ReturnType<typeof liveDiagnosticRunner> | undefined;
		const started: Start[] = [];
		let observation: Observation | null = null;
		const runner: Runner = {
			ready: () => true,
			async start(input) {
				started.push(input);
				if (live) return live.start(input);
				return (observation = {
					executionId: input.id,
					state: "running",
					seq: 1,
					managedExecutionStopped: false,
				});
			},
			async inspect(id) {
				return live ? live.inspect(id) : observation;
			},
			async reply() {
				throw new Error("fixture_unexpected_reply");
			},
			async stop(id, operationId) {
				return live
					? live.stop(id, operationId)
					: {
							executionId: id,
							state: "stopped",
							seq: 2,
							managedExecutionStopped: true,
						};
			},
		};
		let diagnosticRef = "";
		let target: string | undefined;
		let assignmentId: string | undefined;
		let earlierDocumentUri = "";
		let composes = 0;
		let edited = false;
		const rounds: Array<{ question: string; results: string[] }> = [];
		const selectionDefaults = {
			query: null,
			from: null,
			until: null,
			first: null,
			notes: [],
			question: null,
		};
		const fixture = await agendaFixture({
			connectAssignments: true,
			script: (kind) =>
				kind === "compose" ? composeSay("作業の結果です。") : undefined,
			harness: {
				markdown: upstream.archive,
				scratch,
				claudeRunner: runner,
				discoveryTarget: (query) =>
					query === repair
						? "repair_error"
						: query === newDraft
							? "markdown_edit"
							: "markdown_compose",
				firstRound(_tools, question, messages) {
					question = question.trim();
					rounds.push({
						question,
						results: messages
							.filter((m) => m.role === "tool")
							.map((m) => m.content),
					});
					if (question === earlierRedisplay)
						return { text: `こちらです。${earlierDocumentUri}` };
					if (question === redisplay) {
						const [read] = toolResults(afterUtterance(messages), "note");
						if (read) {
							expect(read).toContain(`"availableDocumentTitles":["${title}"]`);
							expect(read).not.toContain("eumenes://");
							return { text: "こちらが作成済みの文書です。" };
						}
						const history = messages
							.filter((m) => m.role === "assistant")
							.map((m) => m.content)
							.join("\n");
						expect(history).toContain(`こちらです。文書「${title}」`);
						expect(history).not.toContain(earlierDocumentUri);
						const state = messages
							.at(-1)!
							.content.match(
								/<あなたの今の状態[^>]*>(.*?)<\/あなたの今の状態>/su,
							);
						const report = JSON.parse(state![1]!).notes.find(
							(note: { summary: string }) =>
								note.summary.startsWith(`文書リンク: ${title}\n`),
						);
						expect(report?.title).toMatch(/^作業報告:/u);
						return {
							calls: [
								{ name: "note", args: { id: report.id, action: "read" } },
							],
						};
					}
					if (
						question === clarification &&
						assignmentId &&
						!messages.some(
							(m) => m.role === "tool" && m.content.includes("回答を渡した"),
						)
					)
						return {
							calls: [
								{
									name: "delegate",
									args: {
										toolchain: "assigned",
										request: clarification,
										assignment: { id: assignmentId, action: "answer" },
									},
								},
							],
						};
					const id =
						question === make
							? "markdown.compose"
							: question === newDraft
								? "markdown.collaborate"
								: question === repair
									? "claude-code.repair"
									: null;
					if (!id) return { text: "承知しました。" };
					if (question === repair && candidatesOf(messages))
						expect(messages.map((m) => m.content).join("\n")).toContain(
							diagnosticRef,
						);
					const delegated = messages.find(
						(m) => m.role === "tool" && m.content.includes('"delegated":true'),
					);
					if (delegated) return { text: "担当に依頼しました。" };
					return searchThenDelegate((c) => c.id === id, question, {
						impact: "create",
						...(question === newDraft
							? {
									announcement: "文書担当に切り替えます。",
									...(target ? { target } : {}),
								}
							: {}),
						...(question === repair ? { diagnosticRef } : {}),
					})(messages);
				},
				structuredResponse(messages) {
					if (
						messages[0]!.content.includes("候補") &&
						target &&
						messages.at(-1)!.content.includes(newDraft) &&
						messages.at(-1)!.content.includes(target)
					)
						return {
							choice: "markdown.collaborate",
							target,
							say: "文書担当に切り替えます。",
						};
					let payload: Record<string, any>;
					try {
						payload = JSON.parse(messages.at(-1)!.content);
					} catch {
						return undefined;
					}
					if (payload.mode === "analysis" && "executionsLeft" in payload) {
						const { observation } = payload;
						return {
							decision:
								observation?.state === "finished"
									? {
											action: "finish",
											status: "completed",
											summary: observation.summary,
											memo: "",
											fulfilled: ["診断を分析"],
											missing: [],
											refs: [],
										}
									: observation?.state === "running"
										? {
												action: "wait",
												summary: "診断を分析中です。",
												memo: "",
											}
										: {
												action: "invoke",
												summary: "原因を調査します。",
												memo: "",
												instruction:
													"添付した診断だけを根拠に原因候補を一つ挙げ、診断参照、操作名、HTTP状態を短く報告してください。追加資料や質問は不要です。",
											},
						};
					}
					if (payload.phase === "select") {
						if (!payload.data.answer)
							return {
								...selectionDefaults,
								action: "ask",
								question: modelQuestion,
							};
						expect(payload.data.answer).toBe(clarification);
						const first = payload.data.history.find(
							(row: { excerpt: string }) => row.excerpt === mapStart,
						);
						expect(first).toBeDefined();
						return {
							...selectionDefaults,
							action: "write",
							first: first.id,
							notes: payload.data.notes
								.filter((item: { title: string }) =>
									item.title.startsWith("港の調査"),
								)
								.map((item: { id: string }) => item.id),
						};
					}
					if (payload.phase === "write") {
						composes++;
						const material = payload.data.materials as {
							id: string;
							kind: string;
							text: string;
						}[];
						expect(material.filter((m) => m.kind === "note")).toHaveLength(6);
						expect(material.some((m) => m.text === policy)).toBe(true);
						return {
							title,
							summary: "会話の方針と調査結果を収録しました。",
							missing: [],
							sources: material.map((m) => m.id),
							markdown: `# ${title}\n\n${material.map((m) => m.text).join("\n\n")}`,
						};
					}
					return undefined;
				},
				specialist(messages) {
					const prompt = messages.map((m) => m.content).join("\n");
					if (prompt.includes(repair))
						return { action: "return", forward: true };
					if (!edited) {
						edited = true;
						const revision = Number(
							/CURRENT_DOCUMENT path=document\.json revision=(\d+)/.exec(
								prompt,
							)?.[1],
						);
						return {
							action: "invoke",
							tool: "doc.write",
							arguments: {
								baseRevision: revision,
								title,
								content: {
									formatVersion: 1,
									nodes: [
										{ type: "p", children: [{ text: "共同編集の注記" }] },
									],
									originalMarkdown: null,
								},
							},
							text: "注記を反映しました。",
						};
					}
					return { action: "respond", text: "注記を反映しました。" };
				},
			},
		});
		const { h } = fixture;
		try {
			if (saved && process.env.EUMENES_TEST_MARKDOWN_LIVE_CLAUDE === "1")
				live = liveDiagnosticRunner(root);
			const config = h.settings.get();
			config.routes.llm.mode = "larm-preferred";
			await h.settings.apply({
				requestId: crypto.randomUUID(),
				expectedRevision: config.revision,
				settings: config,
				keys: [],
			});
			const documents = createNoteDocuments({
				store: h.store,
				markdown: h.markdown!,
				scratch,
				ledger: () => h.dialogue.resourceLedger,
			});
			const host = markdownComposeHost({
				store: h.store,
				conversation: h.conversation,
				dialogue: h.dialogue,
				memory: h.memory,
				inference: h.inference,
				notes: documents,
				scratch,
			});
			h.toolchain.markdownCompose!.configure(host!);
			await fixture.start();
			async function say(text: string, requestId = crypto.randomUUID()) {
				const response = await h.request("/api/runs", {
					requestId,
					conversationId,
					text,
				});
				expect(response.status).toBe(202);
				const run = await response.json();
				const done = await h.dialogue.waitForTerminal(run.id, {
					timeoutMs: 6000,
				});
				expect(done?.status, JSON.stringify(done)).toBe("completed");
				return { run, requestId };
			}
			await say("前の話題は博物館です。");
			await say(mapStart);
			const { run: policyRun } = await say(policy);
			const entries = [
				...notes.map((fact, i) => ({
					title: `港の調査 ${i + 1}`,
					text: `${fact}。[出典${i + 1}](https://example.test/harbor/${i + 1})`,
				})),
				{ title: "島の博物館", text: "無関係な展示内容" },
			];
			const at = Date.now();
			const noteIds = await h.store.write((db) => [
				...entries.map((entry, i) =>
					documents.startInTransaction(db, {
						conversationId,
						noteId: `note-${i}`,
						title: entry.title,
						markdown: entry.text,
						at,
					}),
				),
				documents.startInTransaction(db, {
					conversationId: "other",
					noteId: "other-note",
					title: "港の調査 別会話",
					markdown: "別会話にだけある本文",
					at,
				}),
			]);
			await waitFor(() =>
				noteIds.every(
					(id) =>
						h.store.read((db) => documents.stateInTransaction(db, id)) !==
						"pending",
				),
			);
			if (!saved) upstream.fail();
			const { run: original, requestId } = await say(make);
			await until(fixture, () => !!items(fixture)[0]?.question, 2500).catch(
				() => {
					const states = works(fixture).map(
						(work) =>
							work.execution_id &&
							h.store.read((db) =>
								h.toolchain.markdownCompose!.viewInTransaction(
									db,
									work.execution_id!,
								),
							),
					);
					throw new Error(
						JSON.stringify({
							dialogue: h.dialogue.answerText(original.id),
							states,
							finalTool: rounds.at(-1)?.results.at(-1),
						}),
					);
				},
			);
			const item = items(fixture)[0]!;
			expect(item.question).toBe(modelQuestion);
			assignmentId = item.id;
			await say(clarification);
			await until(fixture, () =>
				works(fixture).some(
					(work) => !!work.execution_id && work.returned === 1,
				),
			);
			const work = works(fixture)[0]!;
			const id = work.execution_id!;
			const uri = `eumenes://markdown.document/generated-${id}`;
			const content = await h.request(`/api/scratch/${id}/content`);
			expect(content.status).toBe(200);
			const markdown = await content.text();
			expect(scratch.get(id)?.name).toBe(`${title}.md`);
			expect(markdown).toContain(policy);
			expect(markdown).toContain(mapStart);
			expect(markdown).not.toMatch(/Docling|保存状況|保存未確認|文書リンク/);
			const result = h.store.read(
				(db) => h.toolchain.markdownCompose!.viewInTransaction(db, id)?.result,
			);
			expect(result?.summary).toContain(
				saved ? "Doclingに保存しました。" : "Doclingへの保存は未完了です",
			);
			expect(result?.missing).toEqual([]);
			for (const [i, fact] of notes.entries()) {
				expect(markdown).toContain(fact);
				expect(markdown).toContain(`https://example.test/harbor/${i + 1}`);
			}
			for (const outside of [
				"前の話題",
				"無関係な展示",
				"別会話にだけある本文",
			])
				expect(markdown).not.toContain(outside);
			const resourceRoute = `/api/conversations/${conversationId}/resources`;
			await waitFor(async () => {
				await fixture.advance(1000);
				return (await (await h.request(resourceRoute)).json()).messages.some(
					(m: { uris: string[] }) => m.uris.includes(uri),
				);
			});
			earlierDocumentUri = uri;
			const { run: previous } = await say(earlierRedisplay);
			expect(h.dialogue.answerText(previous.id)).toContain(uri);
			const { run: replayed } = await say(redisplay);
			expect(
				h.dialogue.answerText(replayed.id),
				JSON.stringify(rounds.filter((round) => round.question === redisplay)),
			).toBe("こちらが作成済みの文書です。");
			const answerMessageId = h.dialogue.get(replayed.id)?.answerMessageId;
			expect(answerMessageId).toBeTruthy();
			const shownAgain = await (await h.request(resourceRoute)).json();
			expect(shownAgain.messages).toContainEqual({
				messageId: answerMessageId,
				uris: [uri],
			});
			const artifact =
				"/api/toolchain-artifacts/artifact:markdown.workspace@6/sources/markdown-workspace";
			const display = await (
				await h.request(`${artifact}?target=generated-${id}`)
			).json();
			if (saved) {
				const remote = await (
					await h.request(`/api/markdown/remote/${display.data.openSourceId}`)
				).json();
				expect(remote.markdown).toBe(markdown);
				const staged = await (
					await h.request("/api/markdown/inputs", {
						document: {
							formatVersion: 1,
							nodes: [{ type: "p", children: [{ text: title }] }],
							originalMarkdown: markdown,
						},
						markdown,
					})
				).json();
				const opened = await h.request("/api/markdown/open", {
					sourceId: remote.entry.sourceId,
					stageId: staged.id,
					expectedEtag: remote.entry.revision,
				});
				expect(opened.status).toBe(200);
				target = (await opened.json()).id;
			} else {
				expect(display.data.preview).toMatchObject({ title, markdown });
				const report = await h.request(`/api/runs/${original.id}/error-report`);
				expect(report.status).toBe(200);
				expect((await report.json()).text).toContain("HTTP 503");
			}
			await say(make, requestId);
			expect(composes).toBe(1);
			expect(works(fixture)).toHaveLength(1);
			const { run: editing } = await say(newDraft);
			const specialistRoute = `/api/conversations/${conversationId}/specialist`;
			const { session } = await (await h.request(specialistRoute)).json();
			expect(session).toMatchObject({
				toolchainId: "markdown.collaborate",
				latestUserRunId: editing.id,
				state: "active",
				dirty: true,
			});
			const current = `${artifact}?params=${encodeURIComponent(JSON.stringify({ workRef: session.workRef }))}`;
			const beforeReturn = (await (await h.request(current)).json()).data
				.current;
			if (target) expect(beforeReturn.id).toBe(target);
			expect(JSON.stringify(beforeReturn.document)).toContain("共同編集の注記");
			upstream.fail();
			const search = new URLSearchParams({
				runId: editing.id,
				specialistSessionId: session.id,
				epoch: String(session.epoch),
			});
			const stale = new URLSearchParams(search);
			stale.set("epoch", String(session.epoch + 1));
			expect(
				(await h.request(`/api/markdown/capabilities?${stale}`)).status,
			).toBe(503);
			expect(
				(await h.request(`/api/runs/${editing.id}/error-report`)).status,
			).toBe(409);
			const failure = await h.request(`/api/markdown/capabilities?${search}`);
			expect(failure.status).toBe(503);
			const httpId = failure.headers.get("X-Request-Id");
			expect(httpId).toBeTruthy();
			await h.request(`/api/markdown/capabilities?${search}`);
			const report = await h.request(`/api/runs/${editing.id}/error-report`);
			expect(report.status).toBe(200);
			const reportText = (await report.json()).text as string;
			const diagnostics = [
				...reportText.matchAll(
					/^- (e\d+) Markdown保存先の機能確認 .* \(HTTP 503\).*$/gmu,
				),
			];
			expect(diagnostics).toHaveLength(1);
			expect(diagnostics[0]![0]).toContain(httpId!);
			diagnosticRef = diagnostics[0]![1]!;
			const evidence = h.store.read((db) =>
				h.dialogue.repairDiagnosticReferenceInTransaction(
					db,
					conversationId,
					diagnosticRef,
				),
			);
			expect(
				h.store.read((db) =>
					h.dialogue.repairDiagnosticReferenceInTransaction(
						db,
						"other",
						diagnosticRef,
					),
				),
			).toBeNull();
			upstream.recover();
			expect(
				(await h.request(`/api/markdown/capabilities?${search}`)).status,
			).toBe(200);
			expect(
				(await (await h.request(`/api/runs/${editing.id}/error-report`)).json())
					.text,
			).toContain("接続の回復を確認");
			const requested = await say(repair);
			await until(fixture, () => started.length > 0, 4000).catch(() => {
				const states = works(fixture)
					.filter((work) => work.toolchain_revision_id.includes("claude-code"))
					.map(
						(work) =>
							work.execution_id &&
							h.store.read((db) =>
								h.toolchain.claudeCode.task.viewInTransaction(
									db,
									work.execution_id!,
								),
							),
					);
				throw new Error(
					JSON.stringify({
						dialogue: h.dialogue.answerText(requested.run.id),
						states,
						finalTool: rounds.at(-1)?.results.at(-1),
					}),
				);
			});
			expect(started[0]).toMatchObject({ readOnly: true });
			expect(started[0]!.instruction).toContain(evidence!.preview);
			expect(JSON.parse(evidence!.preview)).toMatchObject({
				operation: "markdown.capabilities",
				status: 503,
				requestId: httpId,
				runId: editing.id,
			});
			await say(repair, requested.requestId);
			expect(started).toHaveLength(1);
			expect(works(fixture)).toHaveLength(2);
			const { session: retained } = await (
				await h.request(specialistRoute)
			).json();
			expect(retained).toMatchObject({
				id: session.id,
				state: "suspended",
				dirty: true,
			});
			const afterReturn = (await (await h.request(current)).json()).data
				.current;
			expect(afterReturn).toEqual(beforeReturn);
			const resumed = await h.request(
				`/api/specialist-sessions/${session.id}/resume`,
				{ requestId: crypto.randomUUID(), expectedRevision: retained.revision },
			);
			expect(resumed.status).toBe(200);
			expect(
				(await (await h.request(specialistRoute)).json()).session,
			).toMatchObject({ id: session.id, state: "active", dirty: true });
			const liveRunner = live;
			if (liveRunner) {
				let result: Observation | null = null;
				await waitFor(
					async () => {
						result = await liveRunner.inspect(started[0]!.id);
						return !!result && !["running", "waiting"].includes(result.state);
					},
					{ timeout: 47_000, interval: 200 },
				).catch(() => {
					throw new Error(
						`Claude Code did not finish: ${(result as Observation | null)?.state ?? "no receipt"}`,
					);
				});
				expect(result).toMatchObject({
					state: "finished",
					managedExecutionStopped: true,
				});
				const analysis = (result as Observation | null)?.summary;
				for (const expected of [diagnosticRef, "markdown.capabilities", "503"])
					expect(analysis).toContain(expected);
				expect(
					(result as Observation | null)?.structuredEvidence?.some(
						(e) => e.kind === "edit",
					) ?? false,
				).toBe(false);
			}
			await h.store.write((db) => {
				h.conversation.correctInTransaction(db, {
					messageId: policyRun.inputMessageId,
					text: "概略航路の記載を取り下げます。",
				});
				h.conversation.correctInTransaction(db, {
					messageId: editing.inputMessageId,
					text: "共同編集に関する以前の依頼を訂正します。",
				});
			});
			expect(
				(await h.request(`${artifact}?target=generated-${id}`)).status,
			).toBe(404);
			expect((await h.request(`/api/scratch/${id}/content`)).status).toBe(404);
			expect(
				h.store.read((db) =>
					h.dialogue.repairDiagnosticReferenceInTransaction(
						db,
						conversationId,
						diagnosticRef,
					),
				),
			).toBeNull();
		} finally {
			await fixture.close();
			await live?.close();
			scratch.close();
			rmSync(root, { recursive: true, force: true });
		}
	}, 80_000);
}
