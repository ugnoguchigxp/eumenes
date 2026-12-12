import type { Database } from "bun:sqlite";
import { sha256Hex, canonicalJson } from "../../../infrastructure/digest";
import {
	requirementValueSchema,
	type CollaborationFact,
	type CollaborationState,
	type VerifiedEdit,
	type CompletionRequest,
	type StateHostContext,
} from "../contracts/collaboration-state";
import type { WorkInspection } from "../../tool-runtime";
import type { DialogueDeps } from "./context";
import type { TurnInput, TurnOutput } from "./specialist-turn";
import type { SpecialistAction } from "./specialist-action";
import { collaborationState } from "../repository/collaboration-state";
import { specialistMessageSource } from "./specialist-source";
import { StaleTurn } from "./specialist-invoke";

// Private concurrency token. The evidence contract for other owners remains unchanged.
export type BoundEdit = VerifiedEdit & { stateRevision: number };

type Inspection = ReturnType<WorkInspection["inspect"]>;
type Edit = Extract<SpecialistAction, { kind: "invoke" }>;
const required = (fact: CollaborationFact) =>
	fact.kind === "condition" && fact.status === "confirmed";
const canonical = (value: unknown) =>
	canonicalJson(value, { omitUndefined: true, keyOrder: "codeUnit" });

// A condition can be replaced only from a new user source, never by
// restating its old source on the next iteration of the same edit.
export function revisesWithoutSource(
	facts: CollaborationFact[],
	change: {
		upserts: CollaborationFact[];
		removals: { id: string; sourceRefs: string[] }[];
	},
	requestRef: string,
) {
	const existing = new Map(facts.filter(required).map((f) => [f.id, f]));
	const lacksSource = (id: string, refs: string[]) => {
		const old = existing.get(id);
		return (
			!!old &&
			(!refs.includes(requestRef) || old.sourceRefs.includes(requestRef))
		);
	};
	return (
		change.removals.some((f) => lacksSource(f.id, f.sourceRefs)) ||
		change.upserts.some((f) => {
			const old = existing.get(f.id);
			if (
				old &&
				lacksSource(f.id, f.sourceRefs) &&
				canonical(f) !== canonical(old)
			)
				return true;
			return (
				f.status === "confirmed" &&
				f.supersedes.some((id) => lacksSource(id, f.sourceRefs))
			);
		})
	);
}

function userSources(host: StateHostContext) {
	return new Set(
		host.sources.filter((s) => s.active && s.kind === "user").map((s) => s.ref),
	);
}

export function orderedRequirements(
	facts: CollaborationFact[],
	host: StateHostContext,
) {
	const active = userSources(host);
	const items = facts.filter(required);
	const seen = new Set<string>();
	const result = [];
	for (const fact of items) {
		const parsed = requirementValueSchema.safeParse(fact.value);
		if (
			!parsed.success ||
			!fact.sourceRefs.length ||
			!fact.sourceRefs.every((s) => active.has(s)) ||
			seen.has(fact.id)
		)
			return null;
		seen.add(fact.id);
		result.push({ id: fact.id, sourceRefs: fact.sourceRefs, ...parsed.data });
	}
	// Topological order also detects missing and cyclic dependencies.
	const ordered: typeof result = [];
	const ready = new Set<string>();
	while (ordered.length < result.length) {
		const next = result.find(
			(r) => !ready.has(r.id) && r.dependsOn.every((id) => ready.has(id)),
		);
		if (!next) return null;
		ready.add(next.id);
		ordered.push(next);
	}
	return ordered;
}

export function resolveRequirements(
	facts: CollaborationFact[],
	host: StateHostContext,
	requestRef: string,
) {
	const ordered = orderedRequirements(facts, host);
	return ordered?.some((r) => r.sourceRefs.includes(requestRef))
		? ordered
		: null;
}

type Requirements = NonNullable<ReturnType<typeof resolveRequirements>>;
export function verifyEvidence(
	requirements: Requirements,
	measurement: Inspection,
	request?: CompletionRequest,
) {
	const evidence = new Map<string, Inspection["checks"][number] | null>();
	for (const check of measurement.checks)
		evidence.set(check.id, evidence.has(check.id) ? null : check);
	const checks: VerifiedEdit["checks"] = [];
	const passed = new Set<string>();
	for (const { id, sourceRefs, dependsOn } of requirements) {
		const found = evidence.get(id);
		const satisfied = dependsOn.every((dep) => passed.has(dep));
		if (found && satisfied) {
			if (found.status === "met") passed.add(id);
			checks.push({ ...found, sourceRefs });
		} else
			checks.push({
				id,
				sourceRefs,
				status: "unverified",
				reason: satisfied ? "missing_evidence" : "dependency_pending",
			});
	}
	const met =
		measurement.integrity === "met" &&
		checks.length > 0 &&
		measurement.checks.length === checks.length &&
		passed.size === checks.length;
	const complete =
		met &&
		request?.intent === "complete" &&
		checks.every(
			(c) =>
				c.sourceRefs.length &&
				c.sourceRefs.every((s) => request.reviewed.includes(s)),
		);
	return { checks, complete, met };
}

function read(deps: DialogueDeps, tx: Database, input: TurnInput) {
	return deps
		.specialist!.documentOf(input.adapterRef)
		?.readInTransaction(tx, input.workRef);
}
export function editCurrent(
	deps: DialogueDeps,
	tx: Database,
	input: TurnInput,
	proof: BoundEdit,
) {
	const doc = read(deps, tx, input);
	const row = collaborationState(tx, input.sessionId);
	if (
		proof.sessionId !== input.sessionId ||
		proof.epoch !== input.epoch ||
		proof.work.ref !== input.workRef ||
		!doc ||
		proof.work.revision !== doc.revision ||
		proof.work.digest !== sha256Hex(doc.text) ||
		!row ||
		row.source_revision !== proof.sourceRevision ||
		JSON.parse(row.body)?.revision !== proof.stateRevision ||
		doc.inspection?.bindingRevisionId !== input.set.bindingRevisionId ||
		doc.inspection.documentRef !== input.set.agent.document?.ref
	)
		return false;
	const refs = new Set([
		proof.requestRef,
		...proof.checks.flatMap((c) => c.sourceRefs),
	]);
	return [...refs].every((ref) => {
		const id = ref.slice(0, ref.lastIndexOf(":"));
		const source = specialistMessageSource(deps, tx, input.conversationId, id);
		return source && ref === id + ":" + source.digest;
	});
}

/** Per-turn control only. The collaboration snapshot and owner document remain authoritative. */
export class EditVerification {
	private proof?: BoundEdit;
	private initialText?: string;
	private requirements: Requirements = [];
	private sources = new Set<string>();
	private summary = "";
	private met = false;
	private unmet = false;
	private attempted = new Set<string>();
	private lastFeedback?: string;
	private blocked = false;
	private invalidUpdate = false;
	constructor(
		private deps: DialogueDeps,
		private input: TurnInput,
	) {}
	get active() {
		return !!this.proof;
	}
	assertCurrent(tx: Database) {
		if (this.proof && !editCurrent(this.deps, tx, this.input, this.proof))
			throw new StaleTurn("work_revision_conflict");
	}
	bind(
		tx: Database,
		host: StateHostContext,
		state: CollaborationState,
		requestRef: string,
		invalid: boolean,
	) {
		const doc = read(this.deps, tx, this.input);
		if (!doc || (!this.proof && doc.revision !== this.input.verifiedRevision))
			throw new StaleTurn("work_revision_conflict");
		this.initialText ??= doc.text;
		this.invalidUpdate = invalid;
		this.sources = userSources(host);
		this.requirements =
			resolveRequirements(state.facts, host, requestRef) ?? [];
		this.proof = {
			sessionId: host.sessionId,
			epoch: host.epoch,
			requestRef,
			sourceRevision: host.sourceRevision,
			stateRevision: state.revision,
			work: host.work,
			checks: this.requirements.map(({ id, sourceRefs }) => ({
				id,
				sourceRefs,
				status: "unverified",
				reason: "pending",
			})),
			complete: false,
		};
		this.met = this.unmet = false;
		this.summary = "";
		this.assertCurrent(tx);
	}
	private inspect(
		request?: CompletionRequest,
		operation?: Edit,
		revision?: number,
	) {
		const { deps, input, proof } = this;
		if (!proof) throw new Error("verification_unbound");
		const document = deps.store.read((tx) => {
			const doc = read(deps, tx, input);
			if (!doc?.inspection) throw new StaleTurn("work_missing");
			if (revision !== undefined) {
				if (revision !== doc.revision || revision <= proof.work.revision)
					throw new StaleTurn("work_revision_conflict");
				proof.work = { ...proof.work, revision, digest: sha256Hex(doc.text) };
				// Invalidate *before* measuring so an interrupted measurement cannot
				// attach the previous revision's result to this revision.
				proof.checks = proof.checks.map(({ id, sourceRefs }) => ({
					id,
					sourceRefs,
					status: "unverified",
					reason: "pending",
				}));
				this.summary = "";
				proof.complete = this.met = this.unmet = false;
			}
			this.assertCurrent(tx);
			return doc;
		});
		const missing: Inspection = {
			integrity: "unverified",
			allowed: false,
			summary: "依頼の条件と出典を確認できません",
			checks: [],
		};
		const start = performance.now();
		const result = this.requirements.length
			? document.inspection!.inspect({
					requirements: this.requirements.map((r) => ({
						...r,
						fromCurrentRequest: r.sourceRefs.includes(proof.requestRef),
					})),
					initialText: this.initialText!,
					deadline: input.deadline,
					...(operation
						? {
								operation: {
									tool: operation.tool,
									arguments: operation.arguments,
								},
							}
						: {}),
				})
			: missing;
		const elapsedMs = performance.now() - start;
		if (Date.now() >= input.deadline)
			throw new Error("specialist_turn_timeout");
		const { checks, met, complete } = verifyEvidence(
			this.requirements,
			result,
			request?.reviewed.every((ref) => this.sources.has(ref))
				? request
				: undefined,
		);
		proof.checks = checks;
		proof.complete = complete && !this.invalidUpdate;
		this.summary = result.summary;
		this.met = met;
		this.unmet =
			result.integrity === "unmet" || checks.some((c) => c.status === "unmet");
		return { allowed: result.allowed, elapsedMs };
	}
	before(action: Edit) {
		const { allowed } = this.inspect(action.completion, action);
		const key = canonical([action.tool, action.arguments, this.proof!.checks]);
		this.blocked = this.attempted.has(key);
		if (!this.blocked && allowed && !this.met) {
			this.attempted.add(key);
			return true;
		}
		return false;
	}
	after(action: Edit, result: unknown) {
		const revision = (result as { revision?: number } | null)?.revision;
		if (!Number.isSafeInteger(revision))
			throw new StaleTurn("work_revision_conflict");
		return this.inspect(action.completion, undefined, revision).elapsedMs;
	}
	reply(request?: CompletionRequest) {
		this.inspect(request);
	}
	feedback() {
		const proof = this.proof!;
		return {
			...(this.invalidUpdate ? { invalidUpdate: true } : {}),
			work: proof.work,
			checks: proof.checks,
			summary: this.summary,
			replyOnly: this.met,
		};
	}
	stop(last: boolean) {
		const key = canonical([this.proof?.work, this.proof?.checks]);
		const stop =
			last || this.blocked || this.proof?.complete || this.lastFeedback === key;
		this.lastFeedback = key;
		return stop;
	}
	finish(receipts: TurnOutput["receipts"], failure?: string): TurnOutput {
		const proof = this.proof!;
		const done = proof.complete && !failure;
		const measured = this.summary || "検査を完了できませんでした";
		const remaining = this.met
			? "確認できたのは下書きの実測結果までです"
			: this.unmet
				? "修正と再検査が必要なため、下書きのまま止めました"
				: "条件の確認が必要なため、下書きのまま止めました";
		const text = done
			? `下書きの第${proof.work.revision}版を確認しました。${measured}。`
			: `${measured}。${remaining}。`;
		return {
			receipts,
			action: { kind: "reply", text },
			verification: { ...proof, complete: done },
			...(failure ? { failure } : {}),
		};
	}
}
