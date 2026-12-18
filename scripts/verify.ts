import {
	closeSync,
	constants,
	existsSync,
	mkdirSync,
	openSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { flock } from "../api/infrastructure/flock";
import { allSourceFiles, checkBoundariesAndUnused } from "./boundaries";
import { closure } from "./domains";
import { checkFixedNames } from "./fixed-names";
import { testInventory } from "./test-inventory";
import {
	createReport,
	distRevision,
	executeVerification,
	type VerificationReport,
	type VerificationStep,
} from "./verification-run";
import {
	groupTests,
	parseSelection,
	integrationTestFiles,
	selectionPaths,
	sourceFiles,
	staticSelectionPaths,
	testCommand,
	testPattern,
	type TestRunner,
} from "./verification-selection";
import {
	boundaryFindings,
	contextFindings,
	formatFindings,
	lintFindings,
	partition,
	sizeBudgetFindings,
	sqlBoundaryFindings,
	typecheckFindings,
	type Finding,
	type StaticScope,
} from "./verification-static";

const DS_CACHE_REL = "node_modules/.cache/eumenes-ds-verify.json";

function dsInputRevision(root: string): string {
	const hash = new Bun.CryptoHasher("sha256");
	const paths = [
		"packages/design-system/package.json",
		"packages/design-system/tsconfig.json",
		"packages/design-system/tsconfig.build.json",
		"packages/design-system/vite.config.ts",
		...sourceFiles(root, "packages/design-system/src"),
	]
		.filter((path) => existsSync(join(root, path)))
		.sort();
	for (const path of paths) {
		const content = readFileSync(join(root, path));
		hash.update(`${Buffer.byteLength(path)}:${path}:${content.length}:`);
		hash.update(content);
	}
	return hash.digest("hex");
}

function readDsCache(root: string): {
	inputRevision: string;
	distRevision: string;
} | null {
	try {
		const raw = JSON.parse(
			readFileSync(join(root, DS_CACHE_REL), "utf8"),
		) as Partial<{ inputRevision: string; distRevision: string }>;
		return raw.inputRevision && raw.distRevision
			? { inputRevision: raw.inputRevision, distRevision: raw.distRevision }
			: null;
	} catch {
		return null;
	}
}

function writeDsCache(
	root: string,
	data: { inputRevision: string; distRevision: string },
) {
	const path = join(root, DS_CACHE_REL);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify(data, null, "\t")}\n`);
}

function isDsUpToDate(root: string): {
	upToDate: boolean;
	inputRevision: string;
	currentDist?: string;
} {
	const inputRevision = dsInputRevision(root);
	const cache = readDsCache(root);
	if (!cache || cache.inputRevision !== inputRevision)
		return { upToDate: false, inputRevision };
	try {
		const currentDist = distRevision(join(root, "packages/design-system/dist"));
		return currentDist === cache.distRevision
			? { upToDate: true, inputRevision, currentDist }
			: { upToDate: false, inputRevision };
	} catch {
		return { upToDate: false, inputRevision };
	}
}

function runSyncOrThrow(root: string, args: string[], label: string) {
	const result = Bun.spawnSync([process.execPath, ...args], {
		cwd: root,
		stdio: ["inherit", "pipe", "pipe"],
	});
	const out = result.stdout.toString();
	const err = result.stderr.toString();
	if (out) process.stdout.write(out);
	if (err) process.stderr.write(err);
	if (result.exitCode !== 0)
		throw new Error(`${label} failed (${result.exitCode})`);
}

export function verificationPlan(
	root: string,
	directory: string,
	report: VerificationReport,
): VerificationStep[] {
	const { all, selected } = report.scope;
	const selection = parseSelection(
		all ? ["--all"] : selected.flatMap((domain) => ["--domain", domain]),
	);
	const paths = selectionPaths(selection.selected);
	const staticPaths = staticSelectionPaths(selection.selected);
	const scope: StaticScope = {
		all,
		domains: selection.selected,
		paths: staticPaths,
	};
	const plan: VerificationStep[] = [];
	const command = (name: string, args: string[]) =>
		plan.push({ name, command: [process.execPath, ...args] });
	/**
	 * A static check always covers the whole repository. Findings of the selection fail the step;
	 * the rest are warnings, so parallel work elsewhere does not block this run but stays visible.
	 */
	const check = (name: string, run: () => Finding[]) =>
		plan.push({
			name,
			action() {
				const { failing, outside } = partition(run(), scope);
				if (failing.length)
					throw new Error(failing.map((finding) => finding.text).join("\n"));
				return { warnings: outside.map((finding) => finding.text) };
			},
		});
	/** Runs a tool over the repository; a failure with no recognized finding fails as a whole. */
	const tool =
		(args: string[], parse: (output: string, exitCode: number) => Finding[]) =>
		(): Finding[] => {
			const result = Bun.spawnSync([process.execPath, ...args], { cwd: root });
			const output = `${result.stdout.toString()}${result.stderr.toString()}`;
			const findings = parse(output, result.exitCode);
			if (result.exitCode === 0 || findings.length) return findings;
			const tail = output.trim().split("\n").slice(-20).join("\n");
			return [
				{ text: `${args.join(" ")} failed (${result.exitCode})\n${tail}` },
			];
		};
	plan.push({
		name: "inventory",
		action() {
			const inventory = testInventory(root);
			writeFileSync(
				join(directory, "inventory.json"),
				JSON.stringify(inventory, null, 2) + "\n",
			);
		},
	});
	check("boundaries", () =>
		boundaryFindings(checkBoundariesAndUnused(allSourceFiles())),
	);
	check(
		"system-context",
		tool(["run", "context:check"], (output) => contextFindings(output, root)),
	);
	check("size-budget", tool(["scripts/size-budget.ts"], sizeBudgetFindings));
	check("fixed-names", () => checkFixedNames(root));
	check(
		"sql-boundaries",
		tool(["scripts/sql-boundaries.ts"], sqlBoundaryFindings),
	);
	// The domain table is generated for the whole repository; it belongs to no domain.
	check(
		"domain-docs",
		tool(["scripts/domain-docs.ts", "--check"], (output, exitCode) =>
			exitCode === 0 ? [] : [{ text: output.trim(), path: "docs/domains.md" }],
		),
	);
	check("format", tool(["run", "format:check"], formatFindings));
	check("lint", tool(["run", "lint", "--format", "unix"], lintFindings));
	let dsState: ReturnType<typeof isDsUpToDate> | undefined;
	const checkDsState = () => (dsState ??= isDsUpToDate(root));
	// Regular check includes stories/tests; build's tsconfig deliberately excludes them.
	// Skips re-running when packages/design-system inputs and dist match the verified cache.
	plan.push({
		name: "design-system typecheck",
		action() {
			if (checkDsState().upToDate) {
				console.log("[verify] design-system unchanged; reusing cached check");
				return;
			}
			runSyncOrThrow(
				root,
				["run", "--cwd", "packages/design-system", "typecheck"],
				"design-system typecheck",
			);
		},
	});
	plan.push({
		name: "design-system build",
		action() {
			const state = checkDsState();
			if (state.upToDate && state.currentDist) {
				console.log("[verify] design-system unchanged; reusing cached dist");
				report.build.inputRevision = report.revision;
				report.build.distAfterBuild = state.currentDist;
				return;
			}
			runSyncOrThrow(
				root,
				[
					"run",
					...(Bun.which("node") ? [] : ["--bun"]),
					"--cwd",
					"packages/design-system",
					"build",
				],
				"design-system build",
			);
			const builtDist = distRevision(join(root, "packages/design-system/dist"));
			writeDsCache(root, {
				inputRevision: state.inputRevision,
				distRevision: builtDist,
			});
			report.build.inputRevision = report.revision;
			report.build.distAfterBuild = builtDist;
		},
	});
	check(
		"typecheck",
		tool(["scripts/typecheck.ts", "--no-pretty", "--all"], typecheckFindings),
	);
	const tests = all
		? sourceFiles(root, "").filter(
				(path) =>
					testPattern.test(path) &&
					!path.startsWith("spec/verification/") &&
					!path.startsWith("tests/browser/") &&
					path !== "tests/acceptance/nl/driver.test.ts",
			)
		: [
				...paths
					.flatMap((path) => sourceFiles(root, path))
					.filter((path) => testPattern.test(path)),
				...integrationTestFiles(root, selection.selected),
			];
	const groups = groupTests(tests);
	if (!tests.length)
		plan.push({
			name: "tests",
			action() {
				throw new Error("No tests selected");
			},
		});
	for (const runner of Object.keys(groups) as TestRunner[]) {
		if (groups[runner].length)
			plan.push({
				name: `${runner} tests`,
				command: testCommand(runner, groups[runner]),
			});
	}
	// DS was already built before every consumer; do not rebuild shared dist here.
	if (all) {
		command("web build", ["x", "--no-install", "vite", "build"]);
		command("bundle-budget", ["scripts/bundle-budget.ts"]);
	}
	return plan;
}

if (import.meta.main) {
	let selection: ReturnType<typeof parseSelection>;
	try {
		selection = parseSelection(process.argv.slice(2));
	} catch (error) {
		console.error(String(error));
		process.exit(2);
	}
	const root = resolve(import.meta.dir, "..");
	const reports = join(root, "verification-reports");
	mkdirSync(reports, { recursive: true });
	const fd = openSync(
		join(reports, "verify.lock"),
		constants.O_CREAT | constants.O_RDWR,
		0o600,
	);
	if (flock(fd, 6) !== 0) {
		console.error("Another verification is running");
		closeSync(fd);
		process.exit(3);
	}
	let directory: string | undefined;
	try {
		const report = createReport(root, {
			all: selection.all,
			selected: selection.selected,
		});
		directory = join(reports, "runs", report.runId);
		mkdirSync(directory, { recursive: true });
		const dependencySet = [
			...new Set(
				selection.selected.flatMap((domain) => [
					...closure(domain, "api"),
					...closure(domain, "web"),
				]),
			),
		];
		const testDependencySet = [
			...new Set(
				selection.selected.flatMap((domain) => closure(domain, "test")),
			),
		];
		writeFileSync(
			join(directory, "selection.json"),
			JSON.stringify(
				{ selected: selection.selected, dependencySet, testDependencySet },
				null,
				2,
			),
		);
		console.log(
			`[verify] selected=${selection.selected.join(",")} dependencyClosure=${dependencySet.join(",")}`,
		);
		console.log(
			"[verify] Shared DesignSystem dist: do not overlap dev, browser tests or other builds; endpoint hashes cannot detect change-and-restore.",
		);
		let plan: VerificationStep[];
		try {
			plan = verificationPlan(root, directory, report);
		} catch (error) {
			plan = [
				{
					name: "plan",
					action() {
						throw error;
					},
				},
			];
		}
		process.exitCode = await executeVerification(root, reports, report, plan);
		const outsideWarnings = report.steps.reduce(
			(sum, step) => sum + (step.warnings?.length ?? 0),
			0,
		);
		if (outsideWarnings > 0) {
			console.log(
				`[verify] outside-scope warnings: ${outsideWarnings} (see verification-reports/runs/${report.runId}/report.json)`,
			);
		}
	} catch (error) {
		console.error(error);
		process.exitCode = 1;
	} finally {
		flock(fd, 8);
		closeSync(fd);
	}
}
