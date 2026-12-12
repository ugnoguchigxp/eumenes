import { Database } from "bun:sqlite";
import { hash } from "../../capabilities";
import { sha256Hex } from "../../../infrastructure/digest";
import { collaborationStateMigration } from "../repository/collaboration-state";
import { expect, test } from "bun:test";
import type {
	CollaborationFact,
	StateHostContext,
} from "../contracts/collaboration-state";
import {
	editCurrent,
	resolveRequirements,
	revisesWithoutSource,
	verifyEvidence,
} from "../service/specialist-verification";
import { statefulSpecialistContract } from "../service/specialist-action";
import { decodeSpecialistOutput } from "../service/specialist-output";
const host: StateHostContext = {
	sessionId: "s",
	epoch: 1,
	sourceRevision: 2,
	work: { ref: "w", revision: 1, digest: "d" },
	sources: [
		{ ref: "r", kind: "user", active: true },
		{ ref: "new", kind: "user", active: true },
	],
};
const fact = (id: string, ...dependsOn: string[]): CollaborationFact => ({
	id,
	kind: "condition",
	status: "confirmed",
	sourceRefs: ["r"],
	supersedes: [],
	value: { target: id, check: {}, dependsOn },
});
const request = { intent: "complete" as const, reviewed: ["r"] };
test("only sourced requirements with an acyclic graph enter verification", () => {
	for (const facts of [
		[],
		[fact("a", "a")],
		[fact("a", "b")],
		[fact("a", "b"), fact("b", "a")],
		[{ ...fact("a"), sourceRefs: ["x"] }],
		[{ ...fact("a"), sourceRefs: [] }],
		[{ ...fact("a"), value: { target: "a", status: "met" } }],
	])
		expect(resolveRequirements(facts, host, "r")).toBeNull();
	expect(
		resolveRequirements(
			[fact("b", "a"), fact("a"), { ...fact("c"), kind: "assumption" }],
			host,
			"r",
		)?.map((x) => x.id),
	).toEqual(["a", "b"]);
});
test("an unanswered, missing or duplicate measurement cannot be reported as complete", () => {
	const requirements = resolveRequirements(
		[fact("a"), fact("b", "a")],
		host,
		"r",
	)!;
	const a = { id: "a", status: "met" as const, reason: "ok" },
		b = { ...a, id: "b" };
	const result = {
		integrity: "met" as const,
		allowed: true,
		checks: [a, b],
		summary: "",
	};
	expect(verifyEvidence(requirements, result, request).complete).toBe(true);
	expect(verifyEvidence(requirements, result).complete).toBe(false);
	expect(
		verifyEvidence(requirements, result, { ...request, reviewed: [] }).complete,
	).toBe(false);
	for (const checks of [
		[a],
		[b],
		[a, b, b],
		[a, b, { ...b, id: "unknown" }],
		[],
	])
		expect(
			verifyEvidence(requirements, { ...result, checks }, request).complete,
		).toBe(false);
	expect(
		verifyEvidence(
			requirements,
			{ ...result, checks: [{ ...a, status: "unmet" }, b] },
			request,
		).checks.map((c) => c.status),
	).toEqual(["unmet", "unverified"]);
});
test("withdrawal and supersession require a new user source", () => {
	for (const change of [
		{ upserts: [], removals: [{ id: "a", sourceRefs: ["r"] }] },
		{ upserts: [{ ...fact("b"), supersedes: ["a"] }], removals: [] },
		{ upserts: [{ ...fact("a"), status: "retracted" as const }], removals: [] },
	]) {
		expect(revisesWithoutSource([fact("a")], change, "r")).toBe(true);
		expect(revisesWithoutSource([fact("a")], change, "new")).toBe(true);
	}
	expect(
		revisesWithoutSource(
			[fact("a")],
			{ upserts: [], removals: [{ id: "a", sourceRefs: ["new"] }] },
			"new",
		),
	).toBe(false);
});
test("a verified structured reply transports intent but cannot declare a passing status", () => {
	const value = decodeSpecialistOutput(
		JSON.stringify({
			action: "reply",
			tool: null,
			arguments: null,
			text: { first: "確認しました。", second: null },
			forward: null,
			assumed: null,
			reason: null,
			stateUpdate: null,
			completion: request,
		}),
		true,
	) as object;
	const action = {
		...value,
		stateUpdate: {
			coreContractVersion: 1,
			sessionId: "s",
			epoch: 1,
			sourceRevision: 2,
			expectedRevision: 0,
			work: host.work,
			upserts: [],
			removals: [],
		},
	};
	expect(statefulSpecialistContract.check(action, true)).toMatchObject({
		ok: true,
		action: { completion: request },
	});
	expect(statefulSpecialistContract.check(action).ok).toBe(false);
	expect(
		statefulSpecialistContract.check(
			{ ...action, completion: { ...request, status: "met" } },
			true,
		).ok,
	).toBe(false);
});

test("state changes invalidate results even when source and document revisions stay fixed", () => {
	const tx = new Database(":memory:");
	try {
		tx.exec(
			"CREATE TABLE dialogue_specialist_sessions(id TEXT PRIMARY KEY); INSERT INTO dialogue_specialist_sessions VALUES ('s');",
		);
		tx.exec(collaborationStateMigration.sql);
		const save = tx.prepare(
			"INSERT OR REPLACE INTO dialogue_collaboration_states(session_id,body,source_revision) VALUES('s',?,2)",
		);
		const doc = {
			text: "draft",
			revision: 1,
			inspection: { bindingRevisionId: "binding", documentRef: "document" },
		};
		const deps = {
			specialist: { documentOf: () => ({ readInTransaction: () => doc }) },
			conversation: {
				messageInTransaction: () => ({
					message: { role: "user", conversationId: "c", text: "request" },
				}),
			},
		} as unknown as Parameters<typeof editCurrent>[0];
		const input = {
			sessionId: "s",
			epoch: 1,
			conversationId: "c",
			workRef: "w",
			set: {
				bindingRevisionId: "binding",
				agent: { document: { ref: "document" } },
			},
		} as Parameters<typeof editCurrent>[2];
		const ref = "id:" + hash("request");
		const proof = {
			sessionId: "s",
			epoch: 1,
			requestRef: ref,
			sourceRevision: 2,
			stateRevision: 3,
			work: { ...host.work, digest: sha256Hex(doc.text) },
			checks: [
				{ id: "a", sourceRefs: [ref], status: "met" as const, reason: "ok" },
			],
			complete: true,
		};
		save.run(JSON.stringify({ revision: 3 }));
		expect(editCurrent(deps, tx, input, proof)).toBe(true);
		save.run(JSON.stringify({ revision: 4 }));
		expect(editCurrent(deps, tx, input, proof)).toBe(false);
	} finally {
		tx.close();
	}
});
test("only a verified invoke can defer invalid state JSON to the state validator", () => {
	const fields = {
		action: "invoke",
		tool: "doc.write",
		arguments: "{}",
		stateUpdate: "{",
		text: null,
		completion: request,
		reason: null,
		assumed: null,
		forward: null,
	};
	expect(decodeSpecialistOutput(JSON.stringify(fields), true)).toMatchObject({
		action: "invoke",
		arguments: {},
		stateUpdate: "{",
	});
	expect(() =>
		decodeSpecialistOutput(
			JSON.stringify({ ...fields, action: "reply" }),
			true,
		),
	).toThrow("specialist_structured_output_invalid");
	expect(() =>
		decodeSpecialistOutput(JSON.stringify({ ...fields, arguments: "{" }), true),
	).toThrow("specialist_structured_output_invalid");
	const {
		completion: _completion,
		reason: _reason,
		assumed: _assumed,
		...legacy
	} = fields;
	expect(() => decodeSpecialistOutput(JSON.stringify(legacy))).toThrow(
		"specialist_structured_output_invalid",
	);
});
