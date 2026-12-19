import { createHash } from "node:crypto";
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkVendors } from "./vendor-check";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

const sha256 = (data: Buffer | string) =>
	createHash("sha256").update(data).digest("hex");

function setup(opts: { tamperSidecar?: boolean; dropTarball?: boolean } = {}) {
	const root = mkdtempSync(join(tmpdir(), "eumenes-vendor-check-"));
	dirs.push(root);
	const dir = join(root, "vendor/sample");
	mkdirSync(dir, { recursive: true });
	const tgzBytes = Buffer.from("fake-tarball-content");
	const patchBytes = "diff --git a/x b/x\n";
	const tgzHash = sha256(tgzBytes);
	const patchHash = sha256(patchBytes);
	if (!opts.dropTarball) writeFileSync(join(dir, "sample-1.0.0.tgz"), tgzBytes);
	writeFileSync(
		join(dir, "sample-1.0.0.tgz.sha256"),
		`${opts.tamperSidecar ? "0".repeat(64) : tgzHash}  sample-1.0.0.tgz\n`,
	);
	writeFileSync(join(dir, "fix.patch"), patchBytes);
	writeFileSync(
		join(dir, "manifest.json"),
		JSON.stringify({
			artifact: "sample-1.0.0.tgz",
			sha256: tgzHash,
			sizeBytes: tgzBytes.length,
			adoptionSource: { patchFile: "fix.patch", patchSha256: patchHash },
		}),
	);
	writeFileSync(
		join(root, "package.json"),
		JSON.stringify({
			dependencies: {
				sample: "file:vendor/sample/sample-1.0.0.tgz",
			},
		}),
	);
	return root;
}

test("passes when tarball, sidecar, manifest, size and patch sha256 match", () => {
	const result = checkVendors(setup());
	expect(result.errors).toEqual([]);
	expect(result.entries).toHaveLength(1);
	expect(result.entries[0]?.verified).toEqual([
		"exists",
		"sidecar-sha256",
		"manifest-sha256",
		"manifest-size",
		"patch-sha256",
	]);
});

test("reports sidecar sha256 mismatch", () => {
	const result = checkVendors(setup({ tamperSidecar: true }));
	expect(result.errors.map((e) => e.reason)).toEqual([
		"sidecar_sha256_mismatch",
	]);
});

test("reports missing tarball", () => {
	const result = checkVendors(setup({ dropTarball: true }));
	expect(result.errors.map((e) => e.reason)).toEqual(["tarball_missing"]);
});
