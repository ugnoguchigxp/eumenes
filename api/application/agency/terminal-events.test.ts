import { expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { isPersonTerminalInterrupt } from "./always-on-cycle";
import type { AgendaScope } from "./always-on-scope";
import type { AgencyHostDeps } from "./host-types";
import {
	workObservation,
	workVersionInTransaction,
	workVersionReader,
} from "./work-observation";

test("isPersonTerminalInterrupt detects person interrupt/superseded/stop codes cleanly", () => {
	expect(
		isPersonTerminalInterrupt(
			JSON.stringify({ status: "cancelled", code: "interrupted_by_person" }),
		),
	).toBe(true);
	expect(
		isPersonTerminalInterrupt(
			JSON.stringify({
				status: "cancelled",
				missing: ["superseded_by_manual"],
			}),
		),
	).toBe(true);
	expect(
		isPersonTerminalInterrupt(
			JSON.stringify({ output: { reason: "stopped_by_person" } }),
		),
	).toBe(true);
	expect(
		isPersonTerminalInterrupt(
			JSON.stringify({ status: "failed", code: "execution_failed" }),
		),
	).toBe(false);
	expect(isPersonTerminalInterrupt("not-json")).toBe(false);
});

test("workObservation and workVersionInTransaction reflect terminal events only when present", () => {
	const scope = { id: "conv-1", tickets: [] } as unknown as AgendaScope;
	const db = {} as Database;

	// When terminalObservationInTransaction returns null, behavior is unchanged.
	const nullDeps = {
		terminalObservationInTransaction: () => null,
	} as unknown as AgencyHostDeps;
	expect(workVersionInTransaction(nullDeps, db, scope)).toBe("[]");
	expect(workObservation(nullDeps, db, scope)).toBeNull();

	// When events are present, version tracks seq and observation carries bounded summary.
	let seq = 4;
	const liveDeps = {
		terminalObservationInTransaction: () => ({
			alive: true,
			activity: "working",
			recentEvents: [
				{
					seq,
					kind: "steered",
					source: "manual",
					reason: "manual_correction",
					summary: "s".repeat(250),
					files: ["1.ts", "2.ts", "3.ts", "4.ts", "5.ts", "6.ts"],
					attemptId: "req-1",
				},
			],
		}),
	} as unknown as AgencyHostDeps;

	const v1 = workVersionInTransaction(liveDeps, db, scope);
	seq = 5;
	const v2 = workVersionInTransaction(liveDeps, db, scope);
	expect(v1).not.toBe(v2);
	const idle = { ...scope, id: "idle" } as AgendaScope;
	const scopes = new Map([
		[scope.id, scope],
		[idle.id, idle],
	]);
	let reads = 0;
	const deps = {
		developmentTerminals: {
			conversationVersionsInTransaction(tx: Database, ids: string[]) {
				reads++;
				expect(tx).toBe(db);
				expect(ids).toEqual([...scopes.keys()]);
				return new Map([[scope.id, { alive: true, activity: "working", seq }]]);
			},
		},
		terminalObservationInTransaction: () => {
			throw Error("duplicate_read");
		},
	} as unknown as AgencyHostDeps;
	const read = workVersionReader(deps, db, scopes);
	expect(read(scope)).toBe(v2);
	expect(read(idle)).toBe("[]");
	expect(reads).toBe(1);
	seq--;
	expect(workVersionReader(deps, db, scopes)(scope)).toBe(v1);
	expect(reads).toBe(2);
	seq++;

	const obs = workObservation(liveDeps, db, scope)!;
	expect(obs).not.toBeNull();
	expect(obs.reportPending).toBe(false);
	const parsed = JSON.parse(obs.text);
	expect(parsed.terminal.alive).toBe(true);
	expect(parsed.terminal.recentEvents[0].summary.length).toBe(200);
	expect(parsed.terminal.recentEvents[0].files.length).toBe(5);
	expect(parsed.terminal.recentEvents[0].fileCount).toBe(6);
});
