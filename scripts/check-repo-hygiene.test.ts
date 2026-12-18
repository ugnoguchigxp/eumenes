import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	checkNewSpecBinaries,
	checkSpecNodeModules,
	SPEC_BINARY_WARN_BYTES,
	SPEC_IMAGE_GUIDELINE_BYTES,
} from "./check-repo-hygiene";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function initRepo() {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-hygiene-"));
	dirs.push(dir);
	mkdirSync(join(dir, "spec"), { recursive: true });
	const git = Bun.spawnSync(["git", "init", "-q"], { cwd: dir });
	expect(git.exitCode).toBe(0);
	return dir;
}

test("clean spec directory produces no warnings", () => {
	const root = initRepo();
	writeFileSync(join(root, "spec/note.md"), "# note\n");
	expect(checkNewSpecBinaries(root)).toEqual([]);
	expect(checkSpecNodeModules(root)).toEqual([]);
});

test("detects oversized new .glb and .png binaries under spec/", () => {
	const root = initRepo();
	mkdirSync(join(root, "spec/verification/sample"), { recursive: true });
	writeFileSync(
		join(root, "spec/verification/sample/model.glb"),
		Buffer.alloc(SPEC_BINARY_WARN_BYTES + 1),
	);
	writeFileSync(
		join(root, "spec/verification/sample/shot.png"),
		Buffer.alloc(SPEC_IMAGE_GUIDELINE_BYTES + 1),
	);
	const warnings = checkNewSpecBinaries(root);
	expect(warnings.map((w) => w.path).sort()).toEqual([
		"spec/verification/sample/model.glb",
		"spec/verification/sample/shot.png",
	]);
});

test("detects node_modules directories inside spec/", () => {
	const root = initRepo();
	mkdirSync(join(root, "spec/verification/lab/node_modules/pkg"), {
		recursive: true,
	});
	const warnings = checkSpecNodeModules(root);
	expect(warnings.map((w) => w.path)).toEqual([
		"spec/verification/lab/node_modules",
	]);
});
