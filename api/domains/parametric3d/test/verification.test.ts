import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import {
	createParametric3d,
	migrations,
	createFormaCliExecutor,
	type FormaExecutor,
	inspectDraft,
} from "..";
import { specimens, measureBox, tolerance } from "./reliability.fixture";

const cli = createFormaCliExecutor();
const plate = (
	degrees: number,
	mode = "final",
	toward: string | null = "+y",
) => ({
	id: "a",
	fromCurrentRequest: true,
	target: "back",
	check: { kind: "angle", degrees, toward, mode },
});
const contact = {
	id: "b",
	target: "back",
	check: { kind: "contact", other: "seat" },
};
const tilt = (degrees: number, part = "back") => ({
	tool: "parametric3d.tilt-part",
	arguments: { part, topToward: "+y", degrees, keep: "bottom" },
});
const options = {
	requirements: [plate(15), contact],
	initialText: "",
	deadline: Number.MAX_SAFE_INTEGER,
};
const upright = specimens.joint.script;
const rotated = (angle: number) => upright + " | rot(" + -angle + ",0,0)";
const real = test.skipIf(!cli.available());
real(
	"final angle is signed and an additional request compares the starting pose",
	async () => {
		for (const [initial, goal, delta] of [
			[-10, 15, 25],
			[0, 15, 15],
			[15, 15, 0],
		] as const) {
			const script = rotated(initial);
			const inspect = inspectDraft(cli, script, {
				...options,
				requirements: [plate(goal)],
				operation: tilt(delta || 15),
			});
			const expected = await measureBox(script);
			expect(inspect.checks[0]!.observed).toBeCloseTo(expected.angle, 2);
			expect(inspect.allowed).toBe(!!delta);
			expect(inspect.checks[0]!.status).toBe(delta ? "unmet" : "met");
		}
		const extra = inspectDraft(cli, rotated(20), {
			...options,
			requirements: [plate(5, "additional")],
			initialText: rotated(15),
		});
		expect(extra.checks[0]!.status).toBe("met");
		const stale = inspectDraft(cli, rotated(20), {
			...options,
			initialText: rotated(20),
			operation: tilt(5),
			requirements: [{ ...plate(5, "additional"), fromCurrentRequest: false }],
		});
		expect(stale.allowed).toBe(false);
		expect(stale.checks[0]?.reason).toBe("starting_pose_unavailable");
		expect(
			inspectDraft(cli, rotated(-10), { ...options, operation: tilt(15) })
				.allowed,
		).toBe(false);
		expect(
			inspectDraft(cli, upright, { ...options, operation: tilt(15, "missing") })
				.allowed,
		).toBe(false);
	},
	30000,
);
real(
	"missing direction, sideways rotation and a non-plate never certify an angle",
	() => {
		const scripts = [
			upright + " | rot(0,10,0)",
			upright.replace("400,20,450", "20,20,450"),
			upright.replace("back =", "panel ="),
		];
		for (const script of scripts) {
			const result = inspectDraft(cli, script, {
				...options,
				operation: tilt(15),
			});
			expect(result.checks[0]?.status).toBe("unverified");
			expect(result.allowed).toBe(false);
		}
		expect(
			inspectDraft(cli, upright, {
				...options,
				requirements: [plate(15, "final", null)],
				operation: tilt(15),
			}).allowed,
		).toBe(false);
	},
);
real(
	"checks use host sections after the author's 16 queries, not the stored summary",
	() => {
		const script = rotated(15) + "\n" + "section(back,500)\n".repeat(17);
		const res = inspectDraft(cli, script, options);
		expect(Math.abs(res.checks[0]!.observed! - 15)).toBeLessThan(tolerance);
	},
);
const part = {
	watertight: true,
	components: 1,
	bbox_min: [0, 0, 0],
	bbox_max: [5, 1, 10],
	size: [5, 1, 10],
};
const pair = (a: string, b: string, kind = "FlushContact") => ({
	a,
	b,
	kind,
	min_distance: 0,
});
const scene = (
	contacts: ReturnType<typeof pair>[],
	findings: unknown[] = [],
) => ({
	ok: true,
	text: "",
	parts: { back: part, seat: part, leg: part },
	lint: { contacts, findings },
});
function fake(raw: unknown, req = contact) {
	const executor: FormaExecutor = { ...cli, observe: () => raw };
	return inspectDraft(executor, "script", { ...options, requirements: [req] });
}
test("contact 17 and error 9 count even if the UI hides them", () => {
	const contacts = Array.from({ length: 16 }, (_, i) =>
		pair("leg", i % 2 ? "seat" : "back"),
	);
	const full = [...contacts, pair("seat", "back")];
	expect(fake(scene(full)).checks[0]?.status).toBe("met");
	expect(fake(scene(contacts)).checks[0]?.status).toBe("unmet");
	expect(
		fake(scene([...contacts, pair("back", "seat", "NearGap")])).checks[0]
			?.status,
	).toBe("unmet");
	expect(
		fake(scene([...full, pair("leg", "back", "Intersecting")])).integrity,
	).toBe("unmet");
	expect(
		fake(
			scene(full, [
				...Array(8).fill({ severity: "warn", code: "warn" }),
				{ severity: "error", code: "error" },
			]),
		).integrity,
	).toBe("unmet");
});
test("incomplete raw data, open solids, isolated parts and truncated names", () => {
	const raw = scene([pair("seat", "back")]);
	expect(fake(raw).integrity).toBe("unmet");
	expect(fake({ ...raw, lint: { contacts: [] } }).checks[0]?.status).toBe(
		"unverified",
	);
	expect(
		fake({
			...raw,
			parts: { seat: part, back: { ...part, watertight: false } },
		}).integrity,
	).toBe("unmet");
	const prefix = "p".repeat(64),
		a = prefix + "a",
		b = prefix + "b";
	const solids = {
		...scene([pair(a, "seat"), pair(a, b)]),
		parts: { seat: part, [a]: part, [b]: part },
	};
	expect(fake(solids, { ...contact, target: b }).checks[0]?.status).toBe(
		"unmet",
	);
	expect(fake(solids, { ...contact, target: a }).checks[0]?.status).toBe("met");
});
test("no observation starts past deadline", () => {
	let calls = 0;
	const result = inspectDraft({ ...cli, observe: () => calls++ }, upright, {
		...options,
		deadline: 0,
		operation: tilt(15),
	});
	expect(calls).toBe(0);
	expect(result.allowed).toBe(false);
	expect(result.checks.every((c) => c.status === "unverified")).toBe(true);
});
test("an inconsistent contact list cannot authorize another edit", () => {
	const raw = scene([pair("seat", "back"), pair("leg", "unknown")]);
	const result = inspectDraft({ ...cli, observe: () => raw }, "script", {
		...options,
		requirements: [contact],
		operation: { tool: "doc.edit", arguments: {} },
	});
	expect(result.integrity).toBe("unverified");
	expect(result.allowed).toBe(false);
});
real(
	"a legacy draft with no stored summary is remeasured before verified tilt",
	async () => {
		const db = new Database(":memory:");
		try {
			for (const m of migrations) db.exec(m.sql);
			db.run(
				"INSERT INTO parametric3d_projects VALUES('saved','default','chair',?,NULL,1,0,0)",
				[upright],
			);
			const service = createParametric3d({ executor: cli });
			const { workRef } = service.openWorkInTransaction(db, {
				sessionId: "s",
				targetRef: "saved",
			});
			service.beginTurnInTransaction(db, workRef, "run");
			const caller = { kind: "specialist" as const, workRef, runId: "run" };
			const input = {
				part: "back",
				degrees: 15,
				topToward: "+y" as const,
				keep: "bottom" as const,
			};
			const missing = createParametric3d({
				executor: { ...cli, observe: () => null },
			});
			expect(() =>
				missing.tiltInTransaction(db, caller, workRef, input, true),
			).toThrow("tilt_measure_failed");
			expect(service.workInTransaction(db, workRef)?.draft_revision).toBe(0);
			const result = service.tiltInTransaction(
				db,
				caller,
				workRef,
				input,
				true,
			);
			expect(result.revision).toBe(1);
			const draft = service.workInTransaction(db, workRef)!;
			const { angle, contact } = await measureBox(draft.script);
			expect(Math.abs(angle - 15)).toBeLessThan(tolerance);
			expect(contact).toBe(true);
			expect(draft.inspect_json).not.toBeNull();
		} finally {
			db.close();
		}
	},
);
test("an empty condition list grants no operation even on a blank draft", () => {
	for (const tool of ["doc.write", "parametric3d.restore-version"])
		expect(
			inspectDraft(cli, "", {
				...options,
				requirements: [],
				operation: { tool, arguments: {} },
			}).allowed,
		).toBe(false);
});
