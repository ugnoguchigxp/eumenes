import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { inspectCuriosity } from "../../../scripts/verify-curiosity";
import { createServerCuriosity } from "./curiosity-server";
import { createCuriosityHost } from "./curiosity-host";
import {
	arrival,
	candidate,
	context,
	limits,
	observation,
	openReplay,
	ref,
	snapshot,
	type Engine,
} from "./curiosity-replay.fixture";

// Optional release. Absence is covered by the host tests; never turn a
// missing installation into a successful run of the package scenarios.
const root = join(import.meta.dir, "../../..");
const vendor = join(root, "vendor/curiosity");
const name: string = "eumenes-curiosity";
const installed = join(root, "node_modules", name);
const hasPackage = existsSync(join(installed, "package.json"));
const hasVendor =
	existsSync(vendor) && readdirSync(vendor).some((f) => f.endsWith(".tgz"));
const integration = test.skipIf(!hasPackage || !hasVendor);
test.skipIf(hasPackage)(
	"a configured server with the optional engine absent touches no application port",
	() => {
		const calls: PropertyKey[] = [];
		const forbidden = new Proxy(
			{} as Parameters<typeof createServerCuriosity>[0],
			{
				get(_, name) {
					calls.push(name);
					throw Error("no_engine");
				},
			},
		);
		expect(createServerCuriosity(forbidden)).toBeUndefined();
		expect(calls).toEqual([]);
	},
);
const read = (file: string) => readFileSync(join(vendor, file));
async function release() {
	const manifest = JSON.parse(read("manifest.json").toString());
	expect(manifest.artifact).toMatch(
		/^eumenes-curiosity-\d+\.\d+\.\d+(?:-rc\.\d+)?-[\da-f]{12}\.tgz$/,
	);
	const artifact = read(manifest.artifact);
	const release = await inspectCuriosity(artifact, manifest.sha256);
	expect(manifest.artifact).toBe(
		name + "-" + release.version + "-" + release.sha256.slice(0, 12) + ".tgz",
	);
	expect(manifest).toMatchObject({
		package: name,
		version: release.version,
		contractVersion: 1,
		sourceDigest: release.manifest.source.sourceDigest,
	});
	expect(
		read(manifest.artifact + ".sha256")
			.toString()
			.trim(),
	).toBe(manifest.sha256 + "  " + manifest.artifact);
	const file = "vendor/curiosity/" + manifest.artifact;
	const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
	expect(pkg.optionalDependencies[name]).toBe("file:" + file);
	const lock = Bun.JSONC.parse(readFileSync(join(root, "bun.lock"), "utf8"));
	expect(lock).toMatchObject({
		workspaces: { "": { optionalDependencies: { [name]: "file:" + file } } },
		packages: {
			[name]: [
				name + "@" + file,
				{},
				"sha512-" + createHash("sha512").update(artifact).digest("base64"),
			],
		},
	});
	return release;
}

test.skipIf(!hasVendor)(
	"CU1: pinned tarball, distribution manifest, optional dependency and lock agree",
	async () => {
		const checked = await release();
		const manifest = JSON.parse(read("manifest.json").toString());
		await expect(
			inspectCuriosity(read(manifest.artifact), "0".repeat(64)),
		).rejects.toThrow("curiosity_checksum_mismatch");
		const wrongContract = await new Bun.Archive(
			{
				...Object.fromEntries(checked.files),
				"package/distribution-manifest.json": JSON.stringify({
					...checked.manifest,
					contractVersion: 2,
				}),
			},
			{ compress: "gzip" },
		).bytes();
		await expect(
			inspectCuriosity(
				wrongContract,
				createHash("sha256").update(wrongContract).digest("hex"),
			),
		).rejects.toThrow("curiosity_contract_mismatch");
	},
);

async function load(): Promise<Engine> {
	const { files } = await release();
	for (const [path, file] of files)
		expect(
			readFileSync(join(installed, path.slice("package/".length))).equals(
				await file.bytes(),
			),
		).toBe(true);
	expect(realpathSync(Bun.resolveSync(name, import.meta.dir))).toBe(
		realpathSync(join(installed, "dist/index.js")),
	);
	// Load only the literal, verified package. This test file must also
	// typecheck on a checkout installed without optional dependencies.
	const engine: Engine = import.meta.require("eumenes-curiosity");
	expect(Object.keys(engine).sort()).toEqual(["evaluate", "resolve"]);
	return engine;
}

integration(
	"CU2: one question across A/B/C; only evidence changes reasons and method",
	async () => {
		const engine = await load();
		const evaluate = (mode: "A" | "B" | "C") =>
			candidate(engine.evaluate({ snapshot: snapshot(mode), limits }));
		const a = evaluate("A"),
			b = evaluate("B"),
			c = evaluate("C");
		expect(a.reasons).toEqual(["missing_observation"]);
		expect(b.reasons).toEqual(["missing_observation", "untested_alternative"]);
		expect(c.reasons).toEqual(b.reasons);
		expect(new Set([a.questionId, b.questionId, c.questionId]).size).toBe(1);
		expect(b.method.id).toBe("trace");
		expect(c.method.id).toBe("matcher");
		const s = snapshot();
		s.trials.forEach((t, i) => {
			t.result = 1900 - 300 * i;
		});
		s.methods[1]!.id = "renamed";
		const improved = candidate(engine.evaluate({ snapshot: s, limits }));
		expect(improved.reasons).toEqual(["missing_observation"]);
		expect(improved.method.id).toBe("renamed");
		s.methods[1]!.capability = "aggregate";
		expect(engine.evaluate({ snapshot: s, limits }).status).toBe("deferred");
		for (const coverage of [
			"partial",
			"protected",
			"unavailable",
			"denied",
			"disabled",
		]) {
			expect(
				engine.evaluate({ snapshot: { ...snapshot(), coverage }, limits })
					.status,
			).toBe("deferred");
		}
		const sample = observation(arrival, 1100, ref("events"));
		for (const invalid of [
			{ ...sample, point: { event: arrival.event, ordinal: 1 } },
			{ ...sample, context: { ...context, clock: "another" } },
			{ ...sample, context: { ...context, scope: "another" } },
			{ ...sample, value: 1901 },
			{ ...sample, origin: "estimate" },
			{ ...sample, source: ref("events", "0") },
		]) {
			const proposal = engine.resolve({
				candidate: c,
				current: { snapshot: snapshot() },
				limits,
				result: {
					status: "found",
					operationKey: c.operationKey,
					method: ref(c.method.id, c.method.version),
					observation: invalid,
				},
			});
			expect(proposal.status).toBe("rejected");
			expect(proposal).not.toHaveProperty("next");
		}
	},
);

async function replay(engine: Engine, value: number, correct: boolean) {
	const { db, s, ports, progress, refresh, checkpoint, seedReports } =
		openReplay(engine, value);
	try {
		const observed = await createCuriosityHost({
			...ports,
			mode: "observe",
		}).step();
		if (observed.status !== "candidate") throw new Error(observed.status);
		expect(observed.candidate.check.point).toEqual(arrival);
		expect(progress.reads).toBe(0);
		const outcome = await createCuriosityHost(ports).step();
		if (outcome.status !== "adopted" || outcome.proposal.status !== "proposed")
			throw new Error(outcome.status);
		expect(db.cost()).toBe(1);
		await db.reopen();
		const { state, observations } = checkpoint();
		expect(state).toEqual(outcome.proposal.next.state);
		expect(observations).toEqual([outcome.proposal.observation]);
		const repeated = await refresh();
		expect(repeated?.state).toEqual(state);
		expect(repeated?.recomputed).toEqual([]);
		if (!correct) return state;
		const oldQuestion = state.open!.questionId;
		await seedReports([
			{ id: "affected", evidence: [ref("events")], dependsOn: [oldQuestion] },
			{ id: "dependent", evidence: [], dependsOn: ["affected"] },
			{ id: "unrelated", evidence: [ref("text_final")], dependsOn: [] },
		]);
		const source = s.sources.find((r) => r.id === "events")!;
		source.version = "2";
		s.observations.push(observation(arrival, 1750, { ...source }));
		const update = (await refresh({ changed: ["events"] }))!;
		expect(update.invalidated.questions).toContain(oldQuestion);
		expect(update.invalidated.values).toHaveLength(2);
		expect(update.invalidated.reports).toEqual(["affected", "dependent"]);
		expect(update.state.reports.map((r) => r.id)).toEqual(["unrelated"]);
		expect(checkpoint().observations).toEqual([]);
		expect(update.state.values.find((v) => v.part === "total")?.value).toBe(
			1000,
		);
		const forgotten = (await refresh({ forgotten: ["events"] }))!;
		expect(forgotten.state.open).toBeUndefined();
		expect(forgotten.state.blocked).toContain("events");
		expect(forgotten.state.values.every((v) => v.part === "total")).toBe(true);
		await db.reopen();
		const restored = (await refresh())!;
		expect(restored.state.open).toBeUndefined();
		expect(restored.state.blocked).toContain("events");
		expect(restored.state.values).toEqual(forgotten.state.values);
		expect(restored.state.reports).toEqual(update.state.reports);
		return update.state;
	} finally {
		await db.close();
		expect(progress.reads).toBe(1);
	}
}

for (const [id, value, first, second, event] of [
	["E01", 1100, 200, 800, "browser"],
	["E02", 1750, 850, 150, "send"],
	["E03", 1100, 850, 150, "send"],
] as const)
	integration(
		"CU6 " + id + ": one read, persisted intervals and the next question",
		async () => {
			const state = await replay(await load(), value, id === "E03");
			const parent = state.values.filter((v) => v.intervalId === "parent");
			expect(parent.find((v) => v.part === "before")?.value).toBe(first);
			expect(parent.find((v) => v.part === "after")).toMatchObject({
				value: second,
				fraction: second / 1000,
			});
			expect(state.open?.check.point.event).toBe(event);
		},
	);

integration(
	"CU5: changing only the method ID cannot retry a failed source",
	async () => {
		const engine = await load();
		const s = snapshot();
		const initial = engine.evaluate({ snapshot: s, limits });
		const c = candidate(initial);
		const rejected = engine.resolve({
			candidate: c,
			current: { snapshot: s },
			limits,
			result: {
				operationKey: c.operationKey,
				method: ref(c.method.id, c.method.version),
				status: "failed",
				reason: "unavailable",
			},
		});
		if (rejected.status !== "rejected")
			throw new Error("accepted failed lookup");
		s.methods[1]!.id = "renamed";
		const result = engine.evaluate({
			snapshot: s,
			limits,
			previous: { ...initial.state, attempts: [rejected.attempt] },
		});
		expect(result.status).toBe("deferred");
	},
);

integration(
	"a rejected receipt persists its attempt and allows only an independent source on a later idle window",
	async () => {
		const f = openReplay(await load(), 1100);
		try {
			f.budget.maxCost = 2;
			const failed = createCuriosityHost({
				...f.ports,
				async read(c) {
					return {
						status: "complete",
						receiptId: "failed",
						operationKey: c.operationKey,
						result: {
							status: "failed",
							reason: "unavailable",
							method: ref(c.method.id, c.method.version),
							operationKey: c.operationKey,
						} as const,
					};
				},
			});
			expect(await failed.step()).toEqual({
				status: "rejected",
				reason: "unavailable",
			});
			const { state, observations } = f.checkpoint();
			expect(state.attempts).toHaveLength(1);
			expect(observations).toEqual([]);
			const attempt = state.attempts[0]!;
			expect(f.db.status(attempt.operationKey)).toMatchObject({
				rejection: "unavailable",
				result_ref: null,
			});
			await f.db.reopen();
			f.progress.idleId = "other";
			f.s.methods[1]!.id = "alias";
			expect(await createCuriosityHost(f.ports).step()).toMatchObject({
				status: "deferred",
				reason: "unavailable",
			});
			expect(f.progress.reads).toBe(0);
			f.s.sources.push(ref("independent"));
			f.s.methods.push({
				...f.s.methods[1]!,
				id: "second",
				sourceId: "independent",
			});
			expect((await createCuriosityHost(f.ports).step()).status).toBe(
				"adopted",
			);
			expect(f.checkpoint().observations.map((o) => o.source.id)).toEqual([
				"independent",
			]);
			expect(f.progress.reads).toBe(1);
			expect(f.db.cost()).toBe(2);
		} finally {
			await f.db.close();
		}
	},
);

integration(
	"CU4: rollback after writing a real observation leaves no partial result and recovers the same receipt",
	async () => {
		const f = openReplay(await load(), 1100);
		try {
			const host = createCuriosityHost({
				...f.ports,
				finish(...args) {
					f.ports.finish(...args);
					throw new Error("lost transaction");
				},
			});
			expect((await host.step()).status).toBe("held");
			expect(f.checkpoint().observations).toEqual([]);
			expect(f.checkpoint().state.values).toEqual([]);
			expect(f.db.cost()).toBe(1);
			await f.db.reopen();
			expect((await createCuriosityHost(f.ports).step()).status).toBe(
				"adopted",
			);
			expect(f.progress.reads).toBe(1);
			expect(f.checkpoint().observations).toHaveLength(1);
			expect(f.checkpoint().state.open?.check.point.event).toBe("browser");
			expect(f.db.cost()).toBe(1);
		} finally {
			await f.db.close();
		}
	},
);

integration(
	"CU5: disabling evaluation still honors forgetting and revocation, including cyclic dependent reports",
	async () => {
		const engine = await load();
		for (const change of ["forgotten", "revoked"]) {
			let evaluations = 0;
			const f = openReplay(
				{
					...engine,
					evaluate(input) {
						evaluations++;
						return engine.evaluate(input);
					},
				},
				1100,
			);
			try {
				expect((await createCuriosityHost(f.ports).step()).status).toBe(
					"adopted",
				);
				const first = f.checkpoint().state;
				await f.seedReports([
					{
						id: "report",
						evidence: [],
						dependsOn: [first.open!.questionId, "dependent"],
					},
					{ id: "dependent", evidence: [], dependsOn: ["report"] },
					{
						id: "by-value",
						evidence: [],
						dependsOn: [first.values.find((v) => v.part === "after")!.id],
					},
					{ id: "unrelated", evidence: [ref("text_final")], dependsOn: [] },
				]);
				f.progress.enabled = false;
				const before = evaluations;
				expect(await f.refresh()).toBeNull();
				expect(await f.refresh({ [change]: ["events"] })).toBeNull();
				expect((await createCuriosityHost(f.ports).step()).status).toBe("held");
				expect(evaluations).toBe(before);
				await f.db.reopen();
				const row = f.checkpoint();
				expect(row.observations).toEqual([]);
				expect(row.state.blocked).toEqual(["events"]);
				expect(row.state.open).toBeUndefined();
				expect(row.state.reports.map((r) => r.id)).toEqual(["unrelated"]);
				expect(row.state.values.map((v) => v.part)).toEqual(["total"]);
				f.progress.enabled = true;
				f.s.observations.push(observation(arrival, 1100, ref("events")));
				const restored = await f.refresh();
				expect(restored?.state.open).toBeUndefined();
				expect(restored?.state.values).toEqual(row.state.values);
				expect(f.progress.reads).toBe(1);
			} finally {
				await f.db.close();
			}
		}
	},
);

integration(
	"CU5: forgetting during a lookup survives re-enabling before the old reply arrives",
	async () => {
		const f = openReplay(await load(), 1100);
		try {
			const pending = createCuriosityHost({
				...f.ports,
				async read(c, signal) {
					const receipt = await f.ports.read(c, signal);
					f.progress.enabled = false;
					await f.refresh({ forgotten: ["events"] });
					f.progress.enabled = true;
					return receipt;
				},
			});
			expect((await pending.step()).status).toBe("held");
			await f.db.reopen();
			expect(f.checkpoint().observations).toEqual([]);
			expect(f.checkpoint().state.blocked).toEqual(["events"]);
			expect((await createCuriosityHost(f.ports).step()).status).toBe(
				"deferred",
			);
			expect(f.progress.reads).toBe(1);
		} finally {
			await f.db.close();
		}
	},
);

integration(
	"a method alias cannot bypass an interrupted or unconfirmed lookup on the same source",
	async () => {
		const engine = await load();
		for (const mode of ["cancel", "unknown"]) {
			const f = openReplay(engine, 1100);
			try {
				f.budget.maxCost = 2;
				const host = createCuriosityHost({
					...f.ports,
					async read(c, signal) {
						const result = await f.ports.read(c, signal);
						if (mode === "unknown") throw new Error("no reply");
						host.interrupt();
						return result;
					},
				});
				expect((await host.step()).status).toBe("held");
				f.s.methods[1]!.id = "alias";
				f.progress.idleId = "later";
				await f.db.reopen();
				expect((await createCuriosityHost(f.ports).step()).status).toBe("held");
				expect(f.progress.reads).toBe(1);
				expect(f.checkpoint().observations).toEqual([]);
			} finally {
				await f.db.close();
			}
		}
	},
);

test.skipIf(!hasVendor)(
	"CU1 refuses unlisted code, extra entry points and local dependencies even with a matching archive hash",
	async () => {
		const { files } = await release();
		const pkg = JSON.parse(await files.get("package/package.json")!.text());
		async function check(extra: Record<string, string>) {
			const bytes = await new Bun.Archive(
				{ ...Object.fromEntries(files), ...extra },
				{ compress: "gzip" },
			).bytes();
			return inspectCuriosity(
				bytes,
				createHash("sha256").update(bytes).digest("hex"),
			);
		}
		await expect(
			check({ "package/dist/test-host.js": "export {}" }),
		).rejects.toThrow("curiosity_unexpected_file");
		for (const bad of [
			{ ...pkg, exports: { ...pkg.exports, "./other": "./dist/index.js" } },
			{
				...pkg,
				exports: { ".": { ...pkg.exports["."], import: "./dist/resolve.js" } },
			},
			{ ...pkg, devDependencies: { example: "file:../producer" } },
		])
			await expect(
				check({ "package/package.json": JSON.stringify(bad) }),
			).rejects.toThrow("curiosity_package_mismatch");
	},
);

integration(
	"counterevidence, incomparable trials and a single hypothesis do not propose a shift",
	async () => {
		const engine = await load();
		for (const change of ["counterevidence", "comparison", "single"]) {
			const s = snapshot("B");
			if (change === "counterevidence")
				s.trials[0]!.counterevidence.push(ref("events"));
			if (change === "comparison")
				s.trials.forEach((t, i) => {
					t.condition = "other-" + i;
				});
			if (change === "single") s.hypotheses.pop();
			const c = candidate(engine.evaluate({ snapshot: s, limits }));
			expect(c.reasons).toEqual(["missing_observation"]);
			expect(c.check.point).toEqual(arrival);
		}
		const s = snapshot();
		s.methods[1]!.version = "2";
		expect(engine.evaluate({ snapshot: s, limits })).toMatchObject({
			status: "deferred",
			reason: "no_method",
		});
		s.definitions[0]!.instrumented = false;
		expect(engine.evaluate({ snapshot: s, limits })).toMatchObject({
			status: "deferred",
			reason: "add_instrumentation",
		});
	},
);

integration(
	"a known measurement, estimates, contradictions, cycles and node limits never repeat the parent lookup",
	async () => {
		const engine = await load();
		const s = snapshot();
		const measured = observation(arrival, 1100, ref("events"));
		s.observations.push(measured);
		const known = engine.evaluate({ snapshot: s, limits });
		expect(candidate(known).check.point.event).toBe("browser");
		expect(
			engine.evaluate({ snapshot: s, limits: { ...limits, maxNodes: 1 } }),
		).toMatchObject({ status: "deferred", reason: "limit", inspected: 1 });
		s.sources.find((r) => r.id === "events")!.version = "2";
		measured.source.version = "2";
		const updated = engine.evaluate({
			snapshot: s,
			limits,
			previous: known.state,
			changes: { changed: ["events"] },
		});
		expect(candidate(updated).check.point.event).toBe("browser");
		expect(
			updated.state.values.find((v) => v.part === "after")?.evidence,
		).toContainEqual(ref("events", "2"));
		const expired = engine.evaluate({
			snapshot: {
				...s,
				observations: s.observations.map((o) => ({ ...o, observedAt: 101 })),
			},
			limits,
		});
		expect(expired).toMatchObject({ status: "deferred", reason: "expired" });
		const estimated = engine.evaluate({
			snapshot: {
				...s,
				observations: s.observations.map((o) =>
					o === measured ? { ...o, origin: "estimate" } : o,
				),
			},
			limits,
		});
		expect(estimated).toMatchObject({
			status: "deferred",
			reason: "not_measured",
		});
		expect(
			estimated.state.values.find((v) => v.part === "before")?.estimated,
		).toBe(true);
		s.observations.push({ ...measured, value: 1750 });
		expect(engine.evaluate({ snapshot: s, limits })).toMatchObject({
			status: "deferred",
			reason: "contradiction",
		});
		const cycle = snapshot();
		cycle.definitions[0]!.split = cycle.definitions[0]!.start;
		expect(engine.evaluate({ snapshot: cycle, limits })).toMatchObject({
			status: "deferred",
			reason: "cycle",
			inspected: 1,
		});
	},
);
