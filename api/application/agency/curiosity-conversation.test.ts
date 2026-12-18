import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { DiscoveryContext } from "eumenes-agency/agenda";
import { createContinuityService } from "../../domains/continuity";
import {
	discoveryJournal,
	interestRecords,
	setInitiativeControl,
	forgetDiscoveryInTransaction,
} from "../../domains/dialogue";
import { saveItem } from "../../domains/memory/test/memory.fixture";
import { agendaFixture, composeSay, replyWith } from "./always-on.fixture";
import { memoryMaterials, targetOf } from "./curiosity-material";
import { createDiscoveryDrive } from "./curiosity-drive";
import { discovery } from "./curiosity-knowledge.fixture";
import { createIdleWatch } from "./registered-goals";
import { settle } from "../../infrastructure/wait-for";

const reason = "運河沿いを通った日の条件を確かめたくなった";
const timing = "帰路を決める前に、原典にあった条件だけを伝える";
const answer = "運河沿いを歩いたのは曇りの日の帰りでしたね。";
async function setup() {
	const f = await agendaFixture({
		script: (kind, request) =>
			kind === "compose" && request.prompt.includes(timing)
				? composeSay(answer)
				: undefined,
	});
	try {
		await f.start();
		const quote = "曇りの日は、帰りだけ運河沿いを選んだ";
		await f.user("user-a", "ao", "別の記録。" + quote + "。");
		await f.assistant("reply", "そうなんですね。");
		const { store, settings, conversation } = f.h;
		const memory = f.h.memory!;
		const saved = await saveItem(store, memory, {
			conversationId: "ao",
			messageId: "user-a",
			quote,
			kind: "preference",
			semanticKey: "path",
			text: "運河沿いが好き",
		});
		const value = settings.get();
		value.agency.initiative = {
			automaticReports: true,
			goalInitiative: true,
			memoryChanges: true,
			curiosity: "share",
			experience: true,
			timeZone: "Asia/Tokyo",
			dailyCostLimit: 0,
			runCostLimit: 0,
		};
		value.agency.actions = { enabled: true, dailyLimit: 3, maxConcurrent: 1 };
		await settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: value.revision,
			settings: value,
			keys: [],
		});
		expect(settings.get().agency.initiative).toEqual(value.agency.initiative);
		const now = () => f.now,
			continuity = createContinuityService();
		const calls: DiscoveryContext[] = [];
		const drive = createDiscoveryDrive({
			store,
			now,
			idle: createIdleWatch(undefined, now),
			settings: (db) => settings.inTransaction(db).agency,
			available: () => ({
				conversations: "clear",
				work: "clear",
				resources: "free",
			}),
			materials: (db, at) =>
				memoryMaterials(db, { conversation, memory, continuity }, at),
			subscribe: () => () => {},
			llm: {
				async complete(request) {
					const input: DiscoveryContext = JSON.parse(request.prompt);
					calls.push(input);
					const fresh = input.observations.find((o) => o.fresh)!;
					const method = input.methods.find((m) => m.target.kind === "string")!;
					const p = discovery(fresh.ref, targetOf(method.target));
					if (fresh.origin === "check") {
						p.share = { finding: input.knowledge[0]!.ref, whyNow: timing };
						p.interest = null;
						p.question = null;
					} else {
						p.interest!.topic = "運河沿い";
						p.reason = reason;
						p.question!.methodRefs = [method.ref];
					}
					return {
						value: request.schema.parse(p),
						model: "",
						inputTokens: 1,
						outputTokens: 1,
						cacheReadTokens: 0,
						latencyMs: 0,
					};
				},
			},
		});
		const worker = drive.connect(() => "clear");
		try {
			await worker.step();
			await worker.step();
		} finally {
			worker.close();
		}
		expect(calls).toHaveLength(2);
		expect(calls[1]!.knowledge[0]).toMatchObject({
			status: "settled",
			answers: [{ kind: "string", value: quote }],
		});
		expect(store.read((db) => interestRecords(db))).toHaveLength(1);
		expect(drive.judgment("ao")).toContain(timing);
		expect(drive.judgment("elsewhere")).toBeNull();
		Object.assign(f.deps, { curiosity: drive });
		await f.restart();
		await f.host.attend("ao");
		await settle();
		return { f, store, drive, calls, saved };
	} catch (error) {
		await f.close();
		throw error;
	}
}
describe.skipIf(
	!existsSync(
		join(
			import.meta.dir,
			"../../../node_modules/eumenes-curiosity/dist/graph/index.js",
		),
	),
)("curiosity with a conversation", () => {
	test("a real original, a scoped interest and the normal reply share a source; a withdrawal removes all three", async () => {
		const { f, store, drive, calls, saved } = await setup();
		try {
			const ask = async (id: string) => {
				await f.user(id, "ao", "運河沿いの帰路はどうしよう");
				return JSON.stringify(
					(await replyWith(f, [], { runId: "run-" + id, messageIds: [id] }))
						.seen,
				);
			};
			const first = await ask("first");
			expect(first).toContain(reason);
			expect(first).toContain("自分の関心 own");
			expect(first).not.toContain(timing);
			expect(
				store.readSnapshot((db) =>
					drive.experienceInTransaction!(db, "ao", "水星"),
				),
			).toBeNull();
			expect(calls).toHaveLength(2);
			await store.write((db) =>
				forgetDiscoveryInTransaction(db, new Set([saved.id])),
			);
			expect(drive.judgment("ao")).toBeNull();
			expect(await ask("withdrawn")).not.toContain(reason);
			expect(store.read((db) => discoveryJournal(db).claims.length)).toBe(0);
		} finally {
			await f.close();
		}
	});
	test.each(["present", "stopped"] as const)(
		"a discovery goes only to its own writer at most once across restart (%s)",
		async (mode) => {
			const { f, store, drive } = await setup();
			try {
				if (mode === "stopped")
					await store.write((db) =>
						setInitiativeControl(db, f.now, {
							target: { scope: "conversation", id: "ao" },
							kind: "speech",
							action: { type: "stop", untilMs: null },
							operationId: crypto.randomUUID(),
							expectedRevision: 0,
						}),
					);
				await f.advance(120000);
				await f.advance(120000);
				const messages = () =>
					f.h.conversation.get("ao").messages.filter((m) => m.text === answer);
				expect(messages()).toHaveLength(0);
				await f.advance(60001);
				expect(
					f.calls("plan").every((c) => !c.prompt.includes(timing)),
				).toBeTrue();
				expect(messages()).toHaveLength(mode === "present" ? 1 : 0);
				expect(drive.judgment("ao")).toBeNull();
				await f.restart();
				await f.host.attend("ao");
				await f.advance(120000);
				expect(messages()).toHaveLength(mode === "present" ? 1 : 0);
			} finally {
				await f.close();
			}
		},
	);
});
