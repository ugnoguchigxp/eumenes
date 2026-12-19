import { spawn, type SpawnOptions } from "node:child_process";
import type { Writable } from "node:stream";
import { processTree } from "./sdk-process-tree";

/** Capture the wrapper's identity before the CLI can execute or start descendants. */
export function trackedLaunch(
	executable: string,
	args: string[],
	options: SpawnOptions,
	stdio: ["pipe", "pipe" | "ignore", "pipe" | "ignore"],
	onProcess?: (pid: number) => void,
) {
	const child = spawn(
		"/bin/sh",
		[
			"-c",
			'IFS= read -r launch <&3 && [ "$launch" = start ] && exec "$@" 3<&-',
			"runner",
			executable,
			...args,
		],
		{ ...options, stdio: [...stdio, "pipe"] },
	);
	const gate = child.stdio[3] as Writable;
	gate.on("error", () => {});
	let exited = false;
	child.once("exit", () => {
		exited = true;
	});
	child.once("error", () => {
		exited = true;
	});
	const pid = child.pid;
	let tree: ReturnType<typeof processTree> | undefined;
	if (pid)
		try {
			tree = processTree(pid, process.pid, () => !exited);
		} catch {}
	const launched = !!tree?.identities().some((entry) => entry.pid === pid);
	try {
		if (launched && pid) onProcess?.(pid);
	} catch (error) {
		gate.end();
		throw error;
	}
	gate.end(launched ? "start\n" : undefined);
	return { child, tree, launched };
}
