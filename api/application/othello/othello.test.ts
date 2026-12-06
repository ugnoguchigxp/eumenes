import { expect, test } from "bun:test";
import { createOthello } from "../../domains/othello";
import { waitFor } from "../../infrastructure/wait-for";
import { agendaFixture } from "../agency/always-on.fixture";
import { harness } from "../toolchain/toolchain.fixture";

const revisionId = "artifact:othello.board@1";
const base = "/api/toolchain-artifacts/" + encodeURIComponent(revisionId);

test("the Othello screen is on the launcher and plays through the registered actions", async () => {
	const h = await harness();
	try {
		const entries = (await (await h.request("/api/toolchain-artifacts")).json())
			.artifacts as Array<{
			artifactId: string;
			artifactRevisionId: string;
			launcher?: { label: string; group?: string };
		}>;
		const othelloEntries = entries.filter(
			(e) => e.artifactId === "othello.board",
		);
		expect(othelloEntries).toHaveLength(1);
		const [entry] = othelloEntries;
		expect(entry).toMatchObject({
			artifactRevisionId: revisionId,
			toolchainId: "othello.open",
			launcher: { label: "オセロ" },
		});
		expect(entry!.launcher).not.toHaveProperty("group");
		const read = async () =>
			(await (await h.request(base + "/sources/othello")).json()).data;
		const fresh = await read();
		expect(fresh).toMatchObject({
			kind: "othello-board",
			revision: 0,
			userColor: "black",
			status: "playing",
			counts: { user: 2, ai: 2 },
		});
		expect((await h.app.request(base + "/sources/othello")).status).toBe(401);
		const registration = await (await h.request(base)).json();
		const event = (actionId: string, input: Record<string, string>) => ({
			version: 1,
			eventId: crypto.randomUUID(),
			eventCreatedAt: new Date().toISOString(),
			eventExpiresAt: new Date(Date.now() + 60000).toISOString(),
			artifactId: "othello-fixture",
			artifactRevisionId: revisionId,
			scopeRef: registration.scopeRef,
			source: "othello",
			sourceRevision: 0,
			actionId,
			input,
		});
		const send = async (body: unknown) =>
			(await (await h.request("/api/toolchain-actions", body)).json()) as {
				status: string;
				errorCode?: string;
			};
		const move = event("move", { expectedRevision: "0", cell: "d3" });
		expect((await send(move)).status).toBe("accepted");
		// The same event is answered from its receipt; the AI does not move twice.
		expect((await send(move)).status).toBe("accepted");
		const after = await read();
		expect(after.revision).toBe(1);
		expect(after.moveCount).toBe(2);
		expect(after.recent.map((n: { by: string }) => n.by)).toEqual([
			"user",
			"ai",
		]);
		const stale = await send(
			event("move", { expectedRevision: "0", cell: after.legalMoves[0] }),
		);
		expect(stale).toMatchObject({
			status: "rejected",
			errorCode: "revision_conflict",
		});
		const illegal = await send(
			event("move", { expectedRevision: "1", cell: "a1" }),
		);
		expect(illegal).toMatchObject({
			status: "rejected",
			errorCode: "othello_illegal_move",
		});
		expect((await read()).revision).toBe(1);
		expect(
			(
				await send(
					event("start", { expectedRevision: "1", userColor: "white" }),
				)
			).status,
		).toBe("accepted");
		expect(await read()).toMatchObject({
			revision: 2,
			userColor: "white",
			moveCount: 1,
			counts: { user: 1, ai: 4 },
		});
		expect(h.calls).toBe(0);
	} finally {
		await h.close();
	}
});

test("a follow-up opens the registered Othello board after reading earlier development talk", async () => {
	const text = "さっき話した自作のを開いて";
	const conversationId = "ao";
	const previousRequest = "オセロの盤面の実装は済んでいますか？";
	let workIntakeInput: unknown;
	const fixture = await agendaFixture({
		connectAssignments: true,
		routeWork: true,
		harness: {
			liveRouting: true,
			structuredResponse(messages) {
				const instructions = messages[0]?.content ?? "";
				if (instructions.includes("今回の依頼に合う登録済み機能を")) {
					const { candidates, evidence } = JSON.parse(messages.at(-1)!.content);
					expect(candidates).toContainEqual(
						expect.objectContaining({ id: "othello.open" }),
					);
					expect(evidence).toContainEqual({
						speaker: "user",
						text: previousRequest,
					});
					return { choice: "othello.open" };
				}
				if (!instructions.includes("調査・開発を着手する意思")) return;
				const input = JSON.parse(messages.at(-1)!.content);
				if (input.user !== text) return { choice: "reply" };
				if (!input.historyRead)
					return { choice: "lookup_history", query: "自作版", kind: "feature" };
				workIntakeInput = input;
				return {
					choice: "execute",
					kind: "feature",
					query: "自作のオセロ",
					authority: text,
					basis: "user",
					request: "保存済みのオセロの盤面を開いてください。",
					contextRefs: [
						input.history.find(
							({ text }: { text: string }) => text === previousRequest,
						)?.id,
					].filter(Boolean),
				};
			},
			firstRound: () => ({ text: "外部にも対戦ページがあります。" }),
			command: () =>
				JSON.stringify({
					action: "invoke",
					tool: "othello.open",
					arguments: {},
				}),
		},
	});
	const { h } = fixture;
	try {
		await fixture.start();
		const say = async (text: string) => {
			const response = await h.request("/api/runs", {
				conversationId,
				requestId: crypto.randomUUID(),
				text,
			});
			expect(response.status).toBe(202);
			const run = await response.json();
			expect(
				(await h.dialogue.waitForTerminal(run.id, { timeoutMs: 7000 }))?.status,
			).toBe("completed");
			return run;
		};
		await say(previousRequest);
		const game = createOthello();
		const saved = await h.store.write((db) => {
			game.startInTransaction(db, crypto.randomUUID(), {
				expectedRevision: "0",
				userColor: "white",
			});
			return game.gameInTransaction(db);
		});
		expect(fixture.host.status(conversationId).assignments).toEqual([]);
		const run = await say(text);
		expect(workIntakeInput, h.dialogue.answerText(run.id) ?? "").toMatchObject({
			user: text,
			historyRead: true,
			history: expect.arrayContaining([
				expect.objectContaining({ speaker: "user", text: previousRequest }),
			]),
		});
		expect(h.dialogue.answerText(run.id)).toBe(
			"オセロへの依頼を受け付けました。",
		);
		const executions = () => h.toolchain.agents.executions.list(conversationId);
		await waitFor(async () => {
			await fixture.advance(1000);
			return executions()[0]?.status === "completed";
		});
		expect(executions()).toMatchObject([{ status: "completed" }]);
		expect(fixture.host.status(conversationId).assignments).toMatchObject([
			{ adapterRef: "adapter:othello@1" },
		]);
		const source = await h.request(base + "/sources/othello");
		expect(source.status).toBe(200);
		expect((await source.json()).data).toEqual(saved);
	} finally {
		await fixture.close();
	}
}, 30_000);

test("the main conversation requests the saved Othello board after earlier development and external-site talk", async () => {
	const conversationId = "main";
	const previous = "オセロの盤面の実装は済んでいますか？";
	const external = "外部にもオセロの対戦ページがあります。";
	const text = "オセロを開いて";
	const fixture = await agendaFixture({
		connectAssignments: true,
		routeWork: true,
		harness: {
			liveRouting: true,
			structuredResponse(messages) {
				if (!messages[0]?.content?.includes("調査・開発を着手する意思")) return;
				const input = JSON.parse(messages.at(-1)!.content);
				if (input.user !== text) return { choice: "reply" };
				expect(input.launchers).toContainEqual(
					expect.objectContaining({ id: revisionId, label: "オセロ" }),
				);
				expect(input.history).toContainEqual(
					expect.objectContaining({ text: previous }),
				);
				expect(input.history).toContainEqual(
					expect.objectContaining({ text: external }),
				);
				return { choice: "open_artifact", query: revisionId, authority: text };
			},
			firstRound: () => ({ text: external }),
		},
	});
	const { h } = fixture;
	try {
		await fixture.start();
		const say = async (text: string) => {
			const response = await h.request("/api/runs", {
				conversationId,
				requestId: crypto.randomUUID(),
				text,
			});
			expect(response.status).toBe(202);
			const { id } = await response.json();
			const run = await h.dialogue.waitForTerminal(id, { timeoutMs: 7000 });
			expect(run?.status).toBe("completed");
			return id as string;
		};
		await say(previous);
		const game = createOthello();
		const saved = await h.store.write((db) => {
			game.startInTransaction(db, crypto.randomUUID(), {
				expectedRevision: "0",
				userColor: "white",
			});
			return game.gameInTransaction(db);
		});
		const runId = await say(text);
		const listed = await (
			await h.request(`/api/conversations/${conversationId}/runs`)
		).json();
		expect(listed).toContainEqual(
			expect.objectContaining({
				id: runId,
				artifactOpenRevisionId: revisionId,
			}),
		);
		expect(h.dialogue.answerText(runId)).toBe("「オセロ」の画面を表示します。");
		expect(fixture.host.status(conversationId).assignments).toEqual([]);
		expect(h.toolchain.agents.executions.list(conversationId)).toEqual([]);
		const source = await h.request(base + "/sources/othello");
		expect(source.status).toBe(200);
		expect((await source.json()).data).toEqual(saved);
	} finally {
		await fixture.close();
	}
}, 30_000);

test("a message sent from the Othello screen shows the conversation the saved board, or says it was not received", async () => {
	const h = await harness({ parentAnswer: "いい手ですね。" });
	try {
		const read = async () =>
			(await (await h.request(base + "/sources/othello")).json()).data;
		const registration = await (await h.request(base)).json();
		const moved = await (
			await h.request("/api/toolchain-actions", {
				version: 1,
				eventId: crypto.randomUUID(),
				eventCreatedAt: new Date().toISOString(),
				eventExpiresAt: new Date(Date.now() + 60000).toISOString(),
				artifactId: "othello-fixture",
				artifactRevisionId: revisionId,
				scopeRef: registration.scopeRef,
				source: "othello",
				sourceRevision: 0,
				actionId: "move",
				input: { expectedRevision: "0", cell: "d3" },
			})
		).json();
		expect(moved.status).toBe("accepted");
		const game = await read();
		const say = async (screen: Record<string, unknown>) => {
			const res = await h.request("/api/runs", {
				conversationId: "main",
				requestId: crypto.randomUUID(),
				text: "今の手、どうだった？",
				viewing: {
					screen: {
						artifactRevisionId: revisionId,
						sessionId: crypto.randomUUID(),
						sequence: 1,
						observedAt: new Date().toISOString(),
						...screen,
					},
				},
			});
			expect(res.status).toBe(202);
			const run = await res.json();
			const done = await h.dialogue.waitForTerminal(run.id, {
				timeoutMs: 7000,
			});
			expect(done?.status, JSON.stringify(done)).toBe("completed");
			const input = JSON.parse(h.parentContexts.at(-1)!) as Array<{
				content: string;
			}>;
			return input.at(-1)!.content;
		};
		const seen = await say({ phase: "ready", contentRevision: game.revision });
		expect(seen).toContain("送信時の画面「オセロ」");
		expect(seen).toContain(
			"- オセロの盤面（送信時の画面と同じ保存済みの対局 版1。",
		);
		expect(seen).toContain("\n  3: ・ ・ ・ ● ");
		expect(seen).toContain(
			`直前の流れ: 利用者が d3 に置き1枚返した → AIが ${game.lastMove.cell} に置き1枚返した`,
		);
		expect(seen).toContain(
			`石の数 利用者 ${game.counts.user}・AI ${game.counts.ai}`,
		);
		expect(seen).toContain(
			`最後の手: AIが ${game.lastMove.cell} に置き、返った石 ${game.flipped.length}枚（${game.flipped.join(" ")}）`,
		);
		// The screen still drew the board before the move: no board, and the reason instead.
		const stale = await say({ phase: "ready", contentRevision: 0 });
		expect(stale).toContain(
			"- オセロの盤面は受け取れていない（画面に表示中の盤面（版0）と保存された対局（版1）が一致しない。",
		);
		expect(stale).not.toContain("直前の流れ");
		expect(stale).not.toContain("最後の手");
		const failed = await say({ phase: "error" });
		expect(failed).toContain(
			"オセロの盤面は受け取れていない（画面が盤面を表示できていない）",
		);
		expect(failed).not.toContain("石の数 利用者");
	} finally {
		await h.close();
	}
});
