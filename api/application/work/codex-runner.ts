import { realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { Config } from "../../infrastructure/config";
import { sha256Hex } from "../../infrastructure/digest";
import { claudeDaemonClient } from "../../domains/coding";

/** The managed writer is opt-in and distinct from the research SDK. */
export function managedCodexExecutable(config: Pick<Config, "env">) {
	return config.env.EUMENES_CODEX_WORK_RUNNER === "1"
		? (Bun.which(config.env.EUMENES_CODEX_WORK_EXECUTABLE ?? "codex") ??
				undefined)
		: undefined;
}

function overlaps(a: string, b: string) {
	const within = (parent: string, child: string) => {
		const path = relative(parent, child);
		return !isAbsolute(path) && path !== ".." && !path.startsWith("../");
	};
	return within(a, b) || within(b, a);
}

export async function buildCodexRunner(
	config: Pick<Config, "dbPath" | "env">,
	checkout: string,
	otherRoots: readonly string[] = [],
) {
	const executable = managedCodexExecutable(config);
	const configured = config.env.EUMENES_CODEX_WORKSPACE;
	if (
		!executable ||
		!configured ||
		!isAbsolute(configured) ||
		config.dbPath === ":memory:"
	)
		return;
	try {
		const workspace = realpathSync(configured);
		const data = realpathSync(dirname(resolve(config.dbPath)));
		const protectedPaths = [data, realpathSync(checkout), ...otherRoots];
		for (const root of [
			config.env.EUMENES_WORKS_DIR,
			config.env.EUMENES_PROTOTYPE_HOME,
		])
			if (root) protectedPaths.push(realpathSync(root));
		const directory = statSync(workspace);
		if (
			!directory.isDirectory() ||
			protectedPaths.some((path) => overlaps(path, workspace))
		)
			return;
		const id = sha256Hex(
			JSON.stringify([workspace, directory.dev, directory.ino]),
		).slice(0, 16);
		const runner = claudeDaemonClient({
			root: join(data, `codex-${id}`),
			workspace,
			protectedPaths,
			executable,
			engine: "codex",
		});
		await runner.probe();
		return { runner, workspaceRef: `codex:${id}`, root: workspace };
	} catch {
		return undefined;
	}
}
