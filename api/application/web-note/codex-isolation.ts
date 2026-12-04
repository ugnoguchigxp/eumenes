import { mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCodexHome, type CodexRuntime } from "../../domains/inference";

/**
 * A Codex CLI that starts from nothing each call: a new, empty `CODEX_HOME` (only the person's login linked in), and
 * `exec --ephemeral --ignore-user-config --ignore-rules`, so none of the person's AGENTS.md, skills, config, rules,
 * memories or past threads reaches the turn and nothing of it is kept. The SDK's configuration API cannot pass these
 * CLI flags: a launcher adds them before the SDK's options without evaluating any of the prompt or arguments.
 */
export async function isolateCodex(
	temporary: string,
	runtime: CodexRuntime,
): Promise<{ command: string; env: Record<string, string> }> {
	const personalHome =
		runtime.env.CODEX_HOME ??
		(runtime.env.HOME ? join(runtime.env.HOME, ".codex") : null);
	const home = createCodexHome(
		join(temporary, "codex-home"),
		personalHome ? join(personalHome, "auth.json") : null,
	);
	await home.ready();
	const launcher = join(temporary, "codex");
	await writeFile(
		launcher,
		'#!/bin/sh\n[ "$1" = "exec" ] || exit 64\nshift\nexec "$EUMENES_ISOLATED_CODEX" exec --ephemeral --ignore-user-config --ignore-rules "$@"\n',
		{ mode: 0o700, flag: "wx" },
	);
	return {
		command: launcher,
		env: {
			...runtime.env,
			CODEX_HOME: home.path,
			EUMENES_ISOLATED_CODEX: runtime.command,
		},
	};
}

/**
 * The temporary directories of one kind of call, named with the backend's pid: `prepare` makes one, and `recover`
 * removes those a backend that is gone left behind.
 */
export function codexTemporaries(prefix: string) {
	const pattern = new RegExp(`^${prefix}([1-9][0-9]*)-[A-Za-z0-9]+$`, "u");
	const root = () => realpath(tmpdir());
	return {
		async prepare() {
			return mkdtemp(join(await root(), `${prefix}${process.pid}-`));
		},
		async recover() {
			const base = await root();
			for (const entry of await readdir(base, { withFileTypes: true })) {
				const match = pattern.exec(entry.name);
				if (!entry.isDirectory() || !match) continue;
				try {
					process.kill(Number(match[1]), 0);
				} catch (error) {
					if ((error as NodeJS.ErrnoException).code === "ESRCH")
						await rm(join(base, entry.name), {
							recursive: true,
							force: true,
						}).catch(() => {});
				}
			}
		},
	};
}
