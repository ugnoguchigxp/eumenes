import { AsyncResource } from "node:async_hooks";
import { getLogger } from "../../../infrastructure/logger";
import { recordStage } from "../../../infrastructure/performance";
import { fail } from "./cloud-agent-shared";
import type { CodexRpc, ThreadChannel, ThreadHandler } from "./codex-transport";
import { emptyTotals, type CodexTotals } from "./codex-usage";

const log = getLogger("inference");
const MAX_IDLE_PER_IDENTITY = 2;
const MAX_THREADS = 32;
// One counter for all pools in this process. Compare only within the same log boot.
let nextThreadSlot = 0;
export const IDLE_MS = 10 * 60_000;
/** A thread's record file keeps the text of reverted turns, so no thread lives longer than this. */
export const MAX_AGE_MS = 30 * 60_000;

export type ThreadMode = "new" | "append" | "reset";
/** The last response in the host's message format, hashed before the thread is released. */
export type ThreadReply = { digest: string; awaitsMore: boolean };
export type ThreadLease = {
	threadId: string;
	mode: ThreadMode;
	/** Index (into the call's messages past the instructions) of the first message this turn has to send. */
	sendFrom: number;
	/** The thread's cumulative counters when the turn begins (zero for a new or reverted thread). */
	baseline: CodexTotals;
	channel: ThreadChannel;
	/** The turn's handler; the thread's notifications and failures go to it until the turn ends. */
	listen(handler: ThreadHandler): void;
	turnStarted(turnId: string): void;
	inputStarted(): void;
	/**
	 * If a combined choice cannot be continued, the host may prepare a reset only after accepting actual reply text.
	 */
	done(
		totals: CodexTotals | null,
		reply: ThreadReply | undefined,
		messages: readonly string[],
	): (() => void) | undefined;
	/** No turn was started: the thread is as it was leased. */
	untouched(): void;
	/** The turn was interrupted and ended: the thread stays, to be reverted before it is used again. */
	interrupted(): void;
	/** The thread can not be trusted: it is deleted. */
	discard(): Promise<void>;
};

type Continuation = {
	requestId: string;
	covered: string[];
	awaitsMore: boolean;
};

type DialogueUse = {
	stage: "intake" | "reply";
	scope: string;
	requestId: string;
};

type Entry = {
	id: string;
	slot: number;
	rpc: CodexRpc;
	identity: string;
	continuation?: Continuation;
	lastDialogue?: DialogueUse;
	/** Does not lease the entry or change its idle deadline. An acquiring caller joins this revert. */
	preparing?: Promise<void>;
	/** Message digests of the last completed turn on this thread, for cross-turn reset prefix affinity. */
	lastPrefix?: string[];
	busy: boolean;
	gone: boolean;
	/** Something was forgotten while the thread ran a turn: it is deleted when that turn ends. */
	doomed: boolean;
	created: number;
	firstTurnId: string | null;
	totals: CodexTotals;
	idleSince: number;
	timer?: ReturnType<typeof setTimeout>;
	channel?: ThreadChannel;
	handler: ThreadHandler | null;
};

/** One request may append when its input starts with exactly what the thread holds, including the answer. */
function continues(
	previous: Continuation,
	requestId: string | undefined,
	messages: readonly string[],
) {
	return (
		previous.requestId === requestId &&
		messages.length > previous.covered.length &&
		previous.covered.every((digest, i) => messages[i] === digest)
	);
}

/** Leading message digests shared by an idle thread's last turn and the incoming call. */
function sharedPrefixLen(
	previous: readonly string[] | undefined,
	messages: readonly string[],
): number {
	if (!previous?.length) return 0;
	const n = Math.min(previous.length, messages.length);
	let i = 0;
	while (i < n && previous[i] === messages[i]) i++;
	return i;
}

async function revert(entry: Entry) {
	if (entry.firstTurnId)
		await entry.rpc.request("thread/revert", {
			threadId: entry.id,
			beforeTurnId: entry.firstTurnId,
		});
	entry.firstTurnId = null;
	entry.continuation = undefined;
	entry.totals = emptyTotals;
}

/** Match before checking availability: a busy duplicate still makes the pair ambiguous. */
function availablePeer(
	entries: ReadonlySet<Entry>,
	stage: DialogueUse["stage"],
	owner: DialogueUse,
	rpc: CodexRpc,
	direct?: Entry,
) {
	const matches = [...entries].filter(
		(e) =>
			e.rpc === rpc &&
			e.lastDialogue?.stage === stage &&
			e.lastDialogue.scope === owner.scope &&
			e.lastDialogue.requestId === owner.requestId,
	);
	const peer = matches[0];
	if (
		!peer ||
		matches.length !== 1 ||
		peer.busy ||
		peer.doomed ||
		peer.preparing ||
		!peer.firstTurnId
	)
		return;
	if (direct) {
		// A combined choice has no continuation. Only the exact finished lease may prepare its reset.
		if (peer !== direct || peer.lastDialogue !== owner || peer.continuation)
			return;
	} else if (!peer.continuation || peer.continuation.awaitsMore) return;
	return peer;
}

/** Keep lease selection independent of the timing of a thread's revert. */
function selectThread(
	entries: ReadonlySet<Entry>,
	input: {
		rpc: CodexRpc;
		identity: string;
		messages: readonly string[];
		requestId?: string;
	},
) {
	const idle = [...entries].filter(
		(e) =>
			e.rpc === input.rpc &&
			e.identity === input.identity &&
			!e.busy &&
			!e.gone,
	);
	const candidates = idle
		.filter(
			(e): e is Entry & { continuation: Continuation } =>
				!!e.continuation &&
				continues(e.continuation, input.requestId, input.messages),
		)
		.sort(
			(a, b) => b.continuation.covered.length - a.continuation.covered.length,
		);
	// Equal matches leave the previous turn ambiguous.
	const following =
		candidates[1]?.continuation.covered.length ===
		candidates[0]?.continuation.covered.length
			? undefined
			: candidates[0];
	// A thread whose answer asked for something is left for the call that continues it, while there is room.
	// Prefer the idle thread whose last completed turn shares the longest message prefix with this call.
	const free = idle
		.filter((e) => !e.continuation?.awaitsMore)
		.sort(
			(a, b) =>
				sharedPrefixLen(b.lastPrefix, input.messages) -
					sharedPrefixLen(a.lastPrefix, input.messages) ||
				b.idleSince - a.idleSince,
		)[0];
	const reusable =
		following ??
		free ??
		(idle.length >= MAX_IDLE_PER_IDENTITY
			? idle.sort((a, b) => a.idleSince - b.idleSince)[0]
			: undefined);
	const mode: ThreadMode = following ? "append" : reusable ? "reset" : "new";
	return { following, reusable, mode };
}

function enforceLimits(
	entries: ReadonlySet<Entry>,
	entry: Entry,
	retire: (entry: Entry) => Promise<void>,
) {
	const idle = (e: Entry) => !e.busy && !e.gone;
	const oldest = (list: Entry[]) =>
		list.reduce((a, b) => (b.idleSince < a.idleSince ? b : a));
	const same = [...entries].filter(
		(e) => idle(e) && e.rpc === entry.rpc && e.identity === entry.identity,
	);
	if (same.length > MAX_IDLE_PER_IDENTITY) void retire(oldest(same));
	while (entries.size > MAX_THREADS) {
		const idles = [...entries].filter(idle);
		if (!idles.length) break;
		void retire(oldest(idles));
	}
}

/**
 * The durable threads of the app-servers. A thread keeps one head (the Codex text, the host's instructions and the
 * output schema), so its input prefix can be reused by the provider. A call either appends to a
 * thread whose content it continues, or has the thread reverted to its head and sends everything, or starts a new
 * thread. A thread runs one turn at a time.
 */
export function createCodexThreads(options: {
	idleMs?: number;
	maxAgeMs?: number;
	now?: () => number;
	/** A thread's deletion ended: its process may have none left. */
	onRetired?(): void;
	/** Record files of threads that could not be deleted through their process. */
	removeRecords(threadIds: readonly string[]): Promise<void>;
}) {
	const idleMs = options.idleMs ?? IDLE_MS;
	const maxAgeMs = options.maxAgeMs ?? MAX_AGE_MS;
	const now = options.now ?? Date.now;
	const entries = new Set<Entry>();
	const deleting = new Set<Promise<void>>();
	/** Deletions under way per process: it is not without threads until they end. */
	const leaving = new Map<CodexRpc, number>();

	function retire(entry: Entry): Promise<void> {
		if (entry.gone) return Promise.resolve();
		entry.gone = true;
		entries.delete(entry);
		clearTimeout(entry.timer);
		entry.channel?.detach();
		entry.handler = null;
		if (!entry.id) return Promise.resolve();
		const { id, rpc } = entry;
		leaving.set(rpc, (leaving.get(rpc) ?? 0) + 1);
		const remove = () =>
			rpc.alive
				? rpc.request("thread/delete", { threadId: id })
				: Promise.reject(fail("incomplete_turn"));
		const done = (
			entry.preparing ? entry.preparing.then(remove, remove) : remove()
		)
			.then(
				() => undefined,
				() => options.removeRecords([id]),
			)
			.catch(() => {})
			.finally(() => {
				deleting.delete(done);
				const left = leaving.get(rpc)! - 1;
				if (left) leaving.set(rpc, left);
				else leaving.delete(rpc);
				options.onRetired?.();
			});
		deleting.add(done);
		return done;
	}

	/** Revert only a completed peer of this exact request. The next lease must still
	 * select the same identity and rebuild its input from current evidence. */
	function preparePeer(
		stage: DialogueUse["stage"],
		owner: DialogueUse,
		rpc: CodexRpc,
		attemptId?: string,
		direct?: Entry,
	) {
		const peer = availablePeer(entries, stage, owner, rpc, direct);
		if (
			!peer ||
			now() - peer.idleSince >= idleMs ||
			now() - peer.created >= maxAgeMs
		)
			return;
		// Keep the intake's pairing with its final reply, never its answer.
		peer.continuation = undefined;
		if (stage === "reply") peer.lastDialogue = undefined;
		peer.preparing = revert(peer);
		void peer.preparing.catch(() => retire(peer));
		log.info(
			stage === "reply"
				? "inference.codex_reply_preparation"
				: "inference.codex_intake_preparation",
			{ attemptId, sdkThreadSlot: peer.slot },
		);
		return true;
	}
	function release(entry: Entry) {
		entry.busy = false;
		entry.handler = null;
		entry.idleSince = now();
		if (entry.doomed || entry.idleSince - entry.created >= maxAgeMs) {
			void retire(entry);
			return;
		}
		entry.timer = setTimeout(() => {
			if (!entry.busy) void retire(entry);
		}, idleMs);
		entry.timer.unref?.();
		enforceLimits(entries, entry, retire);
	}

	return {
		async acquire(input: {
			rpc: CodexRpc;
			dialogue?: DialogueUse;
			identity: string;
			messages: readonly string[];
			requestId?: string;
			/** `thread/start` parameters of a new thread. */
			start: Record<string, unknown>;
			attemptId?: string;
			connectionId?: string;
		}): Promise<ThreadLease> {
			const startedAt = performance.now();
			const { following, reusable, mode } = selectThread(entries, input);
			const entry: Entry = reusable ?? {
				id: "",
				slot: ++nextThreadSlot,
				rpc: input.rpc,
				identity: input.identity,
				busy: true,
				gone: false,
				doomed: false,
				created: now(),
				firstTurnId: null,
				totals: emptyTotals,
				idleSince: 0,
				handler: null,
			};
			const idleDuration = reusable
				? Math.max(0, now() - entry.idleSince)
				: undefined;
			let paired = false;
			const previous = entry.lastDialogue;
			const preparing = entry.preparing;
			entry.busy = true;
			clearTimeout(entry.timer);
			if (!reusable) entries.add(entry);
			const fields = {
				mode,
				...(input.attemptId ? { attemptId: input.attemptId } : {}),
				...(input.connectionId ? { connectionId: input.connectionId } : {}),
			};
			let outcome: "ok" | "error" = "error";
			try {
				if (mode === "new") {
					const started = (await input.rpc.request(
						"thread/start",
						input.start,
					)) as { thread?: { id?: string } };
					if (!started?.thread?.id) throw fail("codex_turn_failed");
					entry.id = started.thread.id;
					entry.channel = input.rpc.attach(entry.id, {
						notify: (method, params) => entry.handler?.notify(method, params),
						fail: (error) => entry.handler?.fail(error),
					});
				} else if (mode === "reset") {
					entry.lastDialogue = undefined;
					await (preparing ?? revert(entry));
					entry.preparing = undefined;
					if (preparing && (entry.gone || entry.doomed))
						throw fail("incomplete_turn");
				}
				outcome = "ok";
			} catch (error) {
				await retire(entry);
				throw error;
			} finally {
				recordStage(
					"inference",
					"codex_thread_ready",
					startedAt,
					outcome,
					fields,
				);
			}
			log.debug("inference.codex_thread", {
				...fields,
				sdkThreadSlot: entry.slot,
				sdkThreadIdleMs: idleDuration,
				...(preparing ? { outcome: "prepared" } : {}),
				count: entries.size,
			});
			return {
				threadId: entry.id,
				mode,
				sendFrom: following?.continuation.covered.length ?? 0,
				baseline: entry.totals,
				channel: entry.channel!,
				listen(handler) {
					// The shared process emits in its first caller's async context. Bind each
					// lease, including reused threads, to the current run for deltas and usage.
					entry.handler = {
						notify: AsyncResource.bind(handler.notify),
						fail: AsyncResource.bind(handler.fail),
					};
				},
				turnStarted(turnId) {
					entry.firstTurnId ??= turnId;
				},
				inputStarted() {
					const current = input.dialogue;
					if (!current || entry.gone || entry.doomed || !entry.busy) return;
					if (current.stage === "reply") {
						paired ||= !!preparePeer(
							"intake",
							current,
							entry.rpc,
							input.attemptId,
						);
					} else if (
						mode === "reset" &&
						previous?.stage === "intake" &&
						previous.scope === current.scope &&
						previous.requestId !== current.requestId
					)
						preparePeer("reply", previous, entry.rpc, input.attemptId);
				},
				done(totals, reply, messages) {
					if (entry.gone) return;
					entry.lastDialogue = input.dialogue;
					entry.lastPrefix = reply
						? [...messages, reply.digest]
						: [...messages];
					entry.continuation =
						input.requestId && reply
							? {
									requestId: input.requestId,
									covered: [...messages, reply.digest],
									awaitsMore: reply.awaitsMore,
								}
							: undefined;
					entry.totals = totals ?? entry.totals;
					release(entry);
					const completed = input.dialogue;
					if (!reply && !entry.gone && completed?.stage === "reply")
						return () => {
							preparePeer(
								"reply",
								completed,
								entry.rpc,
								input.attemptId,
								entry,
							);
						};
					if (
						paired &&
						!entry.gone &&
						input.dialogue?.stage === "reply" &&
						reply &&
						!reply.awaitsMore
					)
						preparePeer("reply", input.dialogue, entry.rpc, input.attemptId);
				},
				untouched() {
					if (!entry.gone) release(entry);
				},
				interrupted() {
					if (entry.gone) return;
					entry.lastDialogue = undefined;
					entry.lastPrefix = undefined;
					entry.continuation = undefined;
					release(entry);
				},
				discard: () => retire(entry),
			};
		},
		/**
		 * A forgotten reference may be in any thread: all of them are deleted, the ones running a turn when that
		 * turn ends (its call goes on; an attempt that stood on the forgotten reference is revoked by its owner).
		 */
		forget() {
			for (const entry of entries)
				if (entry.busy) entry.doomed = true;
				else void retire(entry);
		},
		/** Whether a process still has a thread. */
		has(rpc: CodexRpc) {
			if (leaving.has(rpc)) return true;
			for (const entry of entries) if (entry.rpc === rpc) return true;
			return false;
		},
		/** The threads of a process that ended; nothing can be asked of it any more. */
		drop(rpc: CodexRpc) {
			const ids: string[] = [];
			for (const entry of entries)
				if (entry.rpc === rpc) {
					if (entry.id) ids.push(entry.id);
					entry.gone = true;
					entries.delete(entry);
					clearTimeout(entry.timer);
					entry.handler = null;
				}
			return ids;
		},
		async close() {
			for (const entry of entries) {
				clearTimeout(entry.timer);
				entry.gone = true;
			}
			entries.clear();
			await Promise.allSettled(deleting);
		},
	};
}
export type CodexThreads = ReturnType<typeof createCodexThreads>;
