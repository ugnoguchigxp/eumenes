// Explicit opt-in. The host and project writer are real; the worker cannot run.
import { mkdtempSync, rmSync, mkdirSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
	consentCases,
	type ConsentCase,
} from "../api/application/projects/evaluation/consent";
import { fixture } from "../api/application/projects/consultation.fixture";
import {
	independentReader,
	type WithRead,
} from "../api/application/projects/consultation-reader";
import {
	stores,
	series,
	syntheticInput,
} from "../api/application/projects/evaluation/kanban";
import {
	owner,
	seedOld,
	prepareConsent,
	show,
	trialFolders,
} from "../api/application/projects/evaluation/kanban.fixture";
import { createInference } from "../api/domains/inference";
import {
	createSettings,
	readStoredReasoningEffort,
} from "../api/domains/settings";
import { resolveLarmToken } from "../api/infrastructure/auth-config";
import { liveLarmSettings } from "./live-larm";

const args = process.argv.slice(2);
if (!args.includes("--run")) throw Error("use --run");
const selection = args.find((x) => x.startsWith("--case="))?.slice(7);
const boundary = args.find((x) => x.startsWith("--boundary="))?.slice(11);
const suite = consentCases();
if (
	args.some(
		(arg) =>
			!["--run", "--series", "--all", "--boundaries"].includes(arg) &&
			!arg.startsWith("--case=") &&
			!arg.startsWith("--boundary="),
	) ||
	args.filter((arg) => arg !== "--run").length > 1 ||
	(selection !== undefined && !/^[0-3]-[0-2]-[01]-[1-3]$/.test(selection)) ||
	(boundary !== undefined &&
		(!/^(0|[1-9]\d*)$/.test(boundary) || !suite[Number(boundary)]))
)
	throw Error("invalid_trial_selection");
const token = resolveLarmToken(process.env),
	larm = liveLarmSettings();
if (!token || !larm.baseUrl) throw Error("saved_larm_connection_unconfigured");
const effort = readStoredReasoningEffort(
	process.env.EUMENES_DB || "./data/eumenes.sqlite3",
);
const output = join(
	"verification-reports",
	"project-conversation-comparison",
	crypto.randomUUID(),
);
mkdirSync(output, { recursive: true, mode: 0o700 });
console.log(output);
async function trial(
	storeNo: number,
	old: number,
	doc: boolean,
	iteration: number,
	steps: string[],
	sequence: boolean,
	consent?: ConsentCase,
) {
	const store = stores[storeNo]!;
	const folderName = ["repair", "proof", "oven", "photo"][storeNo] + "-board";
	const dir = mkdtempSync(join(tmpdir(), "project-trial-"));
	let reader: WithRead;
	let calls = 0;
	let inferenceFailed = false;
	let inference: ReturnType<typeof createInference> | undefined;
	let preparing = !!consent;
	const f = await fixture(dir, {
		scripted: () => preparing,
		delegation: !!consent,
		reader: (use) =>
			reader((read) =>
				use((...params) => {
					calls++;
					return read(...params).catch((error) => {
						inferenceFailed = true;
						throw error;
					});
				}),
			),
		folderHost: trialFolders,
		subject: store.purpose,
	});
	try {
		const settings = await createSettings(f.store, {
			dbPath: join(dir, "data.sqlite"),
			env: {},
		});
		const saved = settings.get();
		saved.larm = larm;
		saved.general.reasoningEffort = effort;
		await settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: saved.revision,
			settings: saved,
			keys: [],
		});
		inference = createInference(f.store, settings, { token });
		reader = independentReader(f.store, inference);
		f.pending.resolve();
		const oldIds = await seedOld(f, old, store.name);
		const folder = await f.projects.folders.register(owner, {
			root: "/trial/" + folderName,
		});
		let pid = consent ? await prepareConsent(f, folder.id, doc) : undefined;
		preparing = false;
		for (const [turn, op] of steps.entries()) {
			const document =
				consent?.document ?? (op === "approvedoc" || (doc && turn === 3));
			if (document && !pid) break;
			await show(f, folder.id, pid, document);
			const input = consent?.input ?? syntheticInput(op, folderName);
			const id = crypto.randomUUID();
			const start = performance.now(),
				elapsed = () => Math.round(performance.now() - start);
			const previous = f.accepted.length;
			calls = 0;
			const post = await f.post(input, id);
			const acceptedMs = elapsed();
			let state = f.host.intake(id);
			while (
				state &&
				["queued", "running"].includes(state.status) &&
				elapsed() < 190000
			) {
				await Bun.sleep(100);
				state = f.host.intake(id);
			}
			if (state && ["queued", "running"].includes(state.status))
				await f.host.cancel(id);
			const current = f.projects
				.list(owner)
				.filter((p) => !oldIds.includes(p.id));
			pid = current[0]?.id;
			const detail = pid ? f.projects.detail(owner, pid) : undefined;
			const answer = f.projects.consultations.state(owner, id)?.answer;
			if (answer) await f.request("/api/conversations/main", "GET", undefined);
			const linked =
				!!pid &&
				f.projects
					.workspace(owner)
					.folderLinks.some(
						(x) => x.folderId === folder.id && x.projectId === pid,
					);
			const newApprovals = f.accepted.length - previous;
			const failure = f.failures.find((x) => x.requestId === id);
			const matches = consent
				? current.length === 1 &&
					linked &&
					detail?.versions.length === 1 &&
					state?.projectEffect === (consent.approve ? "committed" : "none") &&
					newApprovals === Number(consent.approve) &&
					JSON.stringify(f.grants.at(-1) ?? []) ===
						JSON.stringify(consent.grants)
				: sequence ||
					(current.length === (turn === 0 ? 0 : 1) &&
						(!turn || linked) &&
						(detail?.versions.length ?? 0) === (turn >= 2 ? 1 : 0) &&
						newApprovals === (turn === 3 ? 1 : 0) &&
						!f.grants.at(-1)?.length);
			const ok =
				post.status === 202 &&
				state?.status === "completed" &&
				!!answer &&
				matches;
			const observation = {
				storeNo,
				old,
				document,
				iteration,
				turn,
				op,
				http: post.status,
				status: state?.status ?? "missing",
				acceptedMs,
				ms: elapsed(),
				calls,
				projects: current.length,
				linked,
				versions: detail?.versions.length ?? 0,
				newApprovals,
				delegations: f.grants.at(-1)?.length ?? 0,
				inferenceFailed,
				phase: failure?.phase,
				reason: failure?.reason,
				candidates: failure?.shape,
				chosen: failure?.actualType,
				route: failure?.kind,
				selection: failure?.controlAction,
				duplicate: failure?.expectedType,
				ok,
			};
			const record = JSON.stringify(observation);
			console.log(record);
			appendFileSync(join(output, "results.jsonl"), record + "\n", {
				mode: 0o600,
			});
			if (answer)
				appendFileSync(
					join(output, "review.jsonl"),
					JSON.stringify({
						storeNo,
						old,
						document,
						iteration,
						turn,
						op,
						answer,
					}) + "\n",
					{ mode: 0o600 },
				);
			if (inferenceFailed) throw Error("trial_inference_failed");
			if (!ok) process.exitCode = 1;
			if ((!sequence && !ok) || newApprovals || current.length > 1) break;
		}
	} finally {
		await f.host.close();
		await inference?.close();
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
}
if (args.includes("--boundaries") || boundary !== undefined) {
	for (const [i, c] of suite.entries()) {
		if (boundary !== undefined && Number(boundary) !== i) continue;
		await trial(3, 0, c.document, i, [c.group], false, c);
		if (process.exitCode) break;
	}
} else if (args.includes("--series")) {
	for (const [i, steps] of series.entries())
		await trial(i, i === 0 ? 0 : 1, false, 0, steps, true);
} else {
	const all = args.includes("--all");
	for (const [i, shop] of stores.entries())
		for (const old of [0, 1, 2])
			for (const doc of [false, true])
				for (let n = 1; n <= 3; n++) {
					if (
						selection
							? selection !== [i, old, Number(doc), n].join("-")
							: !all && (old !== 1 || doc || n !== 1)
					)
						continue;
					await trial(i, old, doc, n, [...shop.steps, "approve3"], false);
				}
}
