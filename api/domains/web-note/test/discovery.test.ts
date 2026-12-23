import { test, expect } from "bun:test";
import { waitFor } from "../../../infrastructure/wait-for";
import { fixture, NOTE_TEXT } from "./web-note.fixture";
import type {
	DiscoveryHandles,
	PublicResearchProvider,
} from "../contracts/discovery";
const startTime = Date.UTC(2026, 10, 11);
const handles: DiscoveryHandles = {
	publicRef: "public:sun",
	version: "7",
	methodRef: "a".repeat(64),
	propositionId: "b".repeat(64),
	operationId: "investigate:" + "9".repeat(40),
};
const limit = { maxCost: 2, expires: startTime + 60_000 };
async function setup(hold = false) {
	const gate = Promise.withResolvers<void>();
	let grant = true;
	const calls: Parameters<PublicResearchProvider["turn"]>[0][] = [];
	const entry = {
		publicRef: handles.publicRef,
		version: handles.version,
		observation: "local:private-handle",
		request: "七里ヶ浜の公開された日の出時刻",
		title: "日の出時刻",
		cost: 2,
		durationMs: 80000,
		validUntil: startTime + 90000,
		toolchainRevisionId: "toolchain:web.note@7",
		bindingRevisionId: "binding:web.note@3",
	};
	const f = await fixture({
		at: startTime,
		publicResearch: {
			entriesInTransaction: () => [entry],
			authorizeInTransaction: (_db, input) =>
				grant &&
				input.propositionId === handles.propositionId &&
				input.methodRef === handles.methodRef,
			async turn(input) {
				calls.push(input);
				if (hold) await gate.promise;
				return {
					text: NOTE_TEXT + "\n深掘り: 要 — 別の資料",
					searches: 1,
					usage: null,
				};
			},
		},
	});
	const port = f.service.discovery;
	const ticket = {
		...handles,
		version: f.store.read(port.grantsInTransaction)[0]!.version,
	};
	return {
		...f,
		ticket,
		gate,
		entry,
		bounded: calls,
		revoke: () => {
			grant = false;
		},
		claim: (h = ticket, bound = limit) =>
			f.store.write((db) => port.startInTransaction(db, h, bound)),
		receipt: () =>
			f.store.readSnapshot((db) =>
				port.lookupInTransaction(db, handles.operationId),
			),
		cancel: () =>
			f.store.write((db) => port.cancelInTransaction(db, handles.operationId)),
	};
}
test("a public handle uses the same Web.Note job and one bounded turn, without a user, a goal or a notice", async () => {
	const x = await setup();
	try {
		const grants = x.store.readSnapshot(
			x.service.discovery.grantsInTransaction,
		);
		expect(grants).toHaveLength(1);
		expect(grants[0]).not.toHaveProperty("request");
		await expect(x.claim({ ...x.ticket, version: "6" })).rejects.toThrow();
		await expect(
			x.claim({ ...x.ticket, request: "extra words" } as DiscoveryHandles),
		).rejects.toThrow();
		await expect(
			x.claim({ ...x.ticket, methodRef: "f".repeat(64) }),
		).rejects.toThrow();
		await expect(x.claim(x.ticket, { ...limit, maxCost: 1 })).rejects.toThrow();
		const first = await x.claim();
		expect(first.status).toBe("pending");
		expect((await x.claim()).receiptId).toBe(first.receiptId);
		expect(x.receipt()).toEqual(first);
		expect(x.view(first.receiptId)).toBeNull();
		x.run();
		await waitFor(() => x.receipt()?.status === "complete");
		expect(x.bounded).toHaveLength(1);
		const call = x.bounded[0]!;
		expect(call).toMatchObject({
			maxCost: 2,
			deadline: limit.expires,
			idempotencyKey: first.receiptId,
		});
		expect(call.prompt).toContain(x.entry.request);
		for (const token of [
			x.entry.observation,
			...Object.values(x.ticket).filter((v) => v.length > 4),
		])
			expect(call.prompt).not.toContain(token);
		expect(x.receipt()).toMatchObject({
			status: "complete",
			note: {
				summary: "2026年11月12日の日の出は6時12分ごろ。",
				urls: ["https://www.jma.go.jp/sunrise", "https://example.com/almanac"],
			},
		});
		expect((await x.claim()).receiptId).toBe(first.receiptId);
		expect(x.notices).toEqual([]);
		expect(x.calls).toHaveLength(0);
		expect(x.attempts).toHaveLength(1);
		x.revoke();
		expect(x.receipt()).toMatchObject({ note: null });
	} finally {
		await x.close();
	}
});
test("a normal registered turn cannot authorize discovery", async () => {
	const f = await fixture({ at: startTime });
	try {
		expect(f.store.read(f.service.discovery.grantsInTransaction)).toEqual([]);
		await expect(
			f.store.write((db) =>
				f.service.discovery.startInTransaction(db, handles, limit),
			),
		).rejects.toThrow("web_note_discovery_denied");
		expect(f.calls).toHaveLength(0);
	} finally {
		await f.close();
	}
});
test("revocation between claim and dispatch or before settlement never delivers a late note", async () => {
	for (const running of [false, true]) {
		const x = await setup(true);
		try {
			const first = await x.claim();
			if (running) {
				x.run();
				await waitFor(() => x.bounded.length === 1);
			}
			x.revoke();
			x.gate.resolve();
			if (!running) x.run();
			await waitFor(() => x.receipt()?.status === "complete");
			expect(x.receipt()).toMatchObject({ note: null });
			expect(x.state(first.receiptId)).toBeNull();
			expect(x.bounded.length).toBe(Number(running));
			expect(x.notices).toHaveLength(0);
			expect(x.calls).toHaveLength(0);
		} finally {
			x.gate.resolve();
			await x.close();
		}
	}
});
test("cancelled operation cannot be recreated and changed catalog text is not a replay", async () => {
	const x = await setup();
	try {
		await x.claim();
		const approved = x.entry.request;
		x.entry.request = "新しい題材";
		await expect(x.claim()).rejects.toThrow("web_note_discovery_denied");
		x.entry.request = approved;
		expect(await x.cancel()).toBe(true);
		expect(await x.cancel()).toBe(true);
		expect(x.receipt()).toMatchObject({ status: "complete", note: null });
		await expect(x.claim()).rejects.toThrow("web_note_start_conflict");
		expect(x.bounded).toHaveLength(0);
	} finally {
		await x.close();
	}
});

test("a cancellation which beats admission permanently fences that exact operation", async () => {
	const x = await setup();
	try {
		expect(x.receipt()).toBeNull();
		expect(await x.cancel()).toBe(true);
		await expect(x.claim()).rejects.toThrow("web_note_start_conflict");
		expect(x.receipt()).toMatchObject({ status: "complete", note: null });
		expect(x.bounded).toHaveLength(0);
	} finally {
		await x.close();
	}
});
