import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { inspectCuriosity } from "./verify-curiosity";
import pinned from "../vendor/curiosity/manifest.json";

// Runtime support for the graph is optional. With no installation, typecheck
// exactly the same source against the pinned declarations, never an any stub.
// No executable module or tsconfig used by the running host is created.
const root = resolve(import.meta.dir, "..");
const installed = existsSync(join(root, "node_modules/eumenes-curiosity"));
async function declarations(dir: string) {
	const archive = await Bun.file(
		join(root, "vendor/curiosity", pinned.artifact),
	).bytes();
	const { files } = await inspectCuriosity(archive, pinned.sha256);
	for (const [path, file] of files) {
		if (path.startsWith("package/dist/") && path.endsWith(".d.ts"))
			await Bun.write(join(dir, path), file);
	}
	const project = join(dir, "tsconfig.json");
	await Bun.write(
		project,
		JSON.stringify({
			extends: join(root, "tsconfig.json"),
			compilerOptions: {
				paths: {
					"eumenes-curiosity": [join(dir, "package/dist/index.d.ts")],
					"eumenes-curiosity/graph": [
						join(dir, "package/dist/graph/index.d.ts"),
					],
					"eumenes-curiosity/search": [join(dir, "package/dist/search.d.ts")],
				},
			},
		}),
	);
	return project;
}

let dir: string | undefined;
try {
	const args = process.argv.slice(2);
	if (!installed) {
		const reports = join(root, "verification-reports");
		mkdirSync(reports, { recursive: true });
		dir = mkdtempSync(join(reports, "pinned-types-"));
		args.unshift("--project", await declarations(dir));
	}
	const result = Bun.spawnSync([process.execPath, "check", ...args], {
		cwd: root,
		stdout: "inherit",
		stderr: "inherit",
	});
	process.exitCode = result.exitCode ?? 1;
} finally {
	if (dir) rmSync(dir, { recursive: true, force: true });
}
