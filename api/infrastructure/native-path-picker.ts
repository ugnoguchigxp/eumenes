import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);
const pickExpressions = {
	folder: "choose folder with prompt (item 1 of argv)",
	application:
		"choose file with prompt (item 1 of argv) default location (path to applications folder)",
} as const;

/** Opens a picker on the Mac running Eumenes. Only the chosen path crosses the dialog boundary. */
export function createNativePathPicker(
	kind: keyof typeof pickExpressions,
	prompt: string,
) {
	if (process.platform !== "darwin") return undefined;
	const inline = [
		"on run argv",
		"activate",
		`return POSIX path of (${pickExpressions[kind]})`,
		"end run",
	].flatMap((line) => ["-e", line]);
	return async (signal?: AbortSignal) => {
		try {
			const { stdout } = await execute(
				"/usr/bin/osascript",
				[...inline, prompt],
				{
					encoding: "utf8",
					timeout: 5 * 60_000,
					maxBuffer: 16 * 1024,
					signal,
				},
			);
			return stdout.replace(/\n$/, "").replace(/\/$/, "");
		} catch (error) {
			if (signal?.aborted) return null;
			const stderr = (error as { stderr?: string }).stderr;
			if (stderr?.includes("(-128)")) return null;
			throw new Error("native_path_picker_failed");
		}
	};
}
