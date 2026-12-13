import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { graphFixture, room } from "./curiosity-graph.fixture";
import { createGraphDrive } from "./curiosity-graph";
import type { SearchPorts } from "./curiosity-search";
import type { Embed } from "../../domains/larm";
import { openStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";

const integration = test.skipIf(
	!existsSync(
		join(
			import.meta.dir,
			"../../../node_modules/eumenes-curiosity/dist/search.js",
		),
	),
);
const semantic = { mode: "embedding", text: "会場は空いているか" } as const;
const words = { mode: "fulltext", text: "市民ホール" } as const;
const space = {
	modelId: "fixture",
	revision: "1",
	artifactDigest: "fixture-vectors",
	dimension: 2,
};

integration(
	"after a full host DB reopen, only the query needs inference and revoked grants evict the cache",
	async () => {
		const f = await fixture();
		try {
			const first = await f.search("ao", semantic);
			expect(first?.hits).toHaveLength(3);
			expect(f.calls.map((c) => c.role)).toEqual(["query", "passage"]);
			await f.h.store.close();
			const store = openStore(f.h.path, migrations);
			try {
				const reopen = async () =>
					(await createGraphDrive({ ...f.ports, store }))!.search!;
				const search = await reopen();
				expect(await search("ao", semantic)).toEqual(first);
				expect(f.calls.map((c) => c.role)).toEqual([
					"query",
					"passage",
					"query",
				]);
				f.control.granted = false;
				expect(await (await reopen())("ao", semantic)).toBeNull();
				f.control.granted = true;
				expect(await (await reopen())("ao", semantic)).toEqual(first);
				expect(f.calls.map((c) => c.role)).toEqual([
					"query",
					"passage",
					"query",
					"query",
					"passage",
				]);
			} finally {
				await store.close();
			}
		} finally {
			await f.close();
		}
	},
);

async function fixture() {
	const f = await graphFixture();
	await f.relations();
	const { propositionId } = await import("eumenes-curiosity/graph");
	const control = {
		granted: true,
		allowEmbedding: true,
		version: "1",
		label: "市民ホールの空き状況",
		before: undefined as
			((role: string, signal: AbortSignal) => void | Promise<void>) | undefined,
		revision: "1",
	};
	const calls: { role: string; texts: string[] }[] = [];
	const embed: Embed = async (texts, role, signal) => {
		calls.push({ role, texts: [...texts] });
		await control.before?.(role, signal);
		return {
			space: { ...space, revision: control.revision },
			vectors: texts.map((t) =>
				role === "query" || t.includes(control.label) ? [1, 0] : [0, 1],
			),
		};
	};
	const access: SearchPorts = {
		authorize(_db, id, scope) {
			if (!control.granted || id !== "ao") return null;
			return {
				version: control.version,
				allowEmbedding: control.allowEmbedding,
				labels: new Map([[propositionId(scope, room), control.label]]),
			};
		},
		embed,
	};
	const ports = { ...f.ports, search: access };
	const drive = (await createGraphDrive(ports))!;
	return {
		...f,
		ports,
		control,
		calls,
		access,
		retrieval: drive,
		search: drive.search!,
	};
}

integration(
	"authorized World propositions are searchable in three modes without scheduling a check",
	async () => {
		const f = await fixture();
		try {
			const mixed = await f.search("ao", { ...words, text: "venue" });
			expect(mixed?.hits.map((h) => h.status).sort()).toEqual([
				"open",
				"settled",
				"settled",
			]);
			const literal = await f.search("ao", words);
			expect(literal?.hits[0]).toMatchObject({
				status: "open",
				target: room,
				fulltext: { rank: 1 },
			});
			expect(f.calls).toHaveLength(0);
			const similar = await f.search("ao", { ...semantic, limit: 1 });
			expect(similar?.hits[0]).toMatchObject({
				id: literal!.hits[0]!.id,
				embedding: { rank: 1, score: 1 },
			});
			const combined = await f.search("ao", {
				...words,
				mode: "hybrid",
				limit: 1,
			});
			expect(combined?.hits[0]).toMatchObject({
				id: literal!.hits[0]!.id,
				fulltext: { rank: 1 },
				embedding: { rank: 1 },
			});
			expect(f.calls.map((c) => c.role)).toEqual(["query", "passage", "query"]);
			expect(f.calls[0]!.texts).toEqual([semantic.text]);
			expect(f.calls[1]!.texts).toHaveLength(3);
			expect(JSON.stringify(f.calls)).not.toMatch(
				/検索文書|検索クエリ|synthetic record|assertion\//,
			);
			expect(f.progress.adopted).toBe(0);
			expect(f.progress.reads).toEqual([]);
			expect(f.graph()).toBeUndefined();
		} finally {
			await f.close();
		}
	},
);

integration(
	"focus, observation and text-only grants never authorize embedding",
	async () => {
		const f = await fixture();
		try {
			expect(f.drive!.judgment("ao")).not.toBeNull();
			expect(f.drive!.search).toBeUndefined();
			expect(
				(await createGraphDrive({ ...f.ports, mode: "observe" }))!.search,
			).toBeUndefined();
			expect(await f.search("other", words)).toBeNull();
			f.control.allowEmbedding = false;
			expect(await f.search("ao", semantic)).toBeNull();
			expect((await f.search("ao", words))?.hits).toHaveLength(1);
			f.control.granted = false;
			expect(await f.search("ao", words)).toBeNull();
			f.control.granted = true;
			f.control.allowEmbedding = true;
			f.state.stopped = true;
			expect(await f.search("ao", semantic)).toBeNull();
			f.state.stopped = false;
			f.limits.maxNodes = 1;
			expect(await f.search("ao", semantic)).toBeNull();
			expect(f.calls).toHaveLength(0);
		} finally {
			await f.close();
		}
	},
);

integration(
	"recheck before sending passages and discard answers after a change in authority or facts",
	async () => {
		const f = await fixture();
		try {
			f.control.before = (role) => {
				if (role === "query") f.control.granted = false;
			};
			expect(await f.search("ao", semantic)).toBeNull();
			expect(f.calls.map((c) => c.role)).toEqual(["query"]);
			f.control.granted = true;
			f.control.before = (role) => {
				if (role === "passage") f.control.version = "2";
			};
			expect(await f.search("ao", semantic)).toBeNull();
			f.control.before = async (role) => {
				if (role === "passage") await f.correct();
			};
			expect(await f.search("ao", semantic)).toBeNull();
			f.control.before = undefined;
			const result = await f.search("ao", { ...semantic, limit: 1 });
			expect(result?.hits[0]).toMatchObject({
				status: "settled",
				answers: [{ kind: "boolean", value: true }],
			});
			expect(
				(await f.search("ao", { ...words, statuses: ["open"] }))?.hits,
			).toEqual([]);
			f.control.label = "公民館の利用可否";
			expect((await f.search("ao", words))?.hits).toEqual([]);
			expect(
				(await f.search("ao", { ...words, text: "公民館" }))?.hits,
			).toHaveLength(1);
			f.controls.granted = false;
			expect(await f.search("ao", words)).toBeNull();
		} finally {
			await f.close();
		}
	},
);

integration(
	"user cancellation and host interruption reject late provider results",
	async () => {
		const f = await fixture();
		const connection = f.retrieval.connect(() => "clear");
		try {
			const controller = new AbortController();
			f.control.before = (_, signal) => {
				controller.abort();
				expect(signal.aborted).toBe(true);
			};
			expect(await f.search("ao", semantic, controller.signal)).toBeNull();
			expect(await f.search("ao", semantic, controller.signal)).toBeNull();
			f.control.before = (_, signal) => {
				connection.interrupt();
				expect(signal.aborted).toBe(true);
			};
			expect(await f.search("ao", semantic)).toBeNull();
			expect(f.calls.map((c) => c.role)).toEqual(["query", "query"]);
		} finally {
			connection.close();
			await f.close();
		}
	},
);

integration(
	"batched passages preserve order, refuse space drift, and a changed model rebuilds the cache",
	async () => {
		const f = await fixture();
		try {
			for (let i = 0; i < 34; i++)
				f.facts.push({
					target: { subject: "doc-" + i, predicate: "title", kind: "string" },
					value: { kind: "string", value: "案内" + i },
					source: { id: "archive", version: "1" },
					proof: "hidden",
					origin: "verified",
					observedAt: 0,
				});
			f.control.before = () => {
				if (f.calls.length === 3) f.control.revision = "2";
			};
			await expect(f.search("ao", semantic)).rejects.toThrow(
				"embedding_space_changed",
			);
			expect(f.calls.map((c) => c.texts.length)).toEqual([1, 32, 5]);
			f.control.before = undefined;
			const result = await f.search("ao", semantic);
			expect(result?.hits[0]!.target).toEqual(room);
			expect(f.calls.slice(-3).map((c) => c.texts.length)).toEqual([1, 32, 5]);
			f.control.revision = "3";
			await f.search("ao", semantic);
			expect(f.calls).toHaveLength(9);
			expect(f.calls.slice(-3).map((c) => c.texts.length)).toEqual([1, 32, 5]);
			delete f.access.embed;
			await expect(
				f.search("ao", { ...words, mode: "hybrid" }),
			).rejects.toThrow("embedding_unavailable");
			expect((await f.search("ao", words))?.hits).toHaveLength(1);
		} finally {
			await f.close();
		}
	},
);
