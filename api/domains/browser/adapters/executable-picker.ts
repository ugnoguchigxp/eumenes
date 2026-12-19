import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { createNativePathPicker } from "../../../infrastructure/native-path-picker";
import type { ExecutablePicker } from "../contracts/ports";

const execute = promisify(execFile);

/** The macOS file dialog; undefined elsewhere, where the path is typed in. */
export function createExecutablePicker(): ExecutablePicker | undefined {
	const pick = createNativePathPicker("application", "Braveを選んでください");
	if (!pick) return undefined;
	return async () => {
		const path = await pick().catch(() => {
			throw new Error("browser_browse_failed");
		});
		if (!path?.endsWith(".app")) return path;
		const name = await bundleExecutableName(path);
		return join(path, "Contents", "MacOS", name);
	};
}

async function bundleExecutableName(path: string) {
	try {
		const { stdout } = await execute(
			"plutil",
			[
				"-extract",
				"CFBundleExecutable",
				"raw",
				"-o",
				"-",
				join(path, "Contents", "Info.plist"),
			],
			{ encoding: "utf8", timeout: 5_000 },
		);
		const name = stdout.replace(/\n$/, "");
		if (!name || name.includes("/"))
			throw new Error("browser_executable_invalid");
		return name;
	} catch {
		throw new Error("browser_executable_invalid");
	}
}
