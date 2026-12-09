import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ArchiveFailure, type ArchivePort } from "../../domains/markdown";
import type { ArchivedDocument } from "../../domains/markdown/contracts";
import { createScratchStore } from "../../domains/scratch";
import { settle, waitFor } from "../../infrastructure/wait-for";
import {
	agendaFixture,
	offlineNoteArchive,
	planNothing,
	replyWith,
} from "./always-on.fixture";
import { configureNoteSearch } from "./note-provenance";

const sourceLink = "https://example.com/voice-spec";
const oldBody = `## 観測\n2026-09-10 の試験では音声の再接続は３秒でした。\n${"調査記録。".repeat(2100)}\n[一次資料](${sourceLink})`;
type Fixture = Awaited<ReturnType<typeof agendaFixture>>;
type Answer = {
	status: string;
	candidates: { id: string; title: string; excerpt: string }[];
	hasMore: boolean;
	reasons?: string[];
};
function data<T>(content: string): T {
	return JSON.parse(
		content.slice(content.indexOf(">") + 1, content.lastIndexOf("<")),
	);
}
function result(reply: Awaited<ReturnType<typeof replyWith>>) {
	return reply.seen[1]!.find(({ role }) => role === "tool")!.content;
}
function afterResearch(f: Fixture, condition: () => boolean) {
	return waitFor(
		async () => {
			await f.advance(1_000);
			return condition();
		},
		{ timeout: 12_000 },
	);
}
async function accepted(
	f: Fixture,
	entries: Array<{
		noteId: string;
		conversationId?: string;
		title?: string;
		markdown: string;
		at?: number;
		messageId?: string;
		principal?: string;
		scopeKey?: string;
	}>,
) {
	return f.h.store.write((db) =>
		entries.map((entry) => {
			const base = {
				conversationId: entry.conversationId ?? "ao",
				noteId: entry.noteId,
				title: entry.title ?? "以前の調査",
				markdown: entry.markdown,
				at: entry.at ?? f.now,
			};
			const id = f.noteDocuments.startInTransaction(db, base);
			const sources = entry.messageId
				? f.h.memory!.referenceInputs.captureInTransaction(db, {
						messageIds: [entry.messageId],
					}).sources
				: [];
			expect(
				f.h.markdown!.noteSearch.registerInTransaction(db, {
					...f.h.conversation.ownerScope(),
					...base,
					documentId: id,
					ticketId: `ticket-${entry.noteId}`,
					toolchainRevisionId: "toolchain:web.note@1",
					summary: "調査の結果を残しました。",
					sources,
					...(entry.principal ? { principal: entry.principal } : {}),
					...(entry.scopeKey ? { scopeKey: entry.scopeKey } : {}),
				}),
			).toBe(true);
			return id;
		}),
	);
}

function settled(f: Fixture, ids: readonly string[]) {
	return waitFor(() =>
		f.h.store.readSnapshot((db) =>
			ids.every(
				(id) =>
					f.h.markdown!.generated.currentInTransaction(db, id)?.state ===
					"settled",
			),
		),
	);
}

const searchTool = (query: string, scope?: "library") => ({
	name: "note",
	arguments: { action: "search", query, ...(scope ? { scope } : {}) },
});
const readTool = (id: string) => ({
	name: "note",
	arguments: { action: "read", id },
});
const convert = (action: {
	name: string;
	arguments: Record<string, unknown>;
}) => ({ name: action.name, args: action.arguments });

test("an original beyond both in-memory limits is searchable after restart and stays deleted on journal replay", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-note-forget-"));
	const scratch = createScratchStore({
		root: join(dir, "scratch"),
		freeBytes: () => 20 * 1024 ** 3,
	});
	scratch.start();
	const options = {
		harness: { directory: dir, markdown: offlineNoteArchive, scratch },
		noteSearch: true,
	};
	const f = await agendaFixture(options);
	let open: Fixture | undefined = f;
	try {
		await f.start();
		await f.user("old-prompt");
		await f.user("query");
		const [id] = await accepted(f, [
			{
				noteId: "old",
				markdown: oldBody,
				messageId: "old-prompt",
				at: f.now - 1000,
			},
		]);
		await waitFor(() => !!scratch.get(id!));
		for (let start = 0; start < 232; start += 25) {
			const batch = await accepted(
				f,
				Array.from({ length: Math.min(25, 232 - start) }, (_, i) => ({
					noteId: `new-${start + i}`,
					markdown: "他の条件の実測値。",
					at: f.now + i,
				})),
			);
			await settled(f, batch);
		}
		await f.restart();
		expect(
			f.host.inspect("ao")!.snapshot.notes.some((note) => note.id === "old"),
		).toBe(false);
		const read = await f.host.conversationAgent.respond({
			run: {
				conversationId: "ao",
				runId: "discover-old",
				messageIds: ["query"],
			},
			messages: [
				{ role: "system", content: "fixture" },
				{ role: "user", content: "音声の話を探して" },
			],
			signal: new AbortController().signal,
			tools: { tools: [], call: async () => ({ content: "" }) },
			onDelta: () => {
				throw new Error("note reply streamed before adoption");
			},
			maxToolCalls: 0,
			chat: {
				async complete({ tools, messages }, delta) {
					expect(tools.some((tool) => tool.name === "note")).toBe(true);
					const used = messages.filter(({ role }) => role === "tool");
					if (!used.length)
						return {
							text: "",
							toolCalls: [call("query", searchTool("音声 再接続"))],
						};
					if (used.length === 1) {
						const candidates = data<Answer>(used[0]!.content);
						expect(candidates).toMatchObject({
							status: "ok",
							hasMore: false,
							candidates: [{ title: "以前の調査" }],
						});
						expect(candidates.candidates[0]!.excerpt).toContain("再接続");
						return {
							text: "",
							toolCalls: [call("read", readTool(candidates.candidates[0]!.id))],
						};
					}
					const note = data<{ markdown: string }>(used[1]!.content);
					expect(note.markdown).toBe(oldBody);
					const text = `2026-09-10 の試験では３秒でした。[一次資料](${sourceLink})`;
					delta(text);
					return { text, toolCalls: [] };
				},
			},
		});
		expect(read.text).toContain(sourceLink);
		const candidate = data<Answer>(read.calls![0]!.content).candidates[0]!;
		expect(
			result(
				await replyWith(f, [readTool(candidate.id)], {
					runId: "another",
					messageIds: ["query"],
				}),
			),
		).toBe("refused: no_such_note");
		const before = f.h.store.readSnapshot((db) => db.serialize());
		await f.h.memory!.forget({
			conversationId: "ao",
			messageIds: ["old-prompt"],
			itemIds: [],
		});
		await waitFor(() => !scratch.get(id!));
		expect(
			f.h.store.read((db) =>
				f.h.markdown!.generated.originalInTransaction(db, id!),
			),
		).toBeNull();
		expect(
			data<Answer>(
				result(
					await replyWith(f, [searchTool("再接続")], { messageIds: ["query"] }),
				),
			).candidates,
		).toEqual([]);
		await f.close();
		open = undefined;
		writeFileSync(join(dir, "db"), before);
		open = await agendaFixture(options);
		await open.start();
		const replayed = data<Answer>(
			result(
				await replyWith(open, [searchTool("再接続")], {
					messageIds: ["query"],
				}),
			),
		);
		expect(replayed).toMatchObject({
			status: "ok",
			candidates: [],
			hasMore: false,
		});
		expect(
			open.h.store.read((db) =>
				open!.h.markdown!.generated.originalInTransaction(db, id!),
			),
		).toBeNull();
	} finally {
		await open?.close();
		scratch.close();
		rmSync(dir, { recursive: true, force: true });
	}
}, 30_000);

function call(
	id: string,
	tool: { name: string; arguments: Record<string, unknown> },
) {
	return { id, name: tool.name, arguments: JSON.stringify(tool.arguments) };
}

function remoteLibrary() {
	let online = true;
	const saved = new Map<string, ArchivedDocument>();
	const requested: string[] = [];
	const denied = new Set<string>();
	const archive: ArchivePort = {
		available: () => online,
		binding: () => (online ? "fixture" : null),
		async capabilities() {
			return {
				maxMarkdownBytes: 8_000_000,
				maxPageSize: 100,
				maxRecoveryBytes: 8_000_000,
				maxRequestBytes: 20_000_000,
			};
		},
		async list() {
			return { items: [], namespaces: ["eumenes"], nextCursor: null };
		},
		async save(input) {
			const entry = { ...input, revision: '"first"' };
			saved.set(input.sourceId, {
				entry,
				markdown: input.markdown,
				recovery: input.recovery,
			});
			return entry;
		},
		async read(id, signal) {
			signal.throwIfAborted();
			requested.push(id);
			if (denied.has(id))
				throw new ArchiveFailure("markdown_forbidden", "failed", 403);
			if (!online) throw new Error("offline");
			const remote = saved.get(id);
			if (!remote)
				throw new ArchiveFailure("markdown_not_found", "failed", 404);
			return remote;
		},
	};
	return {
		archive,
		saved,
		requested,
		denied,
		disconnect() {
			online = false;
		},
	};
}
const remoteId = (documentId: string) =>
	`wiki-${documentId.replaceAll("-", "")}`;

test("the library validates five distinct archives per generation and the normal reply links only a checked document", async () => {
	const remote = remoteLibrary();
	let queryScope: "library" | undefined = "library";
	let invalidateOnAnswer = false;
	let invalidationCount = 0;
	const stableAnswer = `音声の再接続は試験では３秒でした。[一次資料](${sourceLink})`;
	const revokedAnswer = "この回答は採用できない";
	const f = await agendaFixture({
		connectAssignments: true,
		noteSearch: true,
		harness: { markdown: remote.archive },
		dialogue: {
			firstRound(tools, _, messages) {
				if (!tools.some(({ function: tool }) => tool.name === "note"))
					return { text: "確認中" };
				const reads = messages.filter(
					({ role, content }) =>
						role === "tool" && content.startsWith("<メモ "),
				);
				if (!reads.length)
					return { calls: [convert(searchTool("再接続", queryScope))] };
				const first = data<Answer>(reads[0]!.content);
				if (!first.candidates.length) return { text: "参照可能なメモなし" };
				if (reads.length === 1)
					return { calls: [convert(readTool(first.candidates[0]!.id))] };
				if (invalidateOnAnswer && invalidationCount++ === 0) {
					const original = remote.saved.get(remoteId(ids[0]!))!;
					original.entry = { ...original.entry, revision: '"second"' };
					return { text: revokedAnswer };
				}
				return { text: stableAnswer };
			},
		},
	});
	let ids: string[] = [];
	try {
		await f.start();
		await f.user("query", "ao");
		f.noteDocuments.configureNoteValidation!(() => true);
		ids = await accepted(f, [
			{
				noteId: "shared",
				conversationId: "other",
				title: "音声の検証",
				markdown: oldBody,
			},
			{
				noteId: "forbidden",
				conversationId: "other",
				title: "権限外",
				markdown: "再接続の非公開結果。",
			},
			{
				noteId: "wrong-owner",
				conversationId: "other",
				principal: "someone-else",
				title: "別の所有者",
				markdown: "再接続の非公開結果。",
			},
			{
				noteId: "wrong-scope",
				conversationId: "other",
				scopeKey: "wrong",
				title: "別の範囲",
				markdown: "再接続の非公開結果。",
			},
			...Array.from({ length: 6 }, (_, index) => ({
				noteId: `other-${index}`,
				conversationId: "other",
				markdown: "上限検証用の検索語",
			})),
			...Array.from({ length: 6 }, (_, index) => ({
				noteId: `local-${index}`,
				markdown: "候補件数の検査文",
			})),
		]);
		await waitFor(() => remote.saved.size === ids.length);
		await settled(f, ids);
		configureNoteSearch(f.deps);
		remote.denied.add(remoteId(ids[1]!));
		const budget = await replyWith(
			f,
			[
				searchTool("上限検証用", "library"),
				searchTool("上限検証用", "library"),
				searchTool("上限検証用", "library"),
			],
			{ messageIds: ["query"] },
		);
		for (const tool of budget.reply.calls!.slice(0, 2))
			expect(data<Answer>(tool.content)).toMatchObject({
				status: "partial",
				reasons: ["archive_limit"],
				hasMore: false,
			});
		expect(budget.reply.calls![2]?.content).toBe("refused: tool_call_limit");
		expect(new Set(remote.requested).size).toBe(5);
		expect(remote.requested).toHaveLength(10);
		const local = data<Answer>(
			result(
				await replyWith(f, [searchTool("候補件数")], { messageIds: ["query"] }),
			),
		);
		expect(local).toMatchObject({ status: "ok", hasMore: true });
		expect(local.candidates).toHaveLength(5);
		expect(
			result(await replyWith(f, [searchTool("　")], { messageIds: ["query"] })),
		).toBe("refused: invalid_arguments");
		const notice = await replyWith(f, [searchTool("再接続")], {
			messageIds: [],
			readOnly: true,
		});
		expect(
			notice.toolDefinitions[0]!.find((tool) => tool.name === "note")
				?.description,
		).not.toContain("query");
		expect(result(notice)).toBe("refused: read_only");
		const ask = async () => {
			const response = await f.h.request("/api/runs", {
				requestId: crypto.randomUUID(),
				conversationId: "ao",
				text: "前の音声のメモは？",
			});
			expect(response.status).toBe(202);
			const run = await response.json();
			const progress: string[] = [];
			const stop = f.h.dialogue.subscribeProgress(run.id, (packet) =>
				progress.push(JSON.stringify(packet)),
			);
			try {
				const done = await f.h.dialogue.waitForTerminal(run.id, {
					timeoutMs: 10_000,
				});
				expect(progress.some((packet) => packet.includes(revokedAnswer))).toBe(
					false,
				);
				return done;
			} finally {
				stop();
			}
		};
		expect((await ask())?.status).toBe("completed");
		const conversation = () => f.h.conversation.get("ao").messages;
		expect(
			conversation().filter((message) => message.text === stableAnswer),
		).toHaveLength(1);
		expect(remote.requested).not.toContain(remoteId(ids[2]!));
		expect(remote.requested).not.toContain(remoteId(ids[3]!));
		const target = `generated-note-${ids[0]}`;
		const ledger = await (
			await f.h.request("/api/conversations/ao/resources")
		).json();
		expect(
			ledger.resources.some((resource: { uri: string }) =>
				resource.uri.endsWith(target),
			),
		).toBe(true);
		const link = `/api/markdown/generated/${ids[0]}/note-preview`;
		expect(await (await f.h.request(link)).json()).toMatchObject({
			markdown: oldBody,
		});
		invalidateOnAnswer = true;
		await ask();
		expect(invalidationCount).toBe(1);
		expect(
			conversation().some(({ text }) => text.includes(revokedAnswer)),
		).toBe(false);
		expect(f.h.spoken).not.toContain(revokedAnswer);
		expect((await f.h.request(link)).status).toBe(404);
		await f.user("other-query", "other");
		remote.disconnect();
		const historical = data<Answer>(
			result(
				await replyWith(f, [searchTool("再接続", "library")], {
					conversationId: "other",
					messageIds: ["other-query"],
					runId: "offline",
				}),
			),
		);
		expect(historical).toMatchObject({
			status: "partial",
			reasons: ["archive_unavailable"],
		});
		expect(
			historical.candidates.some(({ title }) => title === "音声の検証"),
		).toBe(true);
		queryScope = undefined;
	} finally {
		await f.close();
	}
}, 30_000);

test("new research retains briefing provenance and legacy migration proves only unbriefed work", async () => {
	let autonomyPlanned = false;
	let reports = 0;
	const second = Promise.withResolvers<void>();
	const f = await agendaFixture({
		harness: { markdown: offlineNoteArchive },
		noteSearch: true,
		script(kind, request) {
			if (kind !== "plan") return undefined;
			if (autonomyPlanned || !request.prompt.includes("autonomous-origin"))
				return planNothing();
			autonomyPlanned = true;
			return {
				add: [
					{
						kind: "research",
						text: "自発の再接続調査",
						refs: ["autonomous-origin"],
						value: 5,
						reason: "fixture",
						topic: "voice",
					},
				],
				drop: [],
				focus: "voice",
			};
		},
		webNote: {
			async turn() {
				if (reports++ === 1) await second.promise;
				return {
					text: `題: 音声資料\n要約: 再接続を計測した。\n---\n${oldBody}`,
					searches: 1,
					usage: null,
				};
			},
		},
	});
	const notes = () => f.host.inspect("ao")!.snapshot.notes;
	try {
		await f.start();
		await f.user("autonomous-origin");
		await afterResearch(f, () => notes().length === 1);
		const [original] = notes();
		const documentId = original!.documentId!;
		const index = f.h.markdown!.noteSearch;
		const indexed = () =>
			f.h.store.read((db) => index.provenanceInTransaction(db, documentId));
		expect(indexed()?.sources).toContain("autonomous-origin");
		await f.h.store.write((db) => {
			index.removeInTransaction(db, documentId);
			index.unavailableInTransaction(db, documentId, "ao", "pending");
		});
		await f.restart();
		expect(indexed()?.noteId).toBe(original!.id);
		await f.user("requested-origin");
		await replyWith(
			f,
			[
				{
					name: "start_preparation",
					arguments: {
						request: "前の検証を使って別条件の回線について調べて",
						askedByUser: true,
					},
				},
			],
			{ messageIds: ["requested-origin"] },
		);
		await afterResearch(f, () => reports === 2);
		const held = f.host.inspect("ao")!.snapshot.tickets[0]!;
		expect(held.noteSearch?.complete).toBe(true);
		expect(held.inputs).toContain("autonomous-origin");
		expect(
			held.inputs.some((ref) => ref.startsWith("agency-note-input:")),
		).toBe(true);
		await f.h.memory!.forget({
			conversationId: "ao",
			messageIds: ["autonomous-origin"],
			itemIds: [],
		});
		second.resolve();
		await afterResearch(
			f,
			() => f.host.inspect("ao")!.snapshot.tickets.length === 0,
		);
		await settle();
		expect(notes()).toEqual([]);
		expect(indexed()).toBeNull();
	} finally {
		second.resolve();
		await f.close();
	}
}, 30_000);
