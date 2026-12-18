import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import { PRINCIPAL, PROFILE_SCOPE } from "../../memory/contracts";
import {
	initiativeControlSchema,
	initiativeRuleSchema,
	type InitiativeOperation,
	type InitiativeState,
	type InitiativeOutcome,
	type InitiativeTarget,
} from "../contracts/initiative";

export const initiativeMigration: Migration = {
	id: "dialogue/0065-initiative-controls",
	after: ["dialogue/0064-report-receipts"],
	sql: `CREATE TABLE dialogue_initiative_controls (
 owner TEXT NOT NULL, target TEXT NOT NULL, kind TEXT NOT NULL, revision INTEGER NOT NULL, rule TEXT NOT NULL,
 PRIMARY KEY(owner,target,kind)) WITHOUT ROWID;
 CREATE TABLE dialogue_initiative_commands (
 owner TEXT NOT NULL, operation TEXT NOT NULL, command TEXT NOT NULL, receipt TEXT NOT NULL,
 PRIMARY KEY(owner,operation)) WITHOUT ROWID;`,
};
// This installation has a single authenticated profile. A renamed assistant retains its stops.
export const initiativeOwner = {
	principal: PRINCIPAL,
	agent: "assistant",
	scope: PROFILE_SCOPE,
};
export type InitiativeOwner = {
	principal: string;
	agent: string;
	scope: string;
};
export const ownerKey = ({ principal, agent, scope }: InitiativeOwner) =>
	JSON.stringify([principal, agent, scope]);
const targetKey = (target: InitiativeTarget) =>
	JSON.stringify([target.scope, target.scope === "profile" ? null : target.id]);
const profile = { scope: "profile" } as const;
export const unavailableControl: InitiativeState = {
	available: false,
	version: "unavailable",
	all: true,
	speech: true,
	experience: true,
	rules: [],
	nextAt: null,
};

/** The local and shared prohibitions accumulate. Expiry changes the effective version even without a write. */
export function readInitiativeControl(
	db: Database,
	now: number,
	context: { conversationId?: string; interestId?: string } = {},
	owner: InitiativeOwner = initiativeOwner,
): InitiativeState {
	try {
		const targets: InitiativeTarget[] = [profile];
		if (context.conversationId)
			targets.push({ scope: "conversation", id: context.conversationId });
		if (context.interestId)
			targets.push({ scope: "interest", id: context.interestId });
		const rows = db
			.query<
				{ target: string; kind: string; revision: number; rule: string },
				string[]
			>(
				"SELECT target,kind,revision,rule FROM dialogue_initiative_controls WHERE owner=? AND target IN (SELECT value FROM json_each(?)) ORDER BY target,kind",
			)
			.all(ownerKey(owner), JSON.stringify(targets.map(targetKey)));
		const rules = rows.map((r) => {
			const rule = initiativeRuleSchema.parse(JSON.parse(r.rule));
			if (
				targetKey(rule.target) !== r.target ||
				rule.kind !== r.kind ||
				rule.revision !== r.revision
			)
				throw Error("initiative_corrupt");
			return rule;
		});
		const active = rules.filter(
			(r) => r.stopped && (r.untilMs == null || r.untilMs > now),
		);
		const deadlines = active.flatMap((r) =>
			r.untilMs === null ? [] : [r.untilMs],
		);
		const has = (kind: InitiativeOperation["kind"]) =>
			active.some((r) => r.kind === kind);
		const all = has("all");
		return {
			available: true,
			rules,
			version: JSON.stringify(
				rules.map((r) => [
					targetKey(r.target),
					r.kind,
					r.revision,
					active.includes(r),
				]),
			),
			all,
			speech: all || has("speech"),
			experience: all || has("experience"),
			nextAt: deadlines.length ? Math.min(...deadlines) : null,
		};
	} catch {
		return { ...unavailableControl, rules: [] };
	}
}

export function setInitiativeControl(
	db: Database,
	now: number,
	input: InitiativeOperation,
	owner: InitiativeOwner = initiativeOwner,
): InitiativeOutcome {
	if (!db.inTransaction) throw Error("initiative_writer_required");
	const parsed = initiativeControlSchema.safeParse(input);
	if (!parsed.success) return { status: "invalid" };
	const { data: op } = parsed;
	const key = ownerKey(owner),
		target = targetKey(op.target),
		command = JSON.stringify(op);
	const old = db
		.query<{ command: string; receipt: string }, string[]>(
			"SELECT command,receipt FROM dialogue_initiative_commands WHERE owner=? AND operation=?",
		)
		.get(key, op.operationId);
	if (old)
		return old.command === command
			? {
					status: "saved",
					rule: initiativeRuleSchema.parse(JSON.parse(old.receipt)),
				}
			: { status: "conflict" };
	const current = db
		.query<{ revision: number }, string[]>(
			"SELECT revision FROM dialogue_initiative_controls WHERE owner=? AND target=? AND kind=?",
		)
		.get(key, target, op.kind);
	if ((current?.revision ?? 0) !== op.expectedRevision)
		return { status: "conflict" };
	const untilMs = op.action.type === "stop" ? op.action.untilMs : null;
	if (untilMs !== null && untilMs <= now) return { status: "invalid" };
	const rule = initiativeRuleSchema.parse({
		target: op.target,
		kind: op.kind,
		revision: op.expectedRevision + 1,
		sinceMs: now,
		stopped: op.action.type === "stop",
		untilMs,
	});
	const receipt = JSON.stringify(rule);
	db.query(
		"INSERT INTO dialogue_initiative_controls VALUES(?,?,?,?,?) ON CONFLICT(owner,target,kind) DO UPDATE SET revision=excluded.revision,rule=excluded.rule",
	).run(key, target, op.kind, rule.revision, receipt);
	db.query("INSERT INTO dialogue_initiative_commands VALUES(?,?,?,?)").run(
		key,
		op.operationId,
		command,
		receipt,
	);
	return { status: "saved", rule };
}
/** Single query for the whole installation. The agenda checks applicable targets at decision time. */
export function initiativeGeneration(
	db: Database,
	owner: InitiativeOwner = initiativeOwner,
) {
	try {
		return db
			.query<{ n: number }, [string]>(
				"SELECT coalesce(sum(revision),0) AS n FROM dialogue_initiative_controls WHERE owner=?",
			)
			.get(ownerKey(owner))!.n;
	} catch {
		return null;
	}
}
