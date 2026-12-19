import { experienceFor } from "./curiosity-experience";
import type { Database } from "bun:sqlite";
import { decideDiscovery, type DiscoveryPlan } from "eumenes-agency/agenda";
import type { LlmPort } from "eumenes-agency";
import {
	readInitiativeControl,
	discoveryJournal,
	saveDiscoveryInTransaction,
	forgetDiscoveryInTransaction,
	discoveryReceipts,
} from "../../domains/dialogue";
import {
	actionRun,
	pauseThoughtInTransaction,
	pendingActions,
	reserveThoughtInTransaction,
} from "../../domains/goals";
import { PRINCIPAL } from "../../domains/memory/contracts";
import type { Settings } from "../../domains/settings";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { initiativeLimits } from "./goal-budget";
import type { PendingAgencyCalls } from "./llm-port";
import type { BackgroundAdoption } from "./background-adoption";
import type { CuriosityDrive } from "./host-types";
import { curiosityHold, type CuriosityAvailability } from "./curiosity-input";
import {
	createDiscoveryChecks,
	pendingChecks,
	type DiscoveryCheckPorts,
	type PublicResearchOwner,
} from "./curiosity-checks";
import {
	discoveryInput,
	readKnowledge,
	rememberDiscovery,
	type GraphEngine,
	type Knowledge,
} from "./curiosity-knowledge";
import { fingerprint, shortRef, type Materials } from "./curiosity-material";

export type DrivePorts = {
	store: Pick<SqliteStore, "readSnapshot" | "write" | "onCommit">;
	now(): number;
	llm: LlmPort;
	beginAdoption?: () => BackgroundAdoption;
	llmFor?: (pending: PendingAgencyCalls) => LlmPort;
	idle: DiscoveryCheckPorts["idle"];
	settings(db: Database): Settings["agency"];
	available(
		db: Database,
	): Pick<CuriosityAvailability, "work" | "conversations" | "resources">;
	materials(db: Database, at: number): Materials | null;
	subscribe(listener: () => void): () => void;
	publicOwner?: PublicResearchOwner;
	observe?(proposal: DiscoveryPlan): void;
	experienceAllowed?(db: Database): boolean;
};
function options(agency: Settings["agency"]) {
	const s = agency.initiative,
		limits = initiativeLimits(agency);
	if (
		!s ||
		s.curiosity === "off" ||
		!limits?.timeZone ||
		!limits.maxConcurrent ||
		!limits.dailyLimit
	)
		return null;
	return {
		experience: s.experience,
		share:
			(s.curiosity === "share" || s.curiosity === "external") &&
			s.automaticReports,
		external: s.curiosity === "external",
		version: fingerprint([s, agency.actions]),
		read: ["local", "external", "share"].includes(s.curiosity),
		record: s.curiosity !== "observe",
		limits,
	};
}

function shareableJudgment(
	db: Database,
	state: Knowledge,
	conversationId: string,
	now: () => number,
) {
	const valid = new Map(
		state.observations
			.filter((o) => o.conversationIds.includes(conversationId))
			.map((o) => [o.ref, o]),
	);
	if (!valid.size) return null;
	for (const opportunity of state.journal.opportunities.toReversed()) {
		if (opportunity.delivered || opportunity.control !== state.sharing)
			continue;
		const { id, whyNow } = opportunity;
		const match = state.questions.find((q) => q.id === id);
		const n = state.graph.nodes.find((n) => n.id === id);
		if (!match || n?.status !== "settled") continue;
		if (match.interest) {
			const deny = readInitiativeControl(db, now(), {
				conversationId,
				interestId: match.interest.id,
			});
			if (deny.speech || deny.experience) continue;
		}
		const proofs = (state.journal.proofs ?? []).filter(
			(p) => p.question === id && n.evidence.some((c) => c.proof === p.proof),
		);
		if (
			!proofs.length ||
			n.evidence.some((c) => !proofs.some((p) => p.proof === c.proof))
		)
			continue;
		const inputs = [
			...new Set([
				...match.proposal.basis.map((b) => b.id),
				...proofs.flatMap((p) => p.inputs),
				...(opportunity.inputs ?? []),
			]),
		];
		if (!inputs.length || inputs.some((id) => !valid.has(id))) continue;
		const refs = [
			...new Set(inputs.flatMap((id) => valid.get(id)!.memoryRefs ?? [])),
		];
		const fact = {
			target: n.target,
			status: n.status,
			answers: n.answers,
			basis: n.basis,
			sources: n.evidence.map((c) => {
				const citations = state.observations.find(
					(o) => o.origin === "check" && o.version === c.proof,
				)?.citations;
				return citations ? { ...c.source, citations } : c.source;
			}),
			needed: match.needed,
			whyNow,
		};
		const text = JSON.stringify({ facts: [fact] });
		if (text.length > 8192) continue;
		return {
			id,
			text,
			refs,
			version: fingerprint([
				id,
				text,
				refs,
				inputs,
				opportunity.control,
				proofs,
			]),
		};
	}
	return null;
}

function discoveryReaders(
	p: DrivePorts,
	config: (db: Database) => ReturnType<typeof options>,
	snapshot: (db: Database, conversationId?: string) => Knowledge | null,
	ready: () => boolean,
): Omit<CuriosityDrive, "connect"> {
	const { store, now } = p;
	function findingInTransaction(db: Database, conversationId: string) {
		if (!ready() || !conversationId || !config(db)?.share) return null;
		try {
			const ref = readInitiativeControl(db, now(), { conversationId });
			if (ref.speech || ref.experience) return null;
			const state = snapshot(db);
			return state && !state.expired.length
				? shareableJudgment(db, state, conversationId, now)
				: null;
		} catch {
			return null;
		}
	}
	function judgment(conversationId: string) {
		if (!ready()) return null;
		try {
			return store.readSnapshot(
				(db) => findingInTransaction(db, conversationId)?.text ?? null,
			);
		} catch {
			return null;
		}
	}
	return {
		judgment,
		findingInTransaction,
		sharingRevision(db) {
			return config(db)?.share ? discoveryJournal(db).revision : 0;
		},
		consumeInTransaction(db, conversationId, version) {
			const current = findingInTransaction(db, conversationId);
			if (!current || current.version !== version) return false;
			const journal = discoveryJournal(db);
			const opportunity = journal.opportunities.find(
				(o) => o.id === current.id && !o.delivered,
			);
			if (!opportunity) return false;
			opportunity.delivered = true;
			saveDiscoveryInTransaction(db, journal);
			return true;
		},
		experienceInTransaction(db, id, words) {
			if (!id || !config(db)?.experience || p.experienceAllowed?.(db) === false)
				return null;
			try {
				const state = snapshot(db, id);
				return state ? experienceFor(db, id, words, state, now()) : null;
			} catch {
				return null;
			}
		},
	};
}
/** Background investigation waits for idle. A foreground reply can recall
 * saved experience without starting investigation. */
export function createDiscoveryDrive(p: DrivePorts): CuriosityDrive {
	let engine: GraphEngine | undefined;
	const inFlight = new Set<string>();
	const { store, idle, now } = p;
	const config = (db: Database) => options(p.settings(db));
	function snapshot(db: Database, conversationId?: string) {
		const at = now(),
			flags = config(db);
		if (
			(!engine && !conversationId) ||
			!flags ||
			readInitiativeControl(
				db,
				at,
				conversationId ? { conversationId } : undefined,
			).experience
		)
			return null;
		const data = p.materials(db, at);
		if (!data) return null;
		// The first reply may precede the first idle interval. Load just the
		// graph code here without making the background worker ready.
		const graph: GraphEngine =
			engine ?? import.meta.require("eumenes-curiosity/graph");
		return readKnowledge(db, graph, data, at, flags);
	}
	return {
		...discoveryReaders(p, config, snapshot, () => !!engine),
		connect(attention) {
			let stopped = false,
				dirty = false,
				listener: (() => void) | undefined;
			let running: Promise<unknown> | undefined,
				controller: AbortController | undefined;
			let worker: ReturnType<typeof createDiscoveryChecks> | undefined;
			let timer: ReturnType<typeof setTimeout> | undefined;
			let due = Infinity;
			const arm = (at: number | null) => {
				if (stopped || at === null || at <= now() || at >= due) return;
				if (timer) clearTimeout(timer);
				due = at;
				timer = setTimeout(
					() => {
						due = Infinity;
						timer = undefined;
						wake();
					},
					Math.min(2147483647, Math.max(1, at - now())),
				);
				timer.unref?.();
			};
			function wake() {
				if (stopped) return;
				if (running) {
					dirty = true;
					return;
				}
				listener?.();
			}
			function availability(db: Database): CuriosityAvailability | null {
				const flags = config(db);
				if (!flags) return null;
				const permission = readInitiativeControl(db, now());
				arm(permission.nextAt);
				const free = attention();
				if (permission.experience || free !== "clear") return null;
				const status = p.available(db);
				const self = discoveryReceipts(db).filter((r) =>
					["reserved", "sent", "accepted"].includes(r.phase),
				).length;
				return {
					...status,
					idleId: fingerprint([
						flags.version,
						permission.version,
						idle.generation(),
					]),
					enabled: true,
					stopped: false,
					resources:
						pendingActions(db, PRINCIPAL) > self
							? "reserved"
							: status.resources,
				};
			}
			function inspect(db: Database) {
				if (stopped || idle.until() !== null || curiosityHold(availability(db)))
					return null;
				const flags = config(db)!;
				const data = p.materials(db, now());
				if (!engine || !data) return null;
				arm(data.nextAt);
				const state = readKnowledge(db, engine, data, now(), flags);
				arm(state?.nextAt ?? null);
				return state ? { state, flags } : null;
			}
			function checks(module: GraphEngine) {
				return (worker ??= createDiscoveryChecks({
					engine: module,
					store,
					idle,
					now,
					inFlight,
					availability,
					knowledge: snapshot,
					allowed: (db) => !!config(db)?.read,
					limits: (db) => config(db)?.limits ?? null,
					...(p.publicOwner && { publicOwner: p.publicOwner }),
				}));
			}
			function current(db: Database, before: Knowledge, signal: AbortSignal) {
				signal.throwIfAborted();
				const live = inspect(db);
				return live &&
					live.state.stamp === before.stamp &&
					!live.state.expired.length
					? live
					: null;
			}
			async function advance(signal: AbortSignal) {
				if (stopped) return;
				if (store.readSnapshot((db) => pendingChecks(db).length > 0)) {
					const module = (engine ??= await import("eumenes-curiosity/graph"));
					await checks(module).reconcile(signal, arm);
				}
				const until = idle.until();
				if (until !== null) {
					arm(until);
					return;
				}
				if (store.readSnapshot((db) => curiosityHold(availability(db)))) return;
				const module = (engine ??= await import("eumenes-curiosity/graph"));
				signal.throwIfAborted();
				const ready = store.readSnapshot(inspect);
				if (!ready) return;
				const { state, flags } = ready;
				if (state.expired.length) {
					if (flags.record)
						await store.write((db) => {
							const live = inspect(db);
							if (live && live.state.stamp === state.stamp)
								forgetDiscoveryInTransaction(
									db,
									new Set(live.state.expired),
									undefined,
									p.publicOwner?.retireInTransaction,
								);
						});
					return;
				}
				const fresh = state.context.observations.filter((o) => o.fresh);
				const outstanding = store.readSnapshot(
					(db) => pendingChecks(db).length > 0,
				);
				if (outstanding) return flags.read ? checks(module).step() : undefined;
				if (fresh.length) {
					const runKey = shortRef("discovery", [
						flags.record,
						fresh.map((o) => o.ref).sort(),
					]);
					// A batch starts exactly once even if a notification or the host is replayed.
					// A failed or ambiguous inference is not an instruction to retry.
					const old = store.readSnapshot((db) =>
						actionRun(db, PRINCIPAL, runKey),
					);
					if (old && old.pausedAt === null)
						return flags.read ? checks(module).step() : undefined;
					const slot = await store.write((db) => {
						if (!current(db, state, signal)) return null;
						const prior = actionRun(db, PRINCIPAL, runKey);
						if (prior && prior.pausedAt === null) return null;
						return reserveThoughtInTransaction(
							db,
							PRINCIPAL,
							runKey,
							flags.limits,
							now(),
						);
					});
					if (!slot || slot.deadline <= now()) return;
					const timed = AbortSignal.any([
						signal,
						AbortSignal.timeout(
							Math.min(90000, Math.max(1, slot.deadline - now())),
						),
					]);
					const generation = idle.generation();
					const adoption =
						p.beginAdoption && p.llmFor ? p.beginAdoption() : undefined;
					const discoveryLlm =
						adoption && p.llmFor ? p.llmFor(adoption) : p.llm;
					const decided = await idle
						.duringTurn(timed, async (turn) => {
							const input = await discoveryInput(state, turn);
							if (!store.readSnapshot((db) => current(db, state, turn))) return;
							const plan = await decideDiscovery(discoveryLlm, input, turn);
							if (!plan || turn.aborted || now() >= slot.deadline) return;
							if (!flags.record) {
								if (store.readSnapshot((db) => current(db, state, turn)))
									p.observe?.(plan);
								return;
							}
							const saved = await store.write((db) => {
								const live = current(db, state, turn);
								if (!live || now() >= slot.deadline) return;
								if (adoption && !adoption.acceptInTransaction(db)) return;
								return rememberDiscovery(
									db,
									module,
									live.state,
									plan,
									now(),
									flags.experience,
								);
							});
							if (saved) adoption?.markCommitted();
							return saved;
						})
						.catch(async (error: unknown) => {
							if (
								!stopped &&
								(idle.generation() !== generation ||
									(signal.aborted && attention() === "foreground"))
							) {
								await store.write((db) =>
									pauseThoughtInTransaction(
										db,
										PRINCIPAL,
										runKey,
										slot.thoughts,
										now(),
									),
								);
							}
							throw error;
						})
						.finally(() => {
							if (adoption && adoption.count() > 0)
								void adoption.discardAll(store);
						});
					if (!decided) return;
					if (!flags.read) return { status: "recorded", id: decided.id };
				}
				return flags.read ? checks(module).step() : undefined;
			}
			function interrupt() {
				controller?.abort();
				worker?.interrupt();
			}
			return {
				subscribe(fn) {
					listener = fn;
					const remove = store.onCommit(wake),
						off = p.subscribe(() => {
							if (idle.until() !== null) {
								interrupt();
								arm(idle.until());
							} else wake();
						});
					return () => {
						remove();
						off();
						listener = undefined;
					};
				},
				step() {
					if (stopped) return Promise.resolve();
					if (running) return running;
					controller = new AbortController();
					running = advance(controller.signal).finally(() => {
						running = undefined;
						controller = undefined;
						if (dirty && !stopped) {
							dirty = false;
							queueMicrotask(wake);
						}
					});
					return running;
				},
				interrupt,
				close() {
					stopped = true;
					listener = undefined;
					if (timer) clearTimeout(timer);
					interrupt();
					worker?.close();
				},
			};
		},
	};
}
