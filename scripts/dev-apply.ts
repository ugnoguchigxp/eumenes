import { resolve } from "node:path";
import { requestDevApply } from "./dev-control";

try {
	const args = process.argv.slice(2).filter((arg) => arg !== "--");
	if (args.length && (args.length !== 1 || args[0] !== "--web"))
		throw new Error("Usage: bun run dev:apply [-- --web]");
	const result = await requestDevApply(
		resolve(import.meta.dir, ".."),
		args.length ? "web" : "all",
	);
	if (!result.ok) throw new Error(result.message);
	console.log(result.message);
} catch (error) {
	console.error(
		`[dev:apply] ${error instanceof Error ? error.message : "Apply failed."}`,
	);
	process.exitCode = 1;
}
