import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export type VendorCheckError = {
	pkg: string;
	path: string;
	reason: string;
};

export type VendorCheckEntry = {
	pkg: string;
	tarball: string;
	sha256: string;
	bytes: number;
	verified: string[];
};

export type VendorCheckResult = {
	entries: VendorCheckEntry[];
	errors: VendorCheckError[];
};

function sha256File(path: string): string {
	return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function readSidecarHash(path: string): string | null {
	const first = readFileSync(path, "utf8").trim().split(/\s+/)[0] ?? "";
	return /^[0-9a-f]{64}$/i.test(first) ? first.toLowerCase() : null;
}

type Manifest = {
	artifact?: string;
	sha256?: string;
	size?: number;
	sizeBytes?: number;
	adoptionSource?: {
		patchFile?: string;
		patchSha256?: string;
	};
};

/**
 * Verifies every `file:vendor/.../*.tgz` dependency declared in root
 * `package.json` against disk existence, adjacent `.sha256` sidecars, and
 * `manifest.json` metadata (artifact sha256, byte size, and patchSha256).
 */
export function checkVendors(
	root = resolve(import.meta.dir, ".."),
): VendorCheckResult {
	const pkgPath = join(root, "package.json");
	const manifest = JSON.parse(readFileSync(pkgPath, "utf8")) as {
		dependencies?: Record<string, string>;
		optionalDependencies?: Record<string, string>;
		devDependencies?: Record<string, string>;
	};
	const sections = [
		manifest.dependencies ?? {},
		manifest.optionalDependencies ?? {},
		manifest.devDependencies ?? {},
	];
	const entries: VendorCheckEntry[] = [];
	const errors: VendorCheckError[] = [];

	for (const section of sections) {
		for (const [pkg, spec] of Object.entries(section)) {
			if (!spec.startsWith("file:vendor/") || !spec.endsWith(".tgz")) continue;
			const rel = spec.slice("file:".length);
			const full = join(root, rel);
			if (!existsSync(full)) {
				errors.push({ pkg, path: rel, reason: "tarball_missing" });
				continue;
			}
			const actualHash = sha256File(full);
			const actualBytes = statSync(full).size;
			const verified: string[] = ["exists"];

			const sidecar = `${full}.sha256`;
			if (existsSync(sidecar)) {
				const expected = readSidecarHash(sidecar);
				if (!expected || expected !== actualHash) {
					errors.push({
						pkg,
						path: `${rel}.sha256`,
						reason: "sidecar_sha256_mismatch",
					});
				} else {
					verified.push("sidecar-sha256");
				}
			}

			const manifestPath = join(dirname(full), "manifest.json");
			if (existsSync(manifestPath)) {
				const meta = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
				if (meta.artifact === basename(full)) {
					if (meta.sha256) {
						if (meta.sha256.toLowerCase() !== actualHash) {
							errors.push({
								pkg,
								path: rel,
								reason: "manifest_sha256_mismatch",
							});
						} else {
							verified.push("manifest-sha256");
						}
					}
					const expectedSize =
						typeof meta.sizeBytes === "number"
							? meta.sizeBytes
							: typeof meta.size === "number"
								? meta.size
								: undefined;
					if (expectedSize !== undefined) {
						if (expectedSize !== actualBytes) {
							errors.push({
								pkg,
								path: rel,
								reason: `manifest_size_mismatch:${expectedSize}!=${actualBytes}`,
							});
						} else {
							verified.push("manifest-size");
						}
					}
					if (
						meta.adoptionSource?.patchFile &&
						meta.adoptionSource.patchSha256
					) {
						const patchPath = join(
							dirname(full),
							meta.adoptionSource.patchFile,
						);
						if (!existsSync(patchPath)) {
							errors.push({
								pkg,
								path: join(dirname(rel), meta.adoptionSource.patchFile),
								reason: "patch_missing",
							});
						} else if (
							sha256File(patchPath) !==
							meta.adoptionSource.patchSha256.toLowerCase()
						) {
							errors.push({
								pkg,
								path: join(dirname(rel), meta.adoptionSource.patchFile),
								reason: "patch_sha256_mismatch",
							});
						} else {
							verified.push("patch-sha256");
						}
					}
				}
			}

			entries.push({
				pkg,
				tarball: rel,
				sha256: actualHash,
				bytes: actualBytes,
				verified,
			});
		}
	}

	return { entries, errors };
}

if (import.meta.main) {
	const result = checkVendors();
	for (const entry of result.entries) {
		console.log(
			`  [OK] ${entry.pkg} (${entry.tarball}, ${entry.bytes} B, checks: ${entry.verified.join(",")})`,
		);
	}
	if (result.errors.length) {
		for (const err of result.errors) {
			console.error(`  [FAIL] ${err.pkg} (${err.path}): ${err.reason}`);
		}
		process.exit(1);
	}
	console.log(`vendor-check ok (${result.entries.length} tarballs verified)`);
}
