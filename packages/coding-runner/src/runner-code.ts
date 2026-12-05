import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL(".", import.meta.url));
const sources = () =>
	readdirSync(dir)
		.filter((name) => name.endsWith(".ts"))
		.sort();
function digest() {
	const hash = createHash("sha256");
	for (const name of sources())
		hash
			.update(name)
			.update("\0")
			.update(readFileSync(dir + name))
			.update("\0");
	return hash.digest("hex").slice(0, 32);
}

/**
 * The runner's code as this process loaded it: a digest of this package's sources at start. A detached runner
 * outlives the backend; one whose digest differs from the sources now is older code and is replaced once idle
 * (2026-12-05: a runner started on 11-25 kept serving after five changes to this package).
 */
export const RUNNER_CODE = digest();

let seen: { stamp: string; code: string } | undefined;
/** The digest of the sources on disk now (recomputed only when a file's size or time changed). */
export function currentRunnerCode() {
	const stamp = sources()
		.map((name) => {
			const s = statSync(dir + name);
			return `${name}:${s.size}:${s.mtimeMs}`;
		})
		.join("|");
	if (seen?.stamp !== stamp) seen = { stamp, code: digest() };
	return seen.code;
}
