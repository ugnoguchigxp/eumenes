import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { createParametric3d, type Caller } from "..";
import type { FormaEvalOutcome, FormaExecutor } from "../contracts";
import { migrations as domainMigrations } from "../repository";
import { createFormaCliExecutor } from "../service/forma";
import type { TiltInput, TiltOutcome } from "../service/tilt";

/**
 * Tilting a part (spec parametric3d-tilt-operation 2026-12-10): the host picks the rotation's sign and axis. The
 * real Forma CLI cases are skipped where the CLI is not installed; the expected values are its 0.4.5 output.
 */
const migrations = domainMigrations.map((m) => ({
	...m,
	after: m.after?.filter((id) => id.startsWith("parametric3d/")),
}));
const dirs: string[] = [];
const closes: Array<() => Promise<void>> = [];
afterEach(async () => {
	for (const close of closes.splice(0)) await close();
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

const real = createFormaCliExecutor();
const CHAIR = [
	'units("mm")',
	"seat = box(400, 400, 20, z0=400)",
	"ledge = box(400, 20, 30, at=(0, -80, 0), z0=420)",
	"back = box(400, 20, 450, at=(0, 180, 0), z0=420)",
].join("\n");

async function setup(script: string, executor: FormaExecutor = real) {
	const dir = mkdtempSync(
		join(import.meta.dir, "../../../..", ".parametric3d-test-"),
	);
	dirs.push(dir);
	const store = openStore(join(dir, "db.sqlite3"), [...migrations]);
	closes.push(() => store.close());
	const service = createParametric3d({ executor });
	const state = await store.write((db) =>
		service.openWorkInTransaction(db, {
			sessionId: crypto.randomUUID(),
			targetRef: null,
		}),
	);
	const workRef = state.workRef;
	const runId = crypto.randomUUID();
	await store.write((db) => service.beginTurnInTransaction(db, workRef, runId));
	const caller: Caller = { kind: "specialist", runId, workRef };
	if (script) {
		const checked = service.checkScript(script);
		if (!checked.ok) throw new Error(checked.error);
		await store.write((db) =>
			service.commitDocumentInTransaction(db, caller, workRef, {
				baseRevision: 0,
				script: checked.script,
				inspect: checked.inspect,
			}),
		);
	}
	const tilt = (input: TiltInput, as: Caller = caller) =>
		store.write((db) => service.tiltInTransaction(db, as, workRef, input));
	const work = () =>
		store.read((db) => service.workInTransaction(db, workRef)!);
	const part = (name: string) =>
		JSON.parse(work().inspect_json!).parts.find(
			(p: { name: string }) => p.name === name,
		) as { size: number[]; bboxMin: number[]; bboxMax: number[] };
	const document = () =>
		store.read((db) => service.documentInTransaction(db, workRef)!.text);
	return { tilt, work, part, document, caller, workRef };
}
const appended = (s: { work(): { script: string } }) =>
	s.work().script.split("\n").at(-1)!.split("  # [tilt]")[0];
const close = (actual: number[], expected: number[]) =>
	actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 2));
const back = (
	topToward: TiltInput["topToward"],
	degrees: number,
	keep: TiltInput["keep"] = "bottom",
): TiltInput => ({ part: "back", topToward, degrees, keep });
const cli = real.available() ? test : test.skip;

cli(
	"the backrest on the seat leans back about its lower back edge: it stays on the seat",
	async () => {
		const s = await setup(CHAIR);
		const outcome = await s.tilt(back("+y", 10));
		expect(s.work().script.split("\n").at(-1)).toBe(
			"back = back | move(0, -190, -420) | rot(-10, 0, 0) | move(0, 190, 420)  # [tilt] topToward=+y degrees=10 keep=bottom",
		);
		expect(outcome).toMatchObject({
			revision: 2,
			pivot: { axis: "y", at: 190, z: 420 },
			top: { before: [0, 180, 870] },
			bottom: { before: [0, 180, 420] },
		});
		close(outcome.top.after, [0, 258.294, 864.9]);
		expect(outcome.topMoved[1]).toBeGreaterThan(0);
		expect(s.part("back").bboxMin[2]).toBeCloseTo(420, 2);
		expect(s.work().draft_revision).toBe(2);
		expect(s.document()).toContain(
			"# [inspect] contact: back<->seat kind=FlushContact",
		);
		const lines = s.document().split("\n");
		expect(lines.at(-1)!.startsWith("# [inspect]")).toBe(true);
		expect(lines.at(-6)).toContain("# [tilt]");
	},
);

cli("leaning on and back again returns the part to its size", async () => {
	const s = await setup(CHAIR);
	await s.tilt(back("+y", 10));
	await s.tilt(back("+y", 5));
	expect(appended(s)).toBe(
		"back = back | move(0, -190.079, -420) | rot(-5, 0, 0) | move(0, 190.079, 419.993)",
	);
	await s.tilt(back("-y", 15));
	close(s.part("back").size, [400, 20, 450]);
	expect(Math.abs(s.part("back").bboxMin[1]! - 170)).toBeLessThan(0.2);
});

cli("what stays: the top edge, or the centre", async () => {
	const top = await setup(CHAIR);
	await top.tilt(back("+y", 10, "top"));
	expect(appended(top)).toBe(
		"back = back | move(0, -170, -870) | rot(-10, 0, 0) | move(0, 170, 870)",
	);
	expect(top.part("back").bboxMax[2]).toBeCloseTo(870, 2);
	const centre = await setup(CHAIR);
	await centre.tilt(back("+y", 10, "center"));
	expect(appended(centre)).toBe(
		"back = back | move(0, -180, -645) | rot(-10, 0, 0) | move(0, 180, 645)",
	);
});

cli(
	"each of the four ways moves the top that way (the sign rule)",
	async () => {
		const ways: Array<[TiltInput["topToward"], number, 1 | -1]> = [
			["+x", 0, 1],
			["-x", 0, -1],
			["+y", 1, 1],
			["-y", 1, -1],
		];
		for (const [way, axis, sign] of ways) {
			const s = await setup('units("mm")\npost = box(20, 20, 200, z0=0)');
			const outcome = await s.tilt({
				part: "post",
				topToward: way,
				degrees: 15,
				keep: "bottom",
			});
			expect(
				(outcome.top.after[axis]! - outcome.top.before[axis]!) * sign,
			).toBeGreaterThan(0);
		}
	},
);

cli("a flat plate tilts too", async () => {
	const s = await setup(CHAIR);
	const outcome = await s.tilt({
		part: "ledge",
		topToward: "-x",
		degrees: 8,
		keep: "bottom",
	});
	expect(appended(s)).toBe(
		"ledge = ledge | move(200, 0, -420) | rot(0, -8, 0) | move(-200, 0, 420)",
	);
	close(outcome.top.after, [-6.122, -80, 477.543]);
});

cli(
	"a backrest the model had tilted forward is leaned back past upright",
	async () => {
		const s = await setup(
			CHAIR.replace(
				"back = box(400, 20, 450, at=(0, 180, 0), z0=420)",
				"back = box(400, 20, 450, at=(0, 180, 0), z0=420, rot=(10, 0, 0))",
			),
		);
		const outcome: TiltOutcome = await s.tilt(back("+y", 20));
		expect(outcome.top.before[1]).toBeLessThan(outcome.bottom.before[1]);
		expect(outcome.top.after[1]).toBeGreaterThan(outcome.bottom.after[1]);
	},
);

cli("a cylinder post on a base leans and keeps its contact", async () => {
	const s = await setup(
		[
			'units("mm")',
			"base = cyl(40, 5, z0=0, segs=64)",
			"post = cyl(3, 60, z0=5, at=(20, 0, 0))",
		].join("\n"),
	);
	await s.tilt({ part: "post", topToward: "+x", degrees: 12, keep: "bottom" });
	expect(appended(s)).toBe(
		"post = post | move(-23, 0, -5) | rot(0, 12, 0) | move(23, 0, 5)",
	);
	expect(s.document()).toContain(
		"# [inspect] contact: base<->post kind=FlushContact",
	);
});

// --- a stand-in Forma: refusals ---

const part = (name: string, min: number[], max: number[]) => ({
	name,
	size: max.map((v, i) => v - min[i]!) as [number, number, number],
	bboxMin: min as [number, number, number],
	bboxMax: max as [number, number, number],
	volume: 1,
	surfaceArea: 1,
	watertight: true,
	nonManifoldEdges: 0,
	boundaryEdges: 0,
	components: 1,
	tris: 12,
});
const POST = part("post", [-10, -10, 0], [10, 10, 100]);
const measured = (
	parts = [POST],
	queries: string[] = [],
): FormaEvalOutcome => ({
	ok: true,
	inspect: { ok: true, elapsedMs: 1, warnings: [], parts, queries },
});
const SECTIONS = [
	"section(post, z=99.900): loops=1 area=400.0000 perim=80.0000 xy=[-10.000,-10.000]..[10.000,10.000] size=[20.000,20.000]",
	"section(post, z=0.100): loops=1 area=400.0000 perim=80.0000 xy=[-10.000,-10.000]..[10.000,10.000] size=[20.000,20.000]",
];
/** A stand-in Forma: the plain script, the sections, the turned shape with its markers, then the result. */
function standIn(options: {
	sections?: string[];
	markers?: [number[], number[]];
	finalError?: string;
}): FormaExecutor {
	return {
		available: () => true,
		eval(script) {
			if (script.includes("# [tilt]"))
				return options.finalError
					? { ok: false, error: options.finalError }
					: measured();
			if (script.includes("section("))
				return measured([POST], options.sections ?? SECTIONS);
			if (script.includes("eumenes_tilt_top")) {
				const [top, bottom] = options.markers ?? [
					[0, 10, 99],
					[0, 0, 0],
				];
				const box = (c: number[]) => [
					c.map((v) => v - 0.5),
					c.map((v) => v + 0.5),
				];
				return measured([
					POST,
					part("eumenes_tilt_top", ...(box(top) as [number[], number[]])),
					part("eumenes_tilt_bottom", ...(box(bottom) as [number[], number[]])),
				]);
			}
			return measured();
		},
		export: async () => new Uint8Array(),
		preview: async () => new Uint8Array(),
	};
}
const post: TiltInput = {
	part: "post",
	topToward: "+y",
	degrees: 10,
	keep: "bottom",
};
const SIMPLE = 'units("mm")\npost = box(20, 20, 100, z0=0)';

test("a part the measurement does not have is named back with the parts it has; nothing changes", async () => {
	const s = await setup(SIMPLE, standIn({}));
	const error = await s.tilt({ ...post, part: "seat" }).catch((e) => e);
	expect(error.message).toBe("part_not_found");
	expect(error.detail).toBe("部品: post");
	expect(s.work().draft_revision).toBe(1);
});

test("an empty draft, another turn or a screen cannot tilt", async () => {
	const empty = await setup("", standIn({}));
	await expect(empty.tilt(post)).rejects.toThrow("script_empty");
	const s = await setup(SIMPLE, standIn({}));
	await expect(
		s.tilt(post, { ...s.caller, runId: crypto.randomUUID() } as Caller),
	).rejects.toThrow("turn_not_current");
	await expect(s.tilt(post, { kind: "ui" })).rejects.toThrow(
		"turn_not_current",
	);
});

test("sections Forma does not give, or a top that went the other way, keep nothing", async () => {
	const missing = await setup(SIMPLE, standIn({ sections: [] }));
	await expect(missing.tilt(post)).rejects.toThrow("tilt_measure_failed");
	expect(missing.work().draft_revision).toBe(1);
	const wrong = await setup(
		SIMPLE,
		standIn({
			markers: [
				[0, -10, 99],
				[0, 0, 0],
			],
		}),
	);
	await expect(wrong.tilt(post)).rejects.toThrow("tilt_direction_unverified");
	expect(wrong.work().draft_revision).toBe(1);
});

test("Forma refusing the tilted script is the specialist's hint", async () => {
	const s = await setup(SIMPLE, standIn({ finalError: "line 3: bad rot" }));
	const error = await s.tilt(post).catch((e) => e);
	expect(error.message).toBe("forma_eval_failed");
	// Forma's own words may quote the script: only fixed words go back (and to the log).
	expect(error.detail).toBe(
		"Formaが倒した後のスクリプトを評価できませんでした。",
	);
	expect(s.work().draft_revision).toBe(1);
	const done = await setup(SIMPLE, standIn({}));
	const outcome = await done.tilt(post);
	expect(outcome.revision).toBe(2);
	expect(appended(done)).toBe(
		"post = post | move(0, -10, 0) | rot(-10, 0, 0) | move(0, 10, 0)",
	);
});
