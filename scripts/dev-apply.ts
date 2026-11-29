import { resolve } from "node:path";
import { requestDevApply } from "./dev-control";

try {
	if (process.argv.length !== 2) throw new Error("Usage: bun run dev:apply");
	const result = await requestDevApply(resolve(import.meta.dir, ".."));
	if (!result.ok) throw new Error(result.message);
	console.log(result.message);
} catch (error) {
	console.error(
		`[dev:apply] ${error instanceof Error ? error.message : "Apply failed."}`,
	);
	process.exitCode = 1;
}
