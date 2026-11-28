import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyPrune, planPrune } from "./verify-prune";

function makeDir(
	base: string,
	name: string,
	size: number,
	ageDays: number,
	now: number,
) {
	const dir = join(base, name);
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "blob.bin"), Buffer.alloc(size, 1));
	const mtime = new Date(now - ageDays * 86_400_000);
	utimesSync(dir, mtime, mtime);
	return dir;
}

test("planPrune is read-only and separates old, recent, running, and protected investigation dirs", () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-prune-"));
	try {
		const now = Date.parse("2026-11-22T12:00:00Z");
		makeDir(dir, "old-investigation", 4096, 20, now);
		makeDir(dir, "recent-investigation", 2048, 3, now);
		makeDir(dir, "protected-investigation", 3072, 30, now);
		const running = makeDir(dir, "running-investigation", 1024, 30, now);
		writeFileSync(
			join(running, "report.json"),
			JSON.stringify({ result: "running" }),
		);
		const mtime = new Date(now - 30 * 86_400_000);
		utimesSync(running, mtime, mtime);

		const plan = planPrune(dir, {
			days: 14,
			keep: ["protected-investigation"],
			now,
		});
		const byName = Object.fromEntries(plan.entries.map((e) => [e.name, e]));
		expect(byName["old-investigation"]!.candidate).toBe(true);
		expect(byName["recent-investigation"]!.candidate).toBe(false);
		expect(byName["protected-investigation"]!.candidate).toBe(false);
		expect(byName["running-investigation"]!.candidate).toBe(false);
		expect(byName["running-investigation"]!.running).toBe(true);
		expect(plan.reclaimableBytes).toBe(4096);
		// dry-run does not delete anything
		expect(existsSync(join(dir, "old-investigation"))).toBe(true);

		const { removedInvestigations } = applyPrune(dir, {
			days: 14,
			keep: ["protected-investigation"],
			now,
		});
		expect(removedInvestigations).toEqual(["old-investigation"]);
		expect(existsSync(join(dir, "old-investigation"))).toBe(false);
		expect(existsSync(join(dir, "recent-investigation"))).toBe(true);
		expect(existsSync(join(dir, "protected-investigation"))).toBe(true);
		expect(existsSync(join(dir, "running-investigation"))).toBe(true);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("planPrune and applyPrune prune old ad-hoc top-level files while protecting core files", () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-prune-files-"));
	try {
		const now = Date.parse("2026-11-22T12:00:00Z");
		const oldTime = new Date(now - 20 * 86_400_000);
		const recentTime = new Date(now - 2 * 86_400_000);
		for (const [name, time] of [
			["latest.json", oldTime],
			["verify.lock", oldTime],
			["preparation.json", oldTime],
			["old-report.json", oldTime],
			["recent-report.json", recentTime],
		] as const) {
			const full = join(dir, name);
			writeFileSync(full, "data");
			utimesSync(full, time, time);
		}
		const plan = planPrune(dir, { days: 14, now });
		expect(plan.entries.map((e) => [e.name, e.kind, e.candidate])).toEqual([
			["old-report.json", "top-file", true],
			["recent-report.json", "top-file", false],
		]);
		const { removedInvestigations } = applyPrune(dir, { days: 14, now });
		expect(removedInvestigations).toEqual(["old-report.json"]);
		expect(existsSync(join(dir, "old-report.json"))).toBe(false);
		expect(existsSync(join(dir, "recent-report.json"))).toBe(true);
		expect(existsSync(join(dir, "latest.json"))).toBe(true);
		expect(existsSync(join(dir, "verify.lock"))).toBe(true);
		expect(existsSync(join(dir, "preparation.json"))).toBe(true);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
