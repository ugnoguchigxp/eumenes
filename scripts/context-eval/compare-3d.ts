import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { configureLogging } from "../../api/infrastructure/logger";
import {
	cases3d,
	compareFixture,
} from "../../api/application/media/parametric3d-comparison.fixture";
import { resolveFormaCli } from "../../api/domains/parametric3d";
import { harnessSources } from "../../api/domains/dialogue/eval/context/experiment";
import {
	appendReportLine,
	buildManifest,
	createReportDir,
	freeze,
	sha256Hex,
	verifyFrozen,
	writeReportFile,
} from "../../api/domains/dialogue/eval/context/freeze";
import {
	comparisonLimits,
	evaluateCandidate,
	lanes,
	summarize,
	type Attempt,
} from "../../api/domains/dialogue/eval/reliability";
import type { Ctx } from "./commands";

function inputs(root: string) {
	const sources = (directory: string, pattern: RegExp) =>
		readdirSync(join(root, directory))
			.filter((f) => pattern.test(f))
			.map((f) => directory + "/" + f);
	const paths = [
		...harnessSources(root),
		"scripts/context-eval/compare-3d.ts",
		"bun.lock",
		".s11tnext/catalog.json",
		".s11tnext/catalog.generated.ts",
		"api/application/toolchain/toolchain.fixture.ts",
		"api/application/toolchain/toolchain-adapters.ts",
		"api/domains/dialogue/eval/reliability.ts",
		"api/domains/tool-runtime/contracts/adapters.ts",
		"api/domains/dialogue/contracts/collaboration-state.ts",
		"api/domains/dialogue/contracts/specialist.ts",
		"api/domains/capabilities/bundles/parametric3d.bundle.dormant.json",
		"api/domains/capabilities/test/parametric3d-verification.bundle.json",
		"api/domains/parametric3d/contracts/index.ts",
		"api/domains/parametric3d/index.ts",
		...sources("api/application/media", /^parametric3d-.*\.ts$/),
		...sources(
			"api/domains/dialogue/contexts/specialist-turn",
			/\.context\.toml$/,
		),
		...sources(
			"api/domains/dialogue/service",
			/^(specialist-|collaboration-).*\.ts$/,
		),
		...sources("api/domains/parametric3d/service", /\.ts$/),
		...sources(
			"api/domains/parametric3d/test",
			/^(reliability|verification).*\.ts$/,
		),
	];
	return paths.map((path) => ({ path, bytes: readFileSync(join(root, path)) }));
}

export async function compare3d(ctx: Ctx) {
	configureLogging({ level: "silent" });
	const forma = resolveFormaCli();
	if (!forma) throw new Error("forma_unavailable");
	const git = Bun.spawnSync(["git", "rev-parse", "HEAD"], {
		cwd: ctx.repoRoot,
	});
	if (git.exitCode !== 0) throw new Error("comparison_base_unknown");
	const baseCommit = git.stdout.toString().trim();
	const now = ctx.now(),
		experiment = "parametric3d-fixture";
	const current = () =>
		buildManifest({
			experiment,
			frozenAt: now.toISOString(),
			files: inputs(ctx.repoRoot),
		});
	const dir = createReportDir(ctx.outRoot, experiment, now);
	const { manifest } = freeze(dir, current());
	const runtime = {
		bun: Bun.version,
		formaSha256: sha256Hex(readFileSync(forma)),
	};
	const frozen = sha256Hex(JSON.stringify(manifest.files));
	const plan = {
		baseCommit,
		runtime,
		frozen,
		lanes,
		cases: cases3d,
		attempts: 1,
		split: "known",
		...comparisonLimits,
	};
	writeReportFile(dir, "plan.json", JSON.stringify(plan, null, 2) + "\n");
	const rows: Attempt[] = [];
	for (const lane of lanes)
		for (const item of cases3d) {
			const row = await compareFixture(item, lane);
			appendReportLine(dir, "attempts.jsonl", row);
			rows.push(row);
		}
	if (
		verifyFrozen(dir, current()).length ||
		sha256Hex(readFileSync(forma)) !== runtime.formaSha256
	)
		throw new Error("comparison_inputs_changed");
	const summary = Object.fromEntries(
		lanes.map((lane) => [lane, summarize(rows.filter((r) => r.lane === lane))]),
	);
	// This command cannot supply independent tasks, live or Web acceptance evidence.
	const decision = evaluateCandidate({
		known: cases3d,
		rows,
		mandatory: "hold",
		unseen: [],
		unseenRows: [],
	});
	writeReportFile(
		dir,
		"results.json",
		JSON.stringify({ frozen, summary, decision }, null, 2) + "\n",
	);
	ctx.log(dir);
}
