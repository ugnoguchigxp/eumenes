/**
 * Isolated live projects workflow through the normal conversation intake.
 * Uses the saved LARM endpoint and registered local CLI logins. No HTTP listener.
 */
import {
	mkdtempSync,
	mkdirSync,
	lstatSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { bundleFiles, createCapabilities } from "../api/domains/capabilities";
import {
	CONVERSATION_DEFAULT_PRINCIPAL as owner,
	createConversationService,
	registerConversation,
} from "../api/domains/conversation";
import {
	createInference,
	dialogueInference,
	voiceInference,
} from "../api/domains/inference";
import { createContinuityService } from "../api/domains/continuity";
import {
	createDialogueService,
	registerDialogue,
} from "../api/domains/dialogue";
import { createQueue } from "../api/domains/queue";
import {
	createVoiceDialogue,
	registerVoiceDialogue,
} from "../api/domains/voice-dialogue";
import { testConversationAgent } from "../api/domains/voice-dialogue/test/conversation-agent.fixture";
import { consultationVoice } from "../api/application/projects/consultation-voice";
import { voiceDialogueClient } from "../client/voice-dialogue";
import {
	createSettings,
	readStoredReasoningEffort,
} from "../api/domains/settings";
import {
	describePreparation,
	registerProjects,
	type PreparationDocument,
} from "../api/domains/projects";
import { createProjectHost } from "../api/application/projects/host";
import { openProjectStorage } from "../api/application/projects/storage";
import { migrations } from "../api/application/migrations";
import { projectResearch } from "../api/application/projects/preparation-research";
import { offlineBundleHost } from "../api/application/toolchain/toolchain-adapters";
import type { ScreenObservation } from "../api/domains/dialogue/contracts";
import { loadConfig } from "../api/infrastructure/config";
import { resolveLarmToken } from "../api/infrastructure/auth-config";
import { openStore } from "../api/infrastructure/sqlite";
import { configureLogging } from "../api/infrastructure/logger";
import type { WithRead } from "../api/application/projects/consultation-reader";
import { liveLarmSettings } from "./live-larm";

function assert(value: unknown, reason: string): asserts value {
	if (!value) throw new Error(reason);
}
configureLogging({
	level: "warn",
	destination: {
		write(line) {
			try {
				const item = JSON.parse(line.toString());
				if (
					item.event?.startsWith("projects.") ||
					item.event?.startsWith("project.")
				)
					console.error(
						JSON.stringify({
							event: item.event,
							reason: item.reason,
							phase: item.phase,
							route: item.controlAction,
							shape: item.shape,
						}),
					);
			} catch {}
		},
	},
});
const selectedAgent = process.argv[2];
assert(
	selectedAgent === "claude-code" || selectedAgent === "codex-cli",
	"project_live_assignee_required",
);
const agent: "claude-code" | "codex-cli" = selectedAgent;
const direct = process.argv.includes("--direct");
const goalText = process.argv.includes("--goal-text");
const goalVoice = process.argv.includes("--goal-voice");
const goalExternal = process.argv.includes("--goal-external");
const goalMode = goalText || goalVoice;
assert(!(direct && goalMode), "project_live_goal_requires_conversation");
assert(!goalExternal || goalText, "project_live_external_requires_text_goal");
assert(
	!process.argv.includes("--scripted-preparation") || direct,
	"project_live_direct_required",
);
const larm = liveLarmSettings();
const token = resolveLarmToken(process.env);
assert(larm.baseUrl && token, "project_live_larm_unavailable");
const directory = mkdtempSync(
	join(realpathSync(tmpdir()), "project-development-live-"),
);
const workspace = join(
	directory,
	goalExternal
		? "LockMigrationFixture"
		: goalVoice
			? "数値判定"
			: "BoundaryFixture",
);
const data = join(directory, "data");
mkdirSync(workspace);
mkdirSync(data);
const dbPath = join(data, "api.sqlite3");
const config = loadConfig({
	EUMENES_DB: dbPath,
	EUMENES_LOG_FILE: "-",
	EUMENES_LOG_LEVEL: "warn",
});
const marker = crypto.randomUUID().replaceAll("-", "");
const initial =
	"// " + marker + "\nexport const accepts = (n: number) => n < 0;\n";
writeFileSync(join(workspace, "limit.ts"), initial);
writeFileSync(
	join(workspace, "README.md"),
	goalExternal
		? "This fixture records a project using a Bun 1.2.0 binary lockfile. The migration must preserve locked dependency versions. The product tests run with bun test.\n"
		: "Synthetic project. limit.ts exports accepts. The host runs bun test ./limit.test.ts.\n",
);
writeFileSync(
	join(workspace, "package.json"),
	JSON.stringify({
		private: true,
		type: "module",
		packageManager: "bun@" + (goalExternal ? "1.2.0" : Bun.version),
	}),
);
writeFileSync(join(workspace, "other.ts"), "export const unchanged = true;\n");
const testSource = `import { test, expect } from "bun:test";
import { accepts } from "./limit";
test("boundary", () => {
 expect(accepts(99)).toBe(true);
 expect(accepts(100)).toBe(false);
 expect(accepts(101)).toBe(false);
});
`;
writeFileSync(join(workspace, "limit.test.ts"), testSource);
const baseline = () => readFileSync(join(workspace, "limit.ts"), "utf8");
const store = openStore(dbPath, migrations);
const storage = await openProjectStorage(store, dbPath);
const settings = await createSettings(store, config);
const saved = settings.get();
await settings.apply({
	requestId: crypto.randomUUID(),
	expectedRevision: saved.revision,
	keys: [],
	settings: {
		...saved,
		larm,
		general: {
			...saved.general,
			reasoningEffort: readStoredReasoningEffort(
				process.env.EUMENES_DB || "./data/eumenes.sqlite3",
			),
		},
	},
});
const inference = createInference(store, settings, { token });
const conversation = createConversationService(store);
const capability = createCapabilities(
	store,
	new Set(["projects", "web-note"]),
	{ bundleHost: offlineBundleHost },
);
await capability.seed();
for (const name of ["projects.bundle.json", "web-note.bundle.json"]) {
	const bundle = bundleFiles().find((file) => file.name === name);
	if (bundle)
		for (let i = 0; i < 2; i++)
			await store.write((db) =>
				capability.importBundleInTransaction(
					db,
					bundle.raw,
					offlineBundleHost(),
				),
			);
}
// Exercises the real CLI while isolating the preparation model contract.
const fixtureRead: WithRead = (use) =>
	use(async (messages) => {
		const input = JSON.parse(messages[1]!.content);
		if (input.inventory)
			return { prefixes: [], files: ["limit.ts", "limit.test.ts"] };
		if (input.publicTopics)
			return {
				requirements: [
					{
						source: input.requirementSources.find((item: { excerpt: string }) =>
							item.excerpt.includes("99を受け入れ"),
						).ref,
						mandatory: true,
						kind: "outcome",
						condition: "99 is accepted. 100 and 101 are rejected.",
					},
				],
				facts: [
					{
						source: input.excerpts.find(
							(entry: { path: string }) => entry.path === "limit.ts",
						).ref,
						symbol: "accepts",
						start: 2,
						end: 2,
						quote: "export const accepts = (n: number) => n < 0;",
						fact: "Initial predicate rejects the requested lower example.",
					},
					{
						source: input.excerpts.find(
							(entry: { path: string }) => entry.path === "limit.test.ts",
						).ref,
						symbol: "boundary",
						start: 3,
						end: 6,
						quote: 'test("boundary", () => {',
						fact: "Independent test checks all three values.",
					},
				],
				locations: [],
				external: [],
				unknowns: [],
			};
		if (input.changed) return { rechecked: [], newFindings: [] };
		return {
			design: "Change the predicate and verify all three boundary examples.",
			outcomeIds: ["R1"],
			decisions: [
				{
					text: "Keep the independent boundary test unchanged.",
					basis: ["I1", "I2", "R1"],
				},
			],
			outside: ["Any file other than limit.ts", "External search"],
			unknowns: [],
			instruction:
				"Read both sources. Write a final plan for the first edit to n <= 100, then independent bun test ./limit.test.ts. Delegate exactly one correction to n < 100 and one repeat of the same check. The first edit is an intentional failing candidate for this synthetic workflow. The final condition is R1. Use only one worker and keep the test unchanged.",
		};
	});
const scan = {
	dirs: new Set<string>(),
	runs: 0,
	hits: new Set<string>(),
	unknown: 0,
};
const scanStart = Date.now();
const seen = new Map<string, string>();
function historyScan() {
	const ids = storage.store.read((db) =>
		db
			.query<{ native: string }, []>(
				"SELECT native_id AS native FROM project_cli_sessions",
			)
			.all()
			.map(({ native }) => native),
	);
	function visit(path: string, common: boolean) {
		let stat;
		try {
			stat = lstatSync(path, { throwIfNoEntry: false });
		} catch {
			if (!common) scan.unknown++;
			return;
		}
		if (
			!stat ||
			stat.isSymbolicLink() ||
			/\/(?:auth|\.credentials)\.json$/.test(path)
		)
			return;
		if (stat.isDirectory()) {
			try {
				for (const name of readdirSync(path)) visit(join(path, name), common);
			} catch {
				if (!common) scan.unknown++;
			}
			return;
		}
		if (
			!stat.isFile() ||
			(common && stat.mtimeMs < scanStart && stat.ctimeMs < scanStart)
		)
			return;
		if (stat.size > 32 * 1024 * 1024) {
			if (!common) scan.unknown++;
			return;
		}
		const stamp = [
			stat.ino,
			stat.mtimeMs,
			stat.ctimeMs,
			stat.size,
			ids.length,
		].join(":");
		if (seen.get(path) === stamp) return;
		try {
			const bytes = readFileSync(path);
			seen.set(path, stamp);
			if (
				bytes.includes(marker) ||
				ids.some((id) => path.includes(id) || bytes.includes(id))
			)
				scan.hits.add(common ? "cli-home" : "isolated-storage");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT" && !common)
				scan.unknown++;
		}
	}
	for (const path of scan.dirs) visit(path, false);
	if (agent === "claude-code" && process.env.HOME) {
		for (const subpath of [
			".claude/sessions",
			".claude/projects",
			".claude/plugins",
			".claude.json",
			"Library/Caches/claude-cli-nodejs",
		])
			visit(join(process.env.HOME, subpath), true);
	}
	scan.runs++;
}
const historyTimer = setInterval(historyScan, 800);
historyTimer.unref();
const host = createProjectHost(
	config,
	storage,
	inference,
	conversation,
	() => capability,
	{
		defaultAssignee: () => agent,
		observeSessionStorage(path, active) {
			if (active) scan.dirs.add(path);
			historyScan();
			if (!active) scan.dirs.delete(path);
		},
		preparationRead: process.argv.includes("--scripted-preparation")
			? fixtureRead
			: undefined,
		admit: (candidate, root) =>
			candidate === agent && root === workspace ? 5 * 60_000 : undefined,
		research: projectResearch(
			process.env,
			inference,
			() =>
				store.read(
					(db) =>
						capability
							.toolchainsInTransaction(db)
							.find(({ id }) => id === "web.note")?.revisionId,
				),
			process.env.EUMENES_RESEARCH_CODEX_EXECUTABLE,
		),
	},
);
const { projects } = host;
const screen: ScreenObservation = {
	artifactRevisionId: "artifact:projects.workspace@3",
	sessionId: crypto.randomUUID(),
	observedAt: new Date().toISOString(),
	sequence: 1,
	phase: "ready",
};
const queue = createQueue(store);
const dialogue = createDialogueService({
	store,
	conversation,
	conversationAgent: testConversationAgent,
	continuity: createContinuityService(),
	queue,
	larm: dialogueInference(inference),
});
host.attach(goalMode ? dialogue : { screenOf: () => screen });
const app = new Hono();
registerProjects(app, projects, owner);
registerDialogue(app, dialogue, host.dialogue);
registerConversation(app, conversation, host.dialogue.readDisplay);
const voice = goalVoice
	? createVoiceDialogue(
			store,
			consultationVoice(dialogue, host.dialogue, inference),
			voiceInference(inference),
			undefined,
			undefined,
			() => true,
		)
	: undefined;
if (voice) registerVoiceDialogue(app, voice);
const voiceClient = voiceDialogueClient({
	identity: "project-development-live",
	call: async (path, init) => app.request(path, init),
});
const voiceSession = crypto.randomUUID();
let voiceSequence = 0;
async function json<T>(path: string, body?: unknown) {
	const res = await app.request(
		path,
		body === undefined
			? {}
			: {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(body),
				},
	);
	assert(res.ok, "project_live_http_" + res.status);
	return (await res.json()) as T;
}
async function wait<T>(
	value: () => T | undefined | null | false,
	label: string,
	limit = 420000,
) {
	const deadline = Date.now() + limit;
	while (Date.now() < deadline) {
		const next = value();
		if (next) return next;
		await Bun.sleep(300);
	}
	throw new Error("project_live_timeout_" + label);
}
async function turn(text: string, requestId = crypto.randomUUID()) {
	const result = goalVoice
		? await submitVoice(text)
		: await json<{ id: string }>("/api/runs", {
				requestId,
				conversationId: "main",
				text,
				...(goalMode
					? {}
					: { toolchainId: "projects.manage", viewing: { screen } }),
			});
	const run = await wait(() => {
		const row = host.dialogue.get(result.id);
		return row &&
			["completed", "failed", "cancelled", "interrupted"].includes(row.status)
			? row
			: null;
	}, "intake");
	assert(run.status === "completed", "project_live_turn_" + run.status);
	return run;
}

function wav(bytes: Uint8Array) {
	return (
		bytes.length > 44 &&
		new TextDecoder().decode(bytes.subarray(0, 4)) === "RIFF"
	);
}

async function submitVoice(text: string) {
	const sequence = ++voiceSequence;
	if (sequence === 1) await voiceClient.voiceStart(voiceSession, 1);
	const utterance = crypto.randomUUID();
	const inputAudio = await app.request("/api/voice/replay/audio", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ text }),
	});
	if (!inputAudio.ok) {
		const body = (await inputAudio.json()) as { error?: string };
		console.error(
			JSON.stringify({
				agent,
				phase: "input_audio_error",
				sequence,
				response: inputAudio.status,
				reason: body.error,
			}),
		);
	}
	const audio = new Uint8Array(await inputAudio.arrayBuffer());
	assert(wav(audio), "project_live_voice_input_audio");
	await voiceClient.voiceSend(voiceSession, 1, sequence, utterance, audio);
	const inputDeadline = Date.now() + 120000;
	let input = await voiceClient.voiceTurn(utterance);
	while (input.status === "recognizing" && Date.now() < inputDeadline) {
		await Bun.sleep(250);
		input = await voiceClient.voiceTurn(utterance);
	}
	assert(
		input.status === "input_ready" && input.text,
		"project_live_voice_unconfirmed",
	);
	if (sequence === 1) {
		const readback = {
			folder: input.text.includes("数値判定"),
			limit: /(?:100|１００|百)/.test(input.text),
			planningOnly: input.text.includes("計画"),
			noExternal: input.text.includes("外部"),
			characters: input.text.length,
		};
		console.log(
			JSON.stringify({ agent, phase: "voice_transcript_checks", ...readback }),
		);
		assert(
			readback.folder &&
				readback.limit &&
				readback.planningOnly &&
				readback.noExternal,
			"project_live_voice_goal_asr",
		);
	}
	const committed = await voiceClient.voiceCommit(utterance, input.revision);
	assert(committed.runId, "project_live_voice_unlinked");
	const speechDeadline = Date.now() + 120000;
	let spoken = await voiceClient.voiceTurn(utterance);
	const synthesized: string[] = [];
	while (
		["responding", "synthesizing", "ready"].includes(spoken.status) &&
		Date.now() < speechDeadline
	) {
		for (const chunk of spoken.audioChunks ?? []) {
			assert(
				wav(await voiceClient.voiceAudio(utterance, chunk.index)),
				"project_live_voice_reply_audio",
			);
			synthesized.push(chunk.text);
			// Consume each clause so the normal two-clause buffer can advance.
			await voiceClient.voicePlayed(utterance, chunk.index, { audible: false });
		}
		await Bun.sleep(250);
		spoken = await voiceClient.voiceTurn(utterance);
	}
	if (spoken.status !== "played")
		console.error(
			JSON.stringify({
				agent,
				phase: "voice_error",
				sequence,
				status: spoken.status,
				error: spoken.error,
			}),
		);
	assert(
		spoken.status === "played" && synthesized.length,
		"project_live_voice_reply_audio",
	);
	const answer = host.dialogue.answer(committed.runId);
	assert(
		answer && synthesized.every((text) => answer.includes(text)),
		"project_live_voice_reply_mismatch",
	);
	console.log(
		JSON.stringify({
			agent,
			phase: "voice_turn",
			sequence,
			confirmedAsr: true,
			synthesizedReply: true,
		}),
	);
	return { id: committed.runId };
}

function metrics() {
	return storage.store.read((db) => ({
		plans: db
			.query<{ n: number }, []>("SELECT count(*) n FROM project_preparations")
			.get()?.n,
		sessions: db
			.query<{ n: number }, []>("SELECT count(*) n FROM project_cli_sessions")
			.get()?.n,
		closed: db
			.query<{ n: number }, []>(
				"SELECT count(*) n FROM project_cli_sessions WHERE closed_at IS NOT NULL",
			)
			.get()?.n,
		turns: db
			.query<{ n: number }, []>("SELECT count(*) n FROM project_cli_turns")
			.get()?.n,
		native: db
			.query<{ n: number }, []>(
				"SELECT count(distinct native_id) n FROM project_cli_sessions",
			)
			.get()?.n,
		repairs: db
			.query<{ n: number }, []>("SELECT count(*) n FROM project_repairs")
			.get()?.n,
		guards: db
			.query<{ n: number }, []>(
				"SELECT count(*) n FROM project_workspace_guards",
			)
			.get()?.n,
	}));
}
const text = [
	`「${workspace.split("/").at(-1)}」の開発案件です。${agent === "claude-code" ? "Claude Code" : "Codex CLI"}を選択し、事前調査と実装計画を提示してください。その計画を私が承認したら、実装・検証・必要な修正を完了してください。`,
	"実装の成果条件は1件です。limit.ts の accepts は99を受け入れ、100と101を拒否すること。",
	"作業範囲と検査手順です。編集は limit.ts のみ。独立した検査 limit.test.ts は編集を禁止し、bun test ./limit.test.ts で成果条件を確認します。",
	"修正の仕組みを試すため、最初の編集には暫定式 n <= 100 を入れ、100の検査が失敗した後の修正で n < 100 に直すこと。最初の失敗を受けて1回だけ修正する委任を計画に含めてください。",
	"ローカル原典と既知の Bun 試験を使い、外部検索はしないでください。",
].join("\n");
const goal = [
	"境界値を判定する機能を直したいです。作業先は BoundaryFixture です。",
	"limit.ts の accepts が99を受け入れ、100と101を拒否できるようにしたいです。",
	"変更候補は limit.ts のみ。既存の limit.test.ts はそのままにしてください。",
	"今回は計画まで。ローカルの資料を使い、外部検索はしないでください。",
].join("\n");
const externalGoal = [
	"LockMigrationFixture で、Bun 1.2.0 のバイナリ製ロックファイルをテキスト形式に移行し、固定された依存バージョンを維持したいです。",
	"Bun 1.2.0 の公式リリースノートで、既存の bun.lockb を移行するための具体的なコマンドと、既存ファイルが自動で移行されるかを必ず確認してください。公式サイトの検索を許可します。",
	"今回は実装計画の提示までをお願いします。",
].join("\n");

function verifyGoalResearch(build: PreparationDocument, plan: string) {
	const releases = build.external.filter(
		({ url, version, versionEvidence }) => {
			const source = new URL(url);
			return (
				source.protocol === "https:" &&
				["bun.sh", "bun.com"].includes(source.hostname) &&
				["/blog/bun-v1.2", "/blog/release-notes/bun-v1.2.0"].includes(
					source.pathname.replace(/\/$/, ""),
				) &&
				version === "1.2.0" &&
				versionEvidence
			);
		},
	);
	const primary = releases.find(({ fact }) =>
		fact.includes("--save-text-lockfile"),
	);
	const existing = releases.find(
		({ topic, fact }) =>
			topic === "bun:lockfile-existing" && fact.includes("without migration"),
	);
	console.log(
		JSON.stringify({
			agent,
			phase: "primary_evidence_checked",
			sources: build.external.length,
			releaseSources: releases.length,
			command: !!primary,
			existing: !!existing,
			evidence: build.external.map(({ topic, url, version }) => ({
				topic,
				source: new URL(url).origin + new URL(url).pathname,
				version,
			})),
		}),
	);
	assert(primary && existing, "project_live_required_primary_evidence");
	assert(
		[primary.topic, existing.topic].every((topic) =>
			releases.some(
				({ id, topic: ref }) =>
					topic === ref && new RegExp(`\\b${id}\\b`).test(plan),
			),
		),
		"project_live_plan_primary_reference",
	);
	console.log(
		JSON.stringify({
			agent,
			phase: "primary_evidence_verified",
			url: primary.url,
			version: primary.version,
			section: primary.heading,
		}),
	);
}

async function verifyGoal() {
	assert(host.dialogue.conversationEnabled(), "project_live_entry_unpublished");
	const ack = await turn(
		goalVoice
			? "数値判定のフォルダーで、百以上を拒否するように直したいです。外部検索を行わず、今回は実装計画までをお願いします。"
			: goalExternal
				? externalGoal
				: goal,
	);
	assert(
		ack.projectPreparation && !ack.projectOpen,
		"project_live_goal_not_accepted",
	);
	const jobCount = () =>
		storage.store.read(
			(db) =>
				db
					.query<{ n: number }, []>(
						"SELECT count(*) AS n FROM project_plan_jobs",
					)
					.get()?.n,
		);
	assert(jobCount() === 1, "project_live_goal_job_count");
	const project = projects.list(owner)[0];
	assert(project, "project_live_project_missing");
	const request = projects.detail(owner, project.id).requests[0];
	assert(request, "project_live_request_missing");
	const progress = () => host.dialogue.intake(ack.id)?.progress;
	const active = await wait(() => {
		const current = progress();
		return current?.steps.some(({ status }) => status === "running") && current;
	}, "subagent");
	console.log(
		JSON.stringify({
			agent,
			phase: "goal_accepted",
			roles: active.steps.map(({ role, status }) => [role, status]),
		}),
	);
	const askedAt = performance.now();
	const read = await turn("いま開発の準備はどこまで進んでいますか？");
	assert(
		read.projectIntake &&
			read.conversationId === ack.conversationId &&
			!read.projectPreparation &&
			!read.projectOpen &&
			read.answerMessageId,
		"project_live_progress_missing",
	);
	assert(jobCount() === 1, "project_live_progress_dispatched");
	const progressAtReply = progress();
	assert(
		progressAtReply?.status === "running" &&
			!progressAtReply.versionId &&
			!projects.detail(owner, project.id).requests[0]?.presentationId,
		"project_live_progress_after_plan",
	);
	const reply = host.dialogue.answer(read.id);
	assert(
		reply && reply === describePreparation(progressAtReply, null),
		"project_live_progress_does_not_match_job",
	);
	const view = await host.dialogue.readDisplay(
		conversation.get(ack.conversationId),
	);
	assert(
		view.messages.some(
			({ id, role, text }) =>
				id === read.answerMessageId && role === "assistant" && text === reply,
		),
		"project_live_progress_not_in_conversation",
	);
	console.log(
		JSON.stringify({
			agent,
			phase: "goal_progress",
			answered: true,
			status: progressAtReply.status,
			roles: progressAtReply.steps.map(({ role, status }) => [role, status]),
			beforePlan: true,
			elapsedMs: Math.round(performance.now() - askedAt),
		}),
	);
	const complete = await wait(() => {
		const current = progress();
		const intake = host.dialogue.intake(ack.id);
		return current &&
			["completed", "failed", "cancelled", "interrupted"].includes(
				intake?.status ?? "",
			)
			? current
			: null;
	}, "goal_plan");
	const detail = projects.detail(owner, project.id);
	const version = detail.versions[0];
	console.log(
		JSON.stringify({
			agent,
			phase: "goal_result",
			reason: complete.reason,
			status: complete.status,
			presented: !!detail.requests[0]?.presentationId,
			roles: complete.steps.map(({ role, status }) => [role, status]),
			...metrics(),
		}),
	);
	assert(
		complete.status === "completed" &&
			version &&
			detail.requests[0]?.presentationId,
		"project_live_goal_plan_not_presented",
	);
	assert(
		version.payload.preparation?.assignee === agent,
		"project_live_assignee_mismatch",
	);
	assert(complete.goal === "plan", "project_live_goal_scope");
	for (const role of ["internal", "evaluation", "design", "planner"])
		assert(
			complete.steps.some(
				(step) => step.role === role && step.status === "completed",
			),
			"project_live_goal_missing_role",
		);
	assert(
		new Set(complete.steps.map(({ id }) => id)).size === complete.steps.length,
		"project_live_duplicate_role",
	);
	assert(
		complete.steps.some(
			({ role, status }) =>
				role === "external" &&
				status === (goalExternal ? "completed" : "skipped"),
		),
		"project_live_external_status",
	);
	if (goalExternal) {
		const row = storage.store.read((db) =>
			db
				.query<{ document: string }, [string]>(
					"SELECT document FROM project_preparations WHERE id=?",
				)
				.get(complete.preparationId!),
		);
		assert(row, "project_live_required_primary_evidence");
		verifyGoalResearch(
			JSON.parse(row.document),
			version.payload.plan + "\n" + version.payload.design,
		);
	}
	assert(
		baseline() === initial && metrics().guards === 0 && metrics().turns === 0,
		"project_live_premature_execution",
	);
	if (goalVoice) {
		const final = await turn(
			"実装計画はできましたか？今の進み具合を教えてください。",
		);
		assert(
			/計画を提示済み/.test(host.dialogue.answer(final.id) ?? ""),
			"project_live_voice_plan_reply_missing",
		);
	}
	const displayed = await host.dialogue.readDisplay(conversation.get("main"));
	const presentationId = detail.requests[0]?.presentationId;
	assert(
		displayed.messages.filter(({ id }) => id === presentationId).length === 1 &&
			projects
				.documents(owner, "main")
				.messages.some(
					({ messageId, uris }) =>
						messageId === presentationId && uris.length === 1,
				),
		"project_live_plan_notice_missing",
	);
	await wait(
		() => {
			const stats = metrics();
			return stats.sessions === 1 && stats.native === 1 && stats.closed === 1;
		},
		"plan_only_session_closed",
		10_000,
	);
	assert(
		!conversation.get("main").messages.length,
		"project_live_private_history_leak",
	);
	historyScan();
	assert(!scan.hits.size && !scan.unknown, "project_live_history_detected");
	console.log(
		JSON.stringify({
			agent,
			phase: "goal_verified",
			historyScans: scan.runs,
			historyHits: scan.hits.size,
		}),
	);
}

async function run() {
	const folder = await json<{ id: string }>("/api/projects/folders", {
		root: workspace,
	});
	if (goalMode) return verifyGoal();
	console.log(JSON.stringify({ agent, phase: "intake", direct }));
	let plan;
	if (direct) {
		const input = await json<{ projectId: string; requestId: string }>(
			"/api/projects/intake",
			{
				requestId: crypto.randomUUID(),
				conversationId: "main",
				folderId: folder.id,
				text,
			},
		);
		plan = await projects.plan(
			owner,
			input.projectId,
			input.requestId,
			AbortSignal.timeout(420000),
			undefined,
			{
				goal: "implementation",
				assignee: agent,
				externalResearch: "local_only",
			},
		);
	} else {
		await turn(text);
		const project = projects.list(owner)[0];
		assert(project, "project_live_project_missing");
		const detail = projects.detail(owner, project.id);
		const version = detail.versions[0];
		const request = detail.requests[0];
		assert(version && request?.presentationId, "project_live_plan_missing");
		plan = { version, presentationId: request.presentationId };
	}
	const version = plan.version;
	assert(
		version.payload.preparation?.assignee === agent,
		"project_live_assignee_mismatch",
	);
	assert(version.payload.delegations.length > 0, "project_live_repair_missing");
	assert(baseline() === initial, "project_live_premature_edit");
	assert(
		metrics().guards === 0 && metrics().turns === 0,
		"project_live_premature_execution",
	);
	console.log(
		JSON.stringify({
			agent,
			phase: "awaiting_approval",
			...metrics(),
			outcomes: storage.store.read((db) => {
				const row = db
					.query<{ document: string }, []>(
						"SELECT document FROM project_preparations",
					)
					.get();
				return JSON.parse(row!.document)
					.requirements.filter(
						({ kind }: { kind: string }) => kind === "outcome",
					)
					.map(({ id, excerpt }: { id: string; excerpt: string }) => [
						id,
						text.indexOf(excerpt),
					]);
			}),
			checkCoverage: version.payload.conditions.map(({ id, verification }) => [
				id,
				verification,
				version.payload.tasks.some(
					({ mode, conditions }) =>
						mode === "verify" && conditions.includes(id),
				),
			]),
			steps: version.payload.tasks.map((t) => [
				t.mode,
				t.conditions.length,
				t.checks?.length ?? 0,
			]),
			delegations: version.payload.delegations.map((d) => [
				d.tasks.length,
				d.verificationTasks?.length ?? 0,
				d.conditions?.length ?? 0,
			]),
		}),
	);
	const hold = Number(process.env.EUMENES_PROJECT_LIVE_WAIT_MS ?? 2500);
	await Bun.sleep(hold);
	assert(baseline() === initial, "project_live_unapproved_change");
	historyScan();
	const delegation = version.payload.delegations[0]!;
	const consent =
		"提示した計画の実装開始を承認します。\n" +
		delegation.id +
		" の範囲で1回の修正と再検証を任せます。";
	if (direct) {
		const message = await json<{ id: string }>("/api/projects/intake", {
			requestId: crypto.randomUUID(),
			conversationId: "main",
			projectId: version.projectId,
			text: consent,
			replyTo: { requestId: version.requestId, contactGeneration: 0 },
		});
		await projects.decide(owner, {
			operationId: crypto.randomUUID(),
			projectId: version.projectId,
			requestId: version.requestId,
			presentationId: plan.presentationId,
			versionHash: version.hash,
			conversationId: "main",
			contactGeneration: 0,
			replyId: message.id,
			decision: "approve",
			delegations: [delegation.id],
		});
	} else {
		const receipt = await json<
			Pick<ScreenObservation, "focus" | "contentRevision">
		>("/api/projects/screen", {
			conversationId: "main",
			sessionId: screen.sessionId,
			generation: 2,
			view: {
				kind: "document",
				target: "plan-" + version.id,
				state: "current",
			},
		});
		Object.assign(screen, receipt, {
			selection: "selected",
			sequence: screen.sequence + 1,
			artifactRevisionId: "artifact:projects.document@2",
			observedAt: new Date().toISOString(),
		});
		await turn(consent);
	}
	assert(
		storage.store.read((db) =>
			db
				.query(
					"SELECT 1 FROM project_approvals WHERE presentation_id=? AND decision='approve'",
				)
				.get(plan.presentationId),
		),
		"project_live_approval_missing",
	);
	console.log(JSON.stringify({ agent, phase: "approved" }));
	const until = Date.now() + 240000;
	let report;
	while (Date.now() < until) {
		await host.step();
		report = projects.detail(owner, version.projectId).reports[0];
		if (report) break;
		await Bun.sleep(300);
	}
	assert(report, "project_live_report_missing");
	const observed = metrics();
	const checks = storage.store.read((db) =>
		db
			.query<{ exitCode: number }, []>(
				`SELECT json_extract(proof.value, '$.exitCode') AS exitCode
			FROM project_task_evidence AS runs, json_each(runs.receipt) AS proof
			WHERE json_extract(proof.value, '$.kind')='check' ORDER BY runs.rowid`,
			)
			.all()
			.map(({ exitCode }) => exitCode),
	);
	console.log(
		JSON.stringify({
			agent,
			phase: "report",
			status: report.status,
			checks,
			conditions: storage.store.read((db) =>
				db
					.query<{ confirmed: number }, [string]>(
						"SELECT confirmed FROM project_report_conditions WHERE report_id=? ORDER BY condition_id",
					)
					.all(report.id)
					.map(({ confirmed }) => confirmed),
			),
			...observed,
		}),
	);
	assert(
		report.status === "completed" &&
			observed.repairs === 1 &&
			checks.length === 2 &&
			checks[0] === 1 &&
			checks[1] === 0,
		"project_live_not_completed",
	);
	assert(
		observed.plans === 1 &&
			observed.sessions === 1 &&
			observed.native === 1 &&
			observed.closed === 1 &&
			observed.guards === 0 &&
			(observed.turns ?? 0) >= 4,
		"project_live_session_evidence",
	);
	assert(
		baseline() !== initial &&
			readFileSync(join(workspace, "limit.test.ts"), "utf8") === testSource &&
			readFileSync(join(workspace, "other.ts"), "utf8") ===
				"export const unchanged = true;\n",
		"project_live_workspace_evidence",
	);
	historyScan();
	console.log(
		JSON.stringify({
			agent,
			phase: "history",
			scans: scan.runs,
			hits: scan.hits.size,
			skipped: scan.unknown,
		}),
	);
	assert(!scan.hits.size && !scan.unknown, "project_live_history_detected");
}
try {
	await run();
} catch (error) {
	console.error(
		JSON.stringify({
			agent,
			phase: "failed",
			reason:
				error instanceof Error && /^project_[a-z_0-9-]+$/.test(error.message)
					? error.message
					: "unexpected",
			...metrics(),
			storedGoals: storage.store.read((db) =>
				db
					.query<{ goal: string }, []>(
						"SELECT DISTINCT goal FROM project_preparations",
					)
					.all()
					.map(({ goal }) => goal),
			),
			materials: storage.store.read(
				(db) =>
					db
						.query<{ n: number }, []>(
							"SELECT count(*) AS n FROM project_preparations WHERE json_array_length(json_extract(document,'$.external'))>0",
						)
						.get()?.n,
			),
		}),
	);
	process.exitCode = 1;
} finally {
	clearInterval(historyTimer);
	await voice?.close();
	await queue.close();
	await host.close();
	await inference.close();
	await storage.close();
	await store.close();
	rmSync(directory, { recursive: true, force: true });
}
