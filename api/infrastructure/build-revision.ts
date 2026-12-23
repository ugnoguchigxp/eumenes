import { execFile, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export type BuildRevision = {
	buildCommit: string;
	buildModified: boolean;
};

const statusArgs = [
	"--no-optional-locks",
	"status",
	"--porcelain=v2",
	"--branch",
	"--untracked-files=normal",
];
const statusTimeoutMs = 1500;

export function isBuildCommit(value: unknown): value is string {
	return (
		typeof value === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(value)
	);
}

function parseGitStatus(stdout: string): BuildRevision | undefined {
	const lines = stdout.trimEnd().split("\n");
	const commit = lines
		.find((line) => line.startsWith("# branch.oid "))
		?.slice(13);
	if (!isBuildCommit(commit)) return undefined;
	return {
		buildCommit: commit,
		buildModified: lines.some((line) => !line.startsWith("# ")),
	};
}

/** Read the checkout once at process startup. A copy outside a checkout has no Git metadata. */
export function checkoutBuildRevision(root: string): BuildRevision | undefined {
	if (!existsSync(join(root, ".git"))) return undefined;
	const status = spawnSync("git", statusArgs, {
		cwd: root,
		encoding: "utf8",
		timeout: statusTimeoutMs,
	});
	return status.status === 0 ? parseGitStatus(status.stdout) : undefined;
}

/** Start Git before loading the development API's service modules. */
export function prepareCheckoutBuildRevision(
	root: string,
): Promise<BuildRevision | undefined> {
	if (!existsSync(join(root, ".git"))) return Promise.resolve(undefined);
	return new Promise((resolve) => {
		execFile(
			"git",
			statusArgs,
			{ cwd: root, encoding: "utf8", timeout: statusTimeoutMs },
			(error, stdout) => resolve(error ? undefined : parseGitStatus(stdout)),
		);
	});
}
