import { expect, test } from "bun:test";
import { waitFor } from "../../../api/infrastructure/wait-for";
import { harness } from "../../../api/application/toolchain/toolchain.fixture";

const revisionId = "artifact:drop-duel.screen@2";
const base = "/api/toolchain-artifacts/" + encodeURIComponent(revisionId);
type Harness = Awaited<ReturnType<typeof harness>>;

function showScreen(h: Harness) {
	const screen = {
		artifactRevisionId: revisionId,
		sessionId: crypto.randomUUID(),
		sequence: 1,
		observedAt: new Date().toISOString(),
		phase: "ready" as const,
		contentRevision: 1,
	};
	expect(h.dialogue.reportScreen("main", { screen })).toBe(true);
	return screen;
}

async function phase(
	h: Harness,
	input: Record<string, string | boolean>,
	extra: Record<string, unknown> = { conversationId: "main" },
) {
	const registration = await (await h.request(base)).json();
	const event = {
		version: 1,
		eventId: crypto.randomUUID(),
		eventCreatedAt: new Date().toISOString(),
		eventExpiresAt: new Date(Date.now() + 60000).toISOString(),
		artifactId: "drop-duel-fixture",
		artifactRevisionId: revisionId,
		scopeRef: registration.scopeRef,
		source: "drop-duel",
		sourceRevision: 1,
		actionId: "phase",
		input,
		...extra,
	};
	const send = async () =>
		(await (await h.request("/api/toolchain-actions", event)).json()) as {
			status: string;
			errorCode?: string;
		};
	return { event, send };
}

test("the duel screen is on the launcher and reads its source", async () => {
	const h = await harness();
	try {
		const entries = (await (await h.request("/api/toolchain-artifacts")).json())
			.artifacts as Array<{
			artifactId: string;
			artifactRevisionId: string;
			toolchainId?: string;
			launcher?: { label: string };
		}>;
		expect(entries.filter((e) => e.artifactId === "drop-duel.screen")).toEqual([
			expect.objectContaining({
				artifactRevisionId: revisionId,
				toolchainId: "drop-duel.open",
				launcher: expect.objectContaining({ label: "ぷにぷにドロップ" }),
			}),
		]);
		const source = await (await h.request(base + "/sources/drop-duel")).json();
		expect(source.data).toEqual({ kind: "drop-duel", revision: 1 });
	} finally {
		await h.close();
	}
});

test("a phase of the duel is told to the conversation the screen is open in, once", async () => {
	const h = await harness({ parentAnswer: "いい連鎖ですね！" });
	try {
		showScreen(h);
		const notices = () =>
			h.dialogue.list("main").filter((run) => run.sourceKind === "notice");
		const chain = await phase(h, {
			kind: "chain",
			game: "1",
			side: "user",
			chain: "4",
			sent: "18",
			cancelled: "0",
		});
		expect((await chain.send()).status).toBe("accepted");
		await waitFor(() => notices()[0]?.status === "completed");
		const [notice] = notices();
		expect(notice!.requestId).toBe(`drop-duel-phase:${chain.event.eventId}`);
		expect(h.dialogue.answerText(notice!.id)).toBe("いい連鎖ですね！");
		const told = JSON.parse(h.parentContexts.at(-1)!) as Array<{
			content: string;
		}>;
		const text = told.at(-1)!.content;
		expect(text).toContain(
			"【通知】ぷにぷにドロップの画面で局面が動いた。第1試合: 利用者が4連鎖、石を18個送った。",
		);
		expect(text).toContain("決定モデル（探索AI）がリアルタイムに操作していて");
		expect(text).toContain(
			"利用者の連鎖に、驚く・悔しがる・感心するなど一言で反応する。",
		);
		// A resend is answered from its receipt: no second notice.
		expect((await chain.send()).status).toBe("accepted");
		// A screen that names no conversation is recorded without a notice.
		const silent = await phase(
			h,
			{ kind: "pinch", game: "1", side: "agent", height: "10", incoming: "6" },
			{},
		);
		expect((await silent.send()).status).toBe("accepted");
		await Bun.sleep(200);
		expect(notices()).toHaveLength(1);
		// What the conversation knows of the open screen when the user speaks: the newest phases.
		const adapter = h.toolchain.registry.get("adapter:drop-duel@1")!;
		const facts = h.store.read((db) =>
			adapter.screenFactsInTransaction!(db, { phase: "ready" }),
		);
		expect(facts.join("\n")).toContain("第1試合: あなたの側がピンチ");
	} finally {
		await h.close();
	}
});

test("the registered duel screen answers a final result lookup without teaching memory or sending a notice", async () => {
	const h = await harness({ memory: true });
	try {
		const read = (id = revisionId) =>
			h.store.read((db) => h.routing.latestScreenResultInTransaction?.(db, id));
		expect(read()).toBeNull();
		const end = await phase(
			h,
			{
				kind: "end",
				game: "3",
				winner: "user",
				winsUser: "2",
				winsAgent: "1",
				matchOver: true,
				scoreUser: "7600",
				scoreAgent: "3500",
				maxChainUser: "5",
				maxChainAgent: "4",
				seconds: "20",
			},
			{},
		);
		expect((await end.send()).status).toBe("accepted");
		expect((await end.send()).status).toBe("accepted");
		expect(read()).toContain("利用者2勝、相手1勝");
		expect(read()).toContain("利用者7600点、相手3500点");
		expect(read("artifact:drop-duel.screen@0")).toBeUndefined();
		expect(h.memory!.list(true)).toEqual([]);
		expect(
			h.dialogue.list("main").filter((r) => r.sourceKind === "notice"),
		).toHaveLength(0);
	} finally {
		await h.close();
	}
});

test("a malformed phase is refused and nothing is told", async () => {
	const h = await harness();
	try {
		showScreen(h);
		const bad = await phase(h, { kind: "chain", game: "1", side: "user" });
		const result = await bad.send();
		expect(result.status).not.toBe("accepted");
		await Bun.sleep(200);
		expect(
			h.dialogue.list("main").filter((run) => run.sourceKind === "notice"),
		).toHaveLength(0);
	} finally {
		await h.close();
	}
});
