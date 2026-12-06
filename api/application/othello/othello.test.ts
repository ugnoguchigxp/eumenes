import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createOthello, migrations } from "../../domains/othello";
import { openStore } from "../../infrastructure/sqlite";
import { createOthelloAdapter } from "./othello-adapter";
import { waitFor } from "../../infrastructure/wait-for";
import { agendaFixture } from "../agency/always-on.fixture";
import { harness } from "../toolchain/toolchain.fixture";
import {
	searchThenDelegate,
	type Candidate,
} from "../toolchain/conversation-script.fixture";

const revisionId = "artifact:othello.board@2";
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

/** A move event of the Othello screen, as the Web sends it (with the conversation the screen is open in, if any). */
function screenMove(
	h: Awaited<ReturnType<typeof harness>>,
	input: Record<string, string>,
	extra: Record<string, unknown> = {},
) {
	return screenAction(h, "move", input, extra);
}

/** An action event of the Othello screen (`move`, `start`, `retry-opponent`), as the Web sends it. */
async function screenAction(
	h: Awaited<ReturnType<typeof harness>>,
	actionId: string,
	input: Record<string, string>,
	extra: Record<string, unknown> = {},
) {
	const registration = await (await h.request(base)).json();
	const event = {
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
		...extra,
	};
	const send = async () =>
		(await (await h.request("/api/toolchain-actions", event)).json()) as {
			status: string;
		};
	return { event, send };
}

test("a move on the Othello screen is told to the conversation the screen is open in, once", async () => {
	const h = await harness({ parentAnswer: "いい手ですね。" });
	try {
		const notices = () =>
			h.dialogue.list("main").filter((run) => run.sourceKind === "notice");
		const move = await screenMove(
			h,
			{ expectedRevision: "0", cell: "d3" },
			{ conversationId: "main" },
		);
		expect((await move.send()).status).toBe("accepted");
		await waitFor(() => notices()[0]?.status === "completed");
		const [notice] = notices();
		expect(notice!.requestId).toBe(`othello-screen:${move.event.eventId}`);
		expect(h.dialogue.answerText(notice!.id)).toBe("いい手ですね。");
		const told = JSON.parse(h.parentContexts.at(-1)!) as Array<{
			content: string;
		}>;
		const text = told.at(-1)!.content;
		expect(text).toContain(
			"【通知】利用者がオセロの画面で d3 に置いた（対局 版1）。",
		);
		expect(text).toContain("オセロの盤面（保存済みの対局 版1。");
		expect(text).toContain("この通知への返事では石を置かない。");
		// A resend is answered from its receipt: no second notice.
		expect((await move.send()).status).toBe("accepted");
		// A screen that names no conversation (a CLI client) moves without a notice.
		const game = (await (await h.request(base + "/sources/othello")).json())
			.data;
		const silent = await screenMove(h, {
			expectedRevision: "1",
			cell: game.legalMoves[0],
		});
		expect((await silent.send()).status).toBe("accepted");
		await Bun.sleep(200);
		expect(notices()).toHaveLength(1);
	} finally {
		await h.close();
	}
});

test("the conversation places the user's disc through othello_play on the board the screen showed, and refuses a stale board", async () => {
	const isPlay = (candidate: Candidate) =>
		candidate.execution === "instant" && candidate.id === "othello.play";
	let inputs: Record<string, unknown> = { cell: "d3", revision: 0 };
	const filled: string[] = [];
	const h = await harness({
		discoveryTarget: () => "othello_play",
		firstRound: (_tools, _question, messages) =>
			searchThenDelegate(isPlay, "d3に置いて")(messages),
		// The fill call writes the cell and the revision of the board the screen showed.
		structuredResponse(messages) {
			if (!messages[0]?.content.includes("依頼に必要な欄を埋めます")) return;
			filled.push(messages.at(-1)!.content);
			return { choice: "othello.play", inputs };
		},
	});
	try {
		const read = async () =>
			(await (await h.request(base + "/sources/othello")).json()).data;
		const say = async (text: string) => {
			const shown = await read();
			const response = await h.request("/api/runs", {
				conversationId: "main",
				requestId: crypto.randomUUID(),
				text,
				viewing: {
					screen: {
						artifactRevisionId: revisionId,
						sessionId: crypto.randomUUID(),
						sequence: 1,
						observedAt: new Date().toISOString(),
						phase: "ready",
						contentRevision: shown.revision,
					},
				},
			});
			expect(response.status).toBe(202);
			const run = await response.json();
			expect(
				(await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 }))?.status,
			).toBe("completed");
			return h.dialogue.answerText(run.id) ?? "";
		};
		const played = await say("d3に置いて");
		expect(filled[0]).toContain(
			"オセロの盤面（送信時の画面と同じ保存済みの対局 版0。",
		);
		expect(filled[0]).toContain("置ける場所 4か所（d3 c4 f5 e6）");
		const after = await read();
		expect(after).toMatchObject({ revision: 1, moveCount: 2 });
		expect(played).toStartWith("利用者の石を d3 に置いた（版0→版1）。\n");
		expect(played).toContain(
			`直前の流れ: 利用者が d3 に置き1枚返した → AIが ${after.lastMove.cell} に置き1枚返した`,
		);
		expect(played).not.toContain("置ける場所 ");
		expect(played).toContain(
			"利用者の置ける場所は画面に表示されているため、読み上げたり列挙したりしない。",
		);
		// The instant answer is the move: no assignment, no worker, no notice to the conversation.
		expect(h.toolchain.agents.executions.list("main")).toEqual([]);
		expect(h.workerContexts).toHaveLength(0);
		expect(
			h.dialogue.list("main").filter((run) => run.sourceKind === "notice"),
		).toEqual([]);
		// The fill wrote the revision it saw before: the board moved on, so nothing is placed.
		inputs = { cell: after.legalMoves[0], revision: 0 };
		const stale = await say("次はそこに置いて");
		expect(stale).toStartWith("石を置いていない: 盤面が版0から版1に進んでいる");
		expect(stale).toContain("オセロの盤面（保存済みの対局 版1。");
		expect(await read()).toEqual(after);
	} finally {
		await h.close();
	}
});

test("against the conversation, its move is chosen from the legal cells, placed and told; a failed choice waits for the screen to ask again", async () => {
	let choose: (cells: string[]) => unknown = (cells) => ({
		cell: cells[0],
		remark: "中央を保つ",
	});
	const tasks: string[] = [];
	const h = await harness({
		parentAnswer: "置いたよ。",
		structuredResponse(messages) {
			if (!messages[0]?.content.includes("オセロで利用者の相手をしています"))
				return;
			const task = messages.at(-1)!.content;
			tasks.push(task);
			const cells = [...task.matchAll(/^- ([a-h][1-8]):/gm)].map((m) => m[1]!);
			return choose(cells);
		},
	});
	try {
		const read = async () =>
			(await (await h.request(base + "/sources/othello")).json()).data;
		const notices = () =>
			h.dialogue.list("main").filter((run) => run.sourceKind === "notice");
		const started = await screenAction(
			h,
			"start",
			{ expectedRevision: "0", userColor: "black", opponent: "conversation" },
			{ conversationId: "main" },
		);
		expect((await started.send()).status).toBe("accepted");
		await waitFor(() => notices()[0]?.status === "completed");
		expect(await read()).toMatchObject({
			revision: 1,
			opponent: "conversation",
			opponentState: null,
		});
		const move = await screenMove(
			h,
			{ expectedRevision: "1", cell: "d3" },
			{ conversationId: "main" },
		);
		expect((await move.send()).status).toBe("accepted");
		await waitFor(async () => (await read()).revision === 3, {
			timeout: 7000,
		});
		const after = await read();
		expect(after).toMatchObject({
			moveCount: 2,
			opponentState: null,
			lastMove: { by: "ai", cell: "c3" },
		});
		expect(tasks[0]).toContain("黒●が利用者、白○があなた");
		expect(tasks[0]).toContain("あなたの置ける場所 3か所:");
		// The user's move is told with the conversation's move, in one notice.
		await waitFor(
			() =>
				notices().length === 2 &&
				notices().every((run) => run.status === "completed"),
		);
		const told = notices();
		expect(told.map((run) => run.requestId)).not.toContain(
			`othello-screen:${move.event.eventId}`,
		);
		expect(told.at(-1)!.requestId).toBe("othello-opponent:2");
		const context = JSON.parse(h.parentContexts.at(-1)!) as Array<{
			content: string;
		}>;
		const text = context.at(-1)!.content;
		expect(text).toContain(
			"【通知】オセロの対局（相手はあなた）で、あなたの手が盤面に置かれた（対局 版3）。流れ: 利用者が d3 に置き1枚返した → あなたが c3 に置き1枚返した。",
		);
		expect(text).toContain("あなたが手を選んだときのメモ: 中央を保つ");
		expect(text).not.toContain("置ける場所 ");
		expect(text).toContain(
			"利用者の置ける場所は画面に表示されているため、利用者がどこに置けるかは読み上げたり列挙したりしない。",
		);
		// A choice outside the legal cells places nothing: the game waits on the conversation's turn.
		choose = () => ({ cell: "a1", remark: "角" });
		const next = await screenMove(
			h,
			{ expectedRevision: "3", cell: after.legalMoves[0] },
			{ conversationId: "main" },
		);
		expect((await next.send()).status).toBe("accepted");
		await waitFor(async () => (await read()).opponentState === "stalled", {
			timeout: 7000,
		});
		const stalled = await read();
		expect(stalled.revision).toBe(4);
		expect(notices()).toHaveLength(2);
		// The screen asks again; this time the conversation chooses a legal cell.
		choose = (cells) => ({ cell: cells.at(-1), remark: "辺を避ける" });
		const retry = await screenAction(
			h,
			"retry-opponent",
			{ expectedRevision: "4" },
			{ conversationId: "main" },
		);
		expect((await retry.send()).status).toBe("accepted");
		await waitFor(async () => (await read()).revision === 6, {
			timeout: 7000,
		});
		expect(await read()).toMatchObject({
			opponentState: null,
			moveCount: 4,
			lastMove: { by: "ai" },
		});
		await waitFor(() => notices().length === 3);
		expect(notices().at(-1)!.requestId).toBe("othello-opponent:5");
	} finally {
		await h.close();
	}
}, 30_000);

test("the conversation reads the saved board through othello_board, and declines to place the user's disc against itself", async () => {
	const isBoard = (candidate: Candidate) =>
		candidate.execution === "instant" && candidate.id === "othello.board";
	const h = await harness({
		firstRound: (_tools, _question, messages) =>
			searchThenDelegate(isBoard, "オセロ、今何対何？")(messages),
		structuredResponse(messages) {
			if (!messages[0]?.content.includes("依頼に必要な欄を埋めます")) return;
			return { choice: "othello.board", inputs: {} };
		},
	});
	try {
		const run = await (
			await h.request("/api/runs", {
				conversationId: "main",
				requestId: crypto.randomUUID(),
				text: "オセロ、今何対何？",
			})
		).json();
		expect(
			(await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 }))?.status,
		).toBe("completed");
		const answer = h.dialogue.answerText(run.id) ?? "";
		expect(answer).toStartWith(
			"オセロの盤面（保存済みの対局（画面の表示とは限らない） 版0。",
		);
		expect(answer).toContain("石の数 利用者 2・AI 2。利用者の番。");
		expect(h.toolchain.agents.executions.list("main")).toEqual([]);
	} finally {
		await h.close();
	}
});

test("the screen the Web reports stands in for the screen of a notice; an older report is ignored and a closed screen is gone", async () => {
	const h = await harness({ parentAnswer: "見ました。" });
	try {
		const report = async (body: unknown) =>
			(await (
				await h.app.request("/api/conversations/main/screen", {
					method: "PUT",
					headers: {
						authorization: "Bearer fixture-token-for-toolchain-browser",
						"content-type": "application/json",
					},
					body: JSON.stringify(body),
				})
			).json()) as { accepted: boolean };
		const sessionId = crypto.randomUUID();
		const screen = (sequence: number, contentRevision: number) => ({
			screen: {
				artifactRevisionId: revisionId,
				sessionId,
				sequence,
				observedAt: new Date().toISOString(),
				phase: "ready",
				contentRevision,
			},
		});
		expect(await report(screen(2, 0))).toEqual({ accepted: true });
		expect(await report(screen(1, 0))).toEqual({ accepted: false });
		const notices = () =>
			h.dialogue.list("main").filter((run) => run.sourceKind === "notice");
		const move = await screenMove(
			h,
			{ expectedRevision: "0", cell: "d3" },
			{ conversationId: "main" },
		);
		expect((await move.send()).status).toBe("accepted");
		await waitFor(() => notices()[0]?.status === "completed");
		const seen = (
			JSON.parse(h.parentContexts.at(-1)!) as Array<{ content: string }>
		).at(-1)!.content;
		expect(seen).toContain("- 今の画面「オセロ」");
		expect(seen).toContain("内容版 0");
		// The board comes with the notice; the screen's send-time facts are not repeated for it.
		expect(seen).not.toContain("オセロの盤面は受け取れていない");
		expect(await report({ closed: { sessionId, sequence: 3 } })).toEqual({
			accepted: true,
		});
		const game = (await (await h.request(base + "/sources/othello")).json())
			.data;
		const second = await screenMove(
			h,
			{ expectedRevision: "1", cell: game.legalMoves[0] },
			{ conversationId: "main" },
		);
		expect((await second.send()).status).toBe("accepted");
		await waitFor(
			() =>
				notices().length === 2 &&
				notices().every((run) => run.status === "completed"),
		);
		const closed = h.parentContexts
			.map(
				(raw) =>
					(JSON.parse(raw) as Array<{ content: string }>).at(-1)!.content,
			)
			.find((text) => text.includes("（対局 版2）"))!;
		expect(closed).toContain("【通知】利用者がオセロの画面で");
		expect(closed).not.toContain("今の画面「オセロ」");
	} finally {
		await h.close();
	}
});

test("a newer Othello notice withdraws the one not yet answered", async () => {
	const h = await harness({ parentAnswer: "はい。" });
	try {
		await h.store.write((db) => {
			h.dialogue.notifyInTransaction(db, {
				requestId: "othello-screen:a",
				conversationId: "main",
				text: "【通知】古い手",
			});
			h.dialogue.notifyInTransaction(db, {
				requestId: "othello-screen:b",
				conversationId: "main",
				text: "【通知】新しい手",
				supersedes: "othello-screen:a",
			});
		});
		const runs = () =>
			h.dialogue.list("main").filter((run) => run.sourceKind === "notice");
		await waitFor(() =>
			runs().some(
				(run) =>
					run.requestId === "othello-screen:b" && run.status === "completed",
			),
		);
		expect(
			runs().find((run) => run.requestId === "othello-screen:a"),
		).toMatchObject({ status: "cancelled", error: "notice_superseded" });
		// A notice of another conversation withdraws nothing here.
		await h.store.write((db) => {
			h.dialogue.notifyInTransaction(db, {
				requestId: "othello-screen:c",
				conversationId: "main",
				text: "【通知】この会話の手",
			});
			h.dialogue.notifyInTransaction(db, {
				requestId: "othello-screen:d",
				conversationId: "other",
				text: "【通知】別の会話の手",
				supersedes: "othello-screen:c",
			});
		});
		await waitFor(() =>
			runs().some(
				(run) =>
					run.requestId === "othello-screen:c" && run.status === "completed",
			),
		);
	} finally {
		await h.close();
	}
});

test("a screen move committed just before a refused one is still told", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-othello-adapter-"));
	const store = openStore(
		join(dir, "fixture.db"),
		migrations.map((m) => m.sql),
	);
	try {
		const told: string[] = [];
		const adapter = createOthelloAdapter({
			dialogue: () => ({
				notify: async (notice) => told.push(notice.requestId),
				notifyInTransaction: () => undefined,
			}),
		});
		const move = (requestId: string, expectedRevision: string) =>
			store.write((db) =>
				adapter.invokeInTransaction(db, {
					operationName: "othello.move",
					input: { expectedRevision, cell: "d3" },
					requestId,
					issuedAt: new Date().toISOString(),
					origin: { kind: "ui", conversationId: "main" } as never,
				}),
			);
		await move("first", "0");
		// The second tap reaches the adapter before the first one's commit hook ran, and is refused.
		await expect(move("second", "0")).rejects.toThrow("revision_conflict");
		adapter.afterCommit!("first");
		await Bun.sleep(0);
		expect(told).toEqual(["othello-screen:first"]);
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("when the user must pass after the conversation's move, no intermediate notice is sent until the user can move again", async () => {
	// After black plays c1, white plays c3, black has no legal moves (pass), and white plays c5 to end the game.
	const passBoard = [
		"...WB...",
		"........",
		"WB......",
		"........",
		"WB......",
		"........",
		"........",
		"........",
	].flatMap((row) =>
		[...row].map((c) => (c === "B" ? "black" : c === "W" ? "white" : null)),
	);
	let step = 0;
	const h = await harness({
		parentAnswer: "終局です。",
		structuredResponse(messages) {
			if (!messages[0]?.content.includes("オセロで利用者の相手をしています"))
				return;
			step++;
			const task = messages.at(-1)!.content;
			const cells = [...task.matchAll(/^- ([a-h][1-8]):/gm)].map((m) => m[1]!);
			expect(cells).toEqual(step === 1 ? ["c3", "c5"] : ["c5"]);
			return {
				cell: cells[0],
				remark: step === 1 ? "一手目" : "二手目",
			};
		},
	});
	try {
		await h.store.write((db) =>
			db
				.query(
					"INSERT INTO othello_games(id,state,revision,updated_at) VALUES('current',?,?,?)",
				)
				.run(
					JSON.stringify({
						userColor: "black",
						board: passBoard,
						turn: "black",
						events: [],
						opponent: { conversationId: "main" },
					}),
					1,
					"2026-12-06T00:00:00.000Z",
				),
		);
		const read = async () =>
			(await (await h.request(base + "/sources/othello")).json()).data;
		const notices = () =>
			h.dialogue.list("main").filter((run) => run.sourceKind === "notice");
		const move = await screenMove(
			h,
			{ expectedRevision: "1", cell: "c1" },
			{ conversationId: "main" },
		);
		expect((await move.send()).status).toBe("accepted");
		await waitFor(async () => (await read()).status === "over", {
			timeout: 7000,
		});
		await waitFor(
			() =>
				notices().length === 1 &&
				notices().every((run) => run.status === "completed"),
			{ timeout: 7000 },
		);
		const [onlyNotice] = notices();
		expect(onlyNotice!.requestId).toBe("othello-opponent:3");
		const context = JSON.parse(h.parentContexts.at(-1)!) as Array<{
			content: string;
		}>;
		const text = context.at(-1)!.content;
		expect(text).toContain(
			"流れ: 利用者が c1 に置き1枚返した → あなたが c3 に置き1枚返した → 利用者がパス → あなたが c5 に置き1枚返した。",
		);
		expect(text).toContain(
			"利用者に、あなたが置いた手と終局の結果を一、二文で伝えてください。",
		);
	} finally {
		await h.close();
	}
}, 30_000);
