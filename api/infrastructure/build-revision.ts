import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export type BuildRevision = {
	buildCommit: string;
	buildModified: boolean;
};

export function isBuildCommit(value: unknown): value is string {
	return (
		typeof value === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(value)
	);
}

/** Read the checkout once at process startup. A copy outside a checkout has no Git metadata. */
export function checkoutBuildRevision(root: string): BuildRevision | undefined {
	if (!existsSync(join(root, ".git"))) return undefined;
	const status = spawnSync(
		"git",
		[
			"--no-optional-locks",
			"status",
			"--porcelain=v2",
			"--branch",
			"--untracked-files=normal",
		],
		{ cwd: root, encoding: "utf8", timeout: 1500 },
	);
	if (status.status !== 0) return undefined;
	const lines = status.stdout.trimEnd().split("\n");
	const commit = lines
		.find((line) => line.startsWith("# branch.oid "))
		?.slice(13);
	if (!isBuildCommit(commit)) return undefined;
	return {
		buildCommit: commit,
		buildModified: lines.some((line) => !line.startsWith("# ")),
	};
}
