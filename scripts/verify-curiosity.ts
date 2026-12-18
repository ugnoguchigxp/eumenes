import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Preflight a supplied release without changing the application's lockfile or
// resolving anything in the producer checkout. No lifecycle scripts.
export async function inspectCuriosity(archive: Uint8Array, expected: string) {
	const sha256 = createHash("sha256").update(archive).digest("hex");
	if (sha256 !== expected) throw new Error("curiosity_checksum_mismatch");
	const files = await new Bun.Archive(archive).files();
	const required = [
		"package.json",
		"dist/index.js",
		"dist/index.d.ts",
		"distribution-manifest.json",
	];
	for (const file of required)
		if (!files.has("package/" + file))
			throw new Error("curiosity_file_missing");
	for (const file of files.keys()) {
		if (
			!/^package\/(?:package\.json|distribution-manifest\.json|LICENSE(?:\.md)?|README\.md|dist\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:js|d\.ts))$/.test(
				file,
			)
		)
			throw new Error("curiosity_unexpected_file");
	}
	const pkg = JSON.parse(await files.get("package/package.json")!.text());
	const manifest = JSON.parse(
		await files.get("package/distribution-manifest.json")!.text(),
	);
	const graph = pkg.exports?.["./graph"];
	const search = pkg.exports?.["./search"];
	const entries = search ? 3 : graph ? 2 : 1;
	const current = pkg.version === "0.4.1-rc.1" || pkg.version === "0.4.0";
	const graphAPI = current
		? "compileGraph,createCatalog,inspectGraph,measurementGraph,propositionId,reconcileGraph,reconcileIncremental,reconcilePartitioned,reviewEvidence,selectInquiry"
		: "inspectGraph,measurementGraph,propositionId,reconcileGraph,reviewEvidence,selectInquiry";
	if (
		pkg.name !== "eumenes-curiosity" ||
		typeof pkg.version !== "string" ||
		!pkg.version ||
		pkg.type !== "module" ||
		pkg.exports?.["."]?.types !== "./dist/index.d.ts" ||
		pkg.exports?.["."]?.default !== "./dist/index.js" ||
		Object.keys(pkg.exports).length !== entries ||
		(pkg.version === "0.2.0" && !graph) ||
		((pkg.version === "0.3.0" || current) && !search) ||
		(search &&
			(!graph ||
				Object.keys(search).length !== 2 ||
				search.types !== "./dist/search.d.ts" ||
				search.default !== "./dist/search.js" ||
				!files.has("package/dist/search.js") ||
				!files.has("package/dist/search.d.ts"))) ||
		(graph &&
			(Object.keys(graph).length !== 2 ||
				graph.types !== "./dist/graph/index.d.ts" ||
				graph.default !== "./dist/graph/index.js" ||
				!files.has("package/dist/graph/index.js") ||
				!files.has("package/dist/graph/index.d.ts"))) ||
		Object.keys(pkg.exports["."]).length !== 2 ||
		pkg.scripts ||
		pkg.workspaces ||
		pkg.imports ||
		[
			pkg.dependencies,
			pkg.peerDependencies,
			pkg.optionalDependencies,
			pkg.devDependencies,
			pkg.bundledDependencies,
			pkg.bundleDependencies,
		].some((d) => d && Object.keys(d).length)
	)
		throw new Error("curiosity_package_mismatch");
	if (
		manifest.package?.name !== pkg.name ||
		manifest.package?.version !== pkg.version ||
		manifest.contractVersion !== 1 ||
		!Array.isArray(manifest.exports?.["."]) ||
		manifest.exports["."].join(",") !== "evaluate,resolve" ||
		Object.keys(manifest.exports).length !== entries ||
		(search &&
			(!Array.isArray(manifest.exports["./search"]) ||
				manifest.exports["./search"].join(",") !==
					"createRuriEmbedder,createSearchIndex")) ||
		(graph &&
			(!Array.isArray(manifest.exports["./graph"]) ||
				manifest.exports["./graph"].join(",") !== graphAPI)) ||
		!Array.isArray(manifest.source?.files) ||
		!manifest.source.files.length ||
		manifest.source.sourceDigest !==
			createHash("sha256")
				.update(JSON.stringify(manifest.source.files))
				.digest("hex")
	)
		throw new Error("curiosity_contract_mismatch");
	// C7 emits a JS file and a declaration for each listed source. In
	// particular the dist/ prefix alone must not admit extra test modules.
	const modules = new Set<string>();
	for (const source of manifest.source.files) {
		if (
			typeof source?.path !== "string" ||
			!/^src\/(?:[\w-]+\/)*[\w-]+\.ts$/.test(source.path) ||
			typeof source.sha256 !== "string" ||
			!/^[\da-f]{64}$/.test(source.sha256) ||
			modules.has(source.path)
		)
			throw new Error("curiosity_source_mismatch");
		modules.add(source.path);
		const base = "package/dist/" + source.path.slice(4, -3);
		if (!files.has(base + ".js") || !files.has(base + ".d.ts"))
			throw new Error("curiosity_file_missing");
	}
	if (
		[...files.keys()].filter((file) => file.startsWith("package/dist/"))
			.length !==
		modules.size * 2
	)
		throw new Error("curiosity_unexpected_file");
	return { version: pkg.version as string, sha256, manifest, files };
}

/** Migration tests need both verified engines in one process. Extract
 * only the inspected graph runtime under separate caller-owned temp roots. */
export async function loadVerifiedGraph(
	archive: Uint8Array,
	expected: string,
	dir: string,
) {
	const { files } = await inspectCuriosity(archive, expected);
	for (const [file, body] of files)
		if (/^package\/dist\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.js$/.test(file))
			await Bun.write(join(dir, file), body);
	return (await import(
		join(dir, "package/dist/graph/index.js")
	)) as typeof import("eumenes-curiosity/graph");
}

export async function verifyCuriosity(path: string, expected: string) {
	const archive = readFileSync(path);
	const { version, sha256, manifest, files } = await inspectCuriosity(
		archive,
		expected,
	);
	const temp = mkdtempSync(join(tmpdir(), "curiosity-consumer-"));
	try {
		writeFileSync(join(temp, "package.tgz"), archive);
		writeFileSync(
			join(temp, "package.json"),
			JSON.stringify({
				private: true,
				type: "module",
				dependencies: { "eumenes-curiosity": "file:./package.tgz" },
			}),
		);
		const run = (args: string[]) => {
			const result = Bun.spawnSync([process.execPath, ...args], {
				cwd: temp,
				env: {
					PATH: process.env.PATH,
					HOME: temp,
					BUN_INSTALL_CACHE_DIR: join(temp, "cache"),
				},
				stdout: "pipe",
				stderr: "pipe",
			});
			if (result.exitCode !== 0)
				throw new Error(result.stderr.toString() + result.stdout.toString());
		};
		const install = [
			"install",
			"--offline",
			"--ignore-scripts",
			"--no-progress",
		];
		run(install);
		rmSync(join(temp, "node_modules"), { recursive: true });
		run([...install, "--frozen-lockfile"]);
		for (const [name, file] of files) {
			const installed = readFileSync(
				join(
					temp,
					"node_modules/eumenes-curiosity",
					name.slice("package/".length),
				),
			);
			if (!installed.equals(await file.bytes()))
				throw new Error("curiosity_installed_mismatch");
		}
		writeFileSync(
			join(temp, "consumer.ts"),
			`
			import {evaluate,resolve,type EvaluationInput,type LookupResult} from "eumenes-curiosity";
			import * as api from "eumenes-curiosity";
			${
				manifest.exports["./graph"]
					? `import * as graph from "eumenes-curiosity/graph";
			if(Object.keys(graph).sort().join(",") !== "${manifest.exports["./graph"].join(",")}") throw new Error("curiosity_graph_surface");`
					: ""
			}
			${
				manifest.exports["./search"]
					? `import * as search from "eumenes-curiosity/search";
			if(Object.keys(search).sort().join(",") !== "${manifest.exports["./search"].join(",")}") throw new Error("curiosity_search_surface");`
					: ""
			}
			if (Object.keys(api).sort().join(",") !== "evaluate,resolve") throw new Error("curiosity_public_surface");
			export function check(input:EvaluationInput,result:LookupResult) {
				const {limits,...current}=input;
				const evaluation=evaluate(input);
				if (evaluation.status==="candidate") return resolve({candidate:evaluation.candidate,current,result,limits});
			}
			if (typeof evaluate!=="function" || typeof resolve!=="function") throw new Error("curiosity_exports");
		`,
		);
		run([
			resolve(import.meta.dir, "../node_modules/typescript/bin/tsc"),
			"--strict",
			"--noEmit",
			"--skipLibCheck",
			"false",
			"--target",
			"es2022",
			"--module",
			"nodenext",
			"consumer.ts",
		]);
		run(["--no-install", "consumer.ts"]);
		return { version, sha256, manifest, files: files.size };
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	const [path, sha256] = process.argv.slice(2);
	if (!path || !sha256)
		throw new Error("bun scripts/verify-curiosity.ts <release.tgz> <sha256>");
	console.log(JSON.stringify(await verifyCuriosity(path, sha256), null, 2));
}
