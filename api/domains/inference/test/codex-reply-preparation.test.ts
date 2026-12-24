import { expect, test } from "bun:test";
import {
	createCodexThreads,
	type ThreadLease,
} from "../adapters/codex-threads";
import type { CodexRpc } from "../adapters/codex-transport";
import { emptyTotals } from "../adapters/codex-usage";

// Keep the requested revert open so a concurrent lease, discard or expiry can meet it.
async function pair(
	options: {
		holdIntake?: boolean;
		idleMs?: number;
		awaitsMore?: boolean;
		otherRequest?: boolean;
		duplicate?: boolean;
		busy?: boolean;
	} = {},
) {
	const events: string[] = [];
	const prepared = Promise.withResolvers<void>();
	let count = 0,
		now = 0;
	const rpc: CodexRpc = {
		alive: true,
		attach: () => ({ beginTurn() {}, detach() {} }),
		async request(method, params) {
			if (method === "thread/start") return { thread: { id: String(++count) } };
			const id = (params as { threadId: string }).threadId;
			events.push(method + " " + id);
			if (method === "thread/revert" && id === (options.holdIntake ? "1" : "2"))
				await prepared.promise;
			return {};
		},
	};
	const threads = createCodexThreads({
		now: () => now,
		idleMs: options.idleMs ?? 10000,
		removeRecords: async () => {},
	});
	const acquire = (
		stage: "intake" | "reply",
		requestId: string,
		scope = "session",
		identity: string = stage,
	) =>
		threads.acquire({
			rpc,
			requestId,
			identity,
			dialogue: { stage, requestId, scope },
			messages: ["message"],
			start: {},
		});
	function finish(lease: ThreadLease) {
		lease.turnStarted("first");
		lease.done(
			{ ...emptyTotals, input: 100 },
			{ digest: "answer", awaitsMore: options.awaitsMore ?? false },
			["message"],
		);
	}
	const held = options.holdIntake ? "intake" : "reply";
	if (!options.holdIntake) finish(await acquire("intake", "prior"));
	const lease = await acquire(held, options.otherRequest ? "older" : "prior");
	if (!options.busy) finish(lease);
	if (options.duplicate)
		finish(await acquire(held, "prior", "session", "other format"));
	return {
		acquire,
		threads,
		events,
		prepared,
		expire() {
			now += 10001;
		},
	};
}

test.each(["forget", "expired", "reused", "duplicate"])(
	"a confirmed direct reply cannot reset a changed lease after %s",
	async (reason) => {
		const { threads, acquire, events, prepared, expire } = await pair({
			holdIntake: true,
		});
		try {
			const first = await acquire("reply", "direct");
			first.turnStarted("first");
			const prepare = first.done(emptyTotals, undefined, ["prompt"]);
			expect(prepare).toBeFunction();
			if (reason === "forget") threads.forget();
			if (reason === "expired") expire();
			if (reason === "reused") {
				const next = await acquire("reply", "direct");
				expect(next.mode).toBe("reset");
				next.turnStarted("second");
				next.done(emptyTotals, undefined, ["prompt"]);
			}
			if (reason === "duplicate") {
				const other = await acquire(
					"reply",
					"direct",
					"session",
					"other format",
				);
				other.turnStarted("second");
				other.done(emptyTotals, undefined, ["prompt"]);
			}
			const before = [...events];
			prepare?.();
			expect(events).toEqual(before);
		} finally {
			prepared.resolve();
			await threads.close();
		}
	},
);

test("the next intake overlaps one revert, with no early generation, no lease reservation and no carried history", async () => {
	const { threads, acquire, events, prepared } = await pair();
	try {
		const intake = await acquire("intake", "next");
		expect(events).toEqual(["thread/revert 1"]);
		intake.turnStarted("next");
		expect(events).toEqual(["thread/revert 1"]);
		intake.inputStarted();
		expect(events).toEqual(["thread/revert 1", "thread/revert 2"]);
		const pending = acquire("reply", "next");
		const overlapping = await acquire("reply", "another");
		expect(overlapping.mode).toBe("new");
		expect(overlapping.threadId).not.toBe("2");
		prepared.resolve();
		const reply = await pending;
		expect(reply.threadId).toBe("2");
		expect(reply.mode).toBe("reset");
		expect(reply.sendFrom).toBe(0);
		expect(reply.baseline).toEqual(emptyTotals);
		expect(events).toEqual(["thread/revert 1", "thread/revert 2"]);
	} finally {
		prepared.resolve();
		await threads.close();
	}
});

test.each([
	"busy",
	"tool",
	"ambiguous",
	"another request",
	"another scope",
	"same request",
	"expired",
	"no input notification",
	"another intake format",
])("skips reply preparation for %s", async (reason) => {
	const { acquire, threads, events, expire, prepared } = await pair({
		awaitsMore: reason === "tool",
		otherRequest: reason === "another request",
		duplicate: reason === "ambiguous",
		busy: reason === "busy",
	});
	try {
		if (reason === "expired") expire();
		const intake = await acquire(
			"intake",
			reason === "same request" ? "prior" : "next",
			reason === "another scope" ? "changed" : "session",
			reason === "another intake format" ? "changed" : "intake",
		);
		intake.turnStarted("next");
		if (reason !== "no input notification") intake.inputStarted();
		expect(events).not.toContain("thread/revert 2");
	} finally {
		prepared.resolve();
		await threads.close();
	}
});

test("a prepared reply does not bypass the normal identity check; forgetting deletes it even if never used", async () => {
	const { threads, acquire, events, prepared } = await pair();
	try {
		const intake = await acquire("intake", "next");
		intake.turnStarted("second");
		intake.inputStarted();
		intake.interrupted();
		const different = await acquire(
			"reply",
			"next",
			"session",
			"changed schema",
		);
		expect(different.mode).toBe("new");
		expect(different.threadId).not.toBe("2");
		threads.forget();
		expect(events).not.toContain("thread/delete 2");
		prepared.resolve();
		await threads.close();
		expect(events.filter((x) => x.endsWith(" 2"))).toEqual([
			"thread/revert 2",
			"thread/delete 2",
		]);
	} finally {
		prepared.resolve();
		await threads.close();
	}
});

test.each(["forget", "failed revert"])(
	"never sends on the prepared thread after %s while the reply is joining",
	async (reason) => {
		const { threads, acquire, events, prepared } = await pair();
		try {
			const intake = await acquire("intake", "next");
			intake.turnStarted("second");
			intake.inputStarted();
			const pending = acquire("reply", "next");
			if (reason === "forget") {
				threads.forget();
				prepared.resolve();
			} else prepared.reject(new Error("failed revert"));
			await expect(pending).rejects.toThrow();
			const replacement = await acquire("reply", "other");
			expect(replacement.mode).toBe("new");
			expect(replacement.threadId).not.toBe("2");
			await threads.close();
			expect(events.filter((x) => x.endsWith(" 2"))).toEqual([
				"thread/revert 2",
				"thread/delete 2",
			]);
		} finally {
			prepared.resolve();
			await threads.close();
		}
	},
);

test("reply input prepares its completed intake once and a fresh intake waits for that revert", async () => {
	const { acquire, threads, events, prepared } = await pair({
		holdIntake: true,
	});
	try {
		const reply = await acquire("reply", "prior");
		reply.turnStarted("answer");
		expect(events).toEqual([]);
		reply.inputStarted();
		reply.inputStarted();
		expect(events).toEqual(["thread/revert 1"]);
		const pending = acquire("intake", "next");
		const overlap = await acquire("intake", "another");
		expect(overlap.mode).toBe("new");
		prepared.resolve();
		const next = await pending;
		expect(next.threadId).toBe("1");
		expect(next.mode).toBe("reset");
		expect(next.sendFrom).toBe(0);
		expect(next.baseline).toEqual(emptyTotals);
		expect(events).toEqual(["thread/revert 1"]);
	} finally {
		prepared.resolve();
		await threads.close();
	}
});

test.each([
	"busy",
	"tool",
	"ambiguous",
	"another request",
	"another scope",
	"expired",
	"interrupted",
	"forget",
	"no input notification",
])("skips intake preparation for %s", async (reason) => {
	const { acquire, threads, events, prepared, expire } = await pair({
		holdIntake: true,
		awaitsMore: reason === "tool",
		otherRequest: reason === "another request",
		duplicate: reason === "ambiguous",
		busy: reason === "busy",
	});
	try {
		const reply = await acquire(
			"reply",
			"prior",
			reason === "another scope" ? "changed" : "session",
		);
		reply.turnStarted("answer");
		if (reason === "expired") expire();
		if (reason === "interrupted") reply.interrupted();
		if (reason === "forget") threads.forget();
		if (reason !== "no input notification") reply.inputStarted();
		expect(events).not.toContain("thread/revert 1");
	} finally {
		prepared.resolve();
		await threads.close();
	}
});

test.each(["forget", "failed revert"])(
	"a new intake never sees the old decision after %s while joining",
	async (reason) => {
		const { acquire, threads, events, prepared } = await pair({
			holdIntake: true,
		});
		try {
			const reply = await acquire("reply", "prior");
			reply.turnStarted("answer");
			reply.inputStarted();
			reply.interrupted();
			const pending = acquire("intake", "next");
			if (reason === "forget") {
				threads.forget();
				prepared.resolve();
			} else prepared.reject(new Error("failed revert"));
			await expect(pending).rejects.toThrow();
			const replacement = await acquire("intake", "other");
			expect(replacement.mode).toBe("new");
			expect(replacement.threadId).not.toBe("1");
			await threads.close();
			expect(events.filter((x) => x.endsWith(" 1"))).toEqual([
				"thread/revert 1",
				"thread/delete 1",
			]);
		} finally {
			prepared.resolve();
			await threads.close();
		}
	},
);

test("an unused intake expires on its own deadline, including when its revert is outstanding", async () => {
	const { acquire, threads, events, prepared } = await pair({
		holdIntake: true,
		idleMs: 30,
	});
	try {
		const reply = await acquire("reply", "prior");
		reply.turnStarted("answer");
		reply.inputStarted();
		expect(events).toEqual(["thread/revert 1"]);
		await Bun.sleep(60);
		expect(events).not.toContain("thread/delete 1");
		const next = acquire("intake", "next");
		prepared.resolve();
		expect((await next).mode).toBe("new");
		await threads.close();
		expect(events.filter((x) => x.endsWith(" 1"))).toEqual([
			"thread/revert 1",
			"thread/delete 1",
		]);
	} finally {
		prepared.resolve();
		await threads.close();
	}
});
