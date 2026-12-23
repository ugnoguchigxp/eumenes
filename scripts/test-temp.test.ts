import { afterEach, expect, test } from "bun:test";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sweepTestTemp, useTestTemp } from "./test-temp";

const kept = {
	TMPDIR: process.env.TMPDIR,
	EUMENES_TEST_CACHE: process.env.EUMENES_TEST_CACHE,
};
const dirs: string[] = [];
const temp = () => {
	const dir = mkdtempSync(join(tmpdir(), "t-"));
	dirs.push(dir);
	return dir;
};
afterEach(() => {
	Object.assign(process.env, kept);
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

test("this run itself is in a folder of its own", () => {
	expect(tmpdir()).toMatch(/^\/tmp\/eumenes-test-\d+\/\d+$/);
	expect(process.env.EUMENES_TEST_CACHE).not.toContain("eumenes-test-");
});

test("a run removes its own folder and those of runs that are over", async () => {
	const dir = temp();
	const over = Bun.spawn(["true"]);
	await over.exited;
	for (const name of [String(over.pid), String(process.ppid), "notes"]) {
		mkdirSync(join(dir, name));
		writeFileSync(join(dir, name, "db"), "x");
	}
	process.env.TMPDIR = "/tmp";
	const remove = useTestTemp(dir);
	const own = join(dir, String(process.pid));
	expect(tmpdir()).toBe(own);
	expect(existsSync(join(dir, String(over.pid)))).toBe(false);
	expect(existsSync(join(dir, String(process.ppid)))).toBe(true);
	expect(existsSync(join(dir, "notes"))).toBe(true);
	writeFileSync(join(own, "left"), "x");
	remove();
	expect(existsSync(own)).toBe(false);
});

test("a run that may not write there keeps the folder it was given", () => {
	const dir = temp();
	chmodSync(dir, 0o500);
	process.env.TMPDIR = "/tmp";
	useTestTemp(join(dir, "base"))();
	useTestTemp(dir)();
	expect(process.env.TMPDIR).toBe("/tmp");
	chmodSync(dir, 0o700);
});

test("a process started by a run uses that run's folder and leaves it alone", () => {
	const dir = temp();
	const parent = join(dir, String(process.ppid));
	mkdirSync(parent);
	process.env.TMPDIR = parent;
	useTestTemp(dir)();
	expect(tmpdir()).toBe(parent);
	sweepTestTemp(dir);
	expect(existsSync(parent)).toBe(true);
});
