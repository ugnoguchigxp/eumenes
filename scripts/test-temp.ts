import { lstatSync, mkdirSync, readdirSync, rmSync, type Stats } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Everything a test run writes to the system's temporary folder goes in one folder of that run,
 * so a run that is stopped halfway leaves one thing behind and the next run removes it.
 * The path is shorter than macOS's own $TMPDIR: socket paths may have at most 104 characters.
 */
const base = `/tmp/eumenes-test-${process.getuid?.() ?? 0}`;

function running(pid: number) {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code !== "ESRCH";
	}
}

/** Removes the folders of the runs that are over. */
export function sweepTestTemp(dir = base) {
	for (const name of readdirSync(dir)) {
		const pid = Number(name);
		if (!Number.isInteger(pid) || pid <= 0 || running(pid)) continue;
		try {
			rmSync(join(dir, name), { recursive: true, force: true });
		} catch {
			// What a test made unreadable stays; it is no reason for the next run not to start.
		}
	}
}

/** Points this process and what it starts at the run's folder. Returns what removes it again. */
export function useTestTemp(dir = base): () => void {
	const own = join(dir, String(process.pid));
	const current = process.env.TMPDIR ?? "";
	// Started by a test run: its folder is the one to use, and its to remove.
	if (current !== own && current.startsWith(`${dir}/`)) return () => {};
	try {
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		const found: Stats = lstatSync(dir);
		if (!found.isDirectory() || found.uid !== (process.getuid?.() ?? found.uid))
			throw new Error(`${dir} belongs to someone else`);
		mkdirSync(own, { recursive: true, mode: 0o700 });
	} catch (error) {
		// A sandbox that lets the run write to its own temporary folder only, and removes that folder itself.
		const { code = "" } = error as NodeJS.ErrnoException;
		if (["EPERM", "EACCES", "EROFS"].includes(code)) return () => {};
		throw error;
	}
	sweepTestTemp(dir);
	// What one run leaves for the next on purpose, such as the migrated database templates.
	process.env.EUMENES_TEST_CACHE ??= tmpdir();
	process.env.TMPDIR = own;
	return () => rmSync(own, { recursive: true, force: true });
}
