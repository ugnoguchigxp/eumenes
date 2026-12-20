import {
	samples,
	evaluateDecision,
} from "../api/application/projects/evaluation/decisions";
/** Backend only. Runs synthetic consultations without starting a server or opening ordinary conversations. */
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrations } from "../api/application/migrations";
import {
	independentReader,
	runScenario,
} from "../api/application/projects/evaluation/consultation";
import { pairs, pilot } from "../api/application/projects/evaluation/cases";
import { createInference } from "../api/domains/inference";
import {
	createSettings,
	readStoredReasoningEffort,
} from "../api/domains/settings";
import { openStore } from "../api/infrastructure/sqlite";
import { resolveLarmToken } from "../api/infrastructure/auth-config";
import { liveLarmSettings } from "./live-larm";

if (!process.argv.includes("--run")) throw new Error("use --run");
const routing = process.argv.includes("--decisions");
const selected = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const trials = (
	routing
		? ["C14" as const]
		: process.argv.includes("--all")
			? (Object.keys(pairs).filter((k) =>
					k.startsWith("D"),
				) as (keyof typeof pairs)[])
			: pilot
).flatMap((id) => (["A", "B"] as const).map((branch) => ({ id, branch })));
if (
	!routing &&
	selected.some((arg) => !trials.some((t) => arg === t.id + "-" + t.branch))
)
	throw new Error("invalid_pilot_case");
const token = resolveLarmToken(process.env);
const larm = liveLarmSettings();
if (!larm.baseUrl || !token)
	throw new Error("saved_larm_connection_unconfigured");
const effort = readStoredReasoningEffort(
	process.env.EUMENES_DB || "./data/eumenes.sqlite3",
);
const results = join(
	"verification-reports",
	"project-consultation",
	crypto.randomUUID(),
);
mkdirSync(results, { recursive: true });
console.log(results);
for (const { id, branch } of trials) {
	if (!routing && selected.length && !selected.includes(id + "-" + branch))
		continue;
	const dir = mkdtempSync(join(tmpdir(), "project-consult-"));
	const dbPath = join(dir, "pilot.sqlite");
	const store = openStore(dbPath, migrations);
	let inference: ReturnType<typeof createInference> | undefined;
	try {
		const settings = await createSettings(store, { dbPath, env: {} });
		const saved = settings.get();
		saved.larm = larm;
		saved.general.reasoningEffort = effort;
		await settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: saved.revision,
			settings: saved,
			keys: [],
		});
		inference = createInference(store, settings, { token });
		const withRead = independentReader(store, inference);
		if (id === "C14") {
			for (const sample of samples) {
				if (selected.length && !selected.includes(sample.name)) continue;
				const start = Date.now();
				const result = await withRead((read) =>
					evaluateDecision(read, sample, AbortSignal.timeout(160000)),
				);
				writeFileSync(
					join(results, sample.name + ".json"),
					JSON.stringify(result, null, 2),
					{ flag: "wx", mode: 0o600 },
				);
				console.log(
					sample.name,
					result.route.route,
					result.operation,
					Date.now() - start,
				);
			}
			break;
		}
		const start = Date.now();
		await withRead((read) =>
			runScenario(
				pairs[id](branch),
				read,
				(answer, index) => {
					// These are validated synthetic answers for manual scoring. Never log the provider response.
					writeFileSync(
						join(results, `${id}-${branch}-${index + 1}.json`),
						JSON.stringify(answer, null, 2),
						{ flag: "wx", mode: 0o600 },
					);
					console.log(id, branch, index + 1, Date.now() - start);
				},
				AbortSignal.timeout(370_000),
			),
		);
	} catch (e) {
		const code =
			e instanceof Error && /^[a-z_]{3,80}$/.test(e.message)
				? e.message
				: "project_pilot_failed";
		console.error(code);
		process.exitCode = 1;
	} finally {
		await inference?.close();
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
	if (process.exitCode) break;
}
