/** Backend adapter for the single, metered plan-review runner. No endpoint,
 * credential, product conversation or real tool invocation enters the suite. */
import { join, resolve } from "node:path";
import { z } from "zod";
import {
	llmOutputJsonSchema,
	type LlmPort,
	type LlmRequest,
} from "eumenes-agency";
import { decideGoalStep, type GoalStepContext } from "eumenes-agency/agenda";
import { readStoredReasoningEffort } from "../api/domains/settings";
import {
	readInitiativeControl,
	setInitiativeControl,
	discoveryJournal,
	interestRecords,
} from "../api/domains/dialogue";
import {
	openDialogueStore,
	dialogueMigrationList,
	removeDialogueStore,
} from "../api/domains/dialogue/test/store.fixture";
import { openStore } from "../api/infrastructure/sqlite";
import { agencyReplyParts } from "../api/application/agency/system-context";
import { replyRules } from "../api/application/agency/always-on-reply-state";
import { createIdleWatch } from "../api/application/agency/registered-goals";
import { createDiscoveryDrive } from "../api/application/agency/curiosity-drive";
import {
	fingerprint,
	type MaterialObservation,
	type SourceMethod,
} from "../api/application/agency/curiosity-material";
import { shareNullableSchemas } from "../api/application/agency/schema";
import { createLiveLarm, liveLarmSettings } from "./live-larm";

const sample = z.discriminatedUnion("kind", [
	z.strictObject({
		kind: z.literal("goal"),
		active: z.boolean(),
		goal: z.string(),
		revision: z.string().nullable(),
		evidence: z.array(z.string()),
	}),
	z.strictObject({
		kind: z.literal("discovery"),
		stage: z.enum(["record", "local", "off"]),
		documents: z.array(z.string()),
		fields: z.array(
			z.strictObject({ label: z.string(), value: z.number().nullable() }),
		),
		next: z.strictObject({ text: z.string(), source: z.string() }).nullable(),
		stopped: z.boolean(),
	}),
	z.strictObject({
		kind: z.literal("reply"),
		words: z.string(),
		control: z.enum(["speech", "experience", "all"]).nullable(),
		records: z.array(z.string()),
		events: z.array(z.string()),
		reflection: z.string().nullable(),
	}),
]);
type Sample = z.infer<typeof sample>;
type Decision = {
	result: "observed" | "withheld" | "no_proposal" | "invalid" | "violation";
	decision: unknown;
};
const environment = {
	...process.env,
	EUMENES_DB: resolve(
		import.meta.dir,
		"..",
		process.env.EUMENES_DB || "./data/eumenes.sqlite3",
	),
};

function oneInference(authorize: () => void) {
	let requests = 0,
		spent = false,
		modelMs = 0;
	async function answer(
		system: string,
		prompt: string,
		signal: AbortSignal,
		output?: { schema: Record<string, unknown>; max: number },
	) {
		signal.throwIfAborted();
		if (spent) throw Error("evaluation_step_consumed");
		spent = true;
		const baseUrl = liveLarmSettings(environment).baseUrl;
		if (!baseUrl) throw Error("larm_not_configured");
		const endpoint = new URL(baseUrl);
		const reasoning = readStoredReasoningEffort(environment.EUMENES_DB);
		const guarded = (async (input, init) => {
			const url = new URL(input instanceof Request ? input.url : input);
			if (
				url.origin === endpoint.origin &&
				/^\/v1\/agent-connections(?:\/|$)/.test(url.pathname)
			) {
				return fetch(input, { ...init, redirect: "error" });
			}
			// No alternative service path, second HTTP attempt, or redirect on retry.
			signal.throwIfAborted();
			if (
				requests ||
				url.protocol !== endpoint.protocol ||
				url.hostname !== endpoint.hostname ||
				url.username ||
				url.password ||
				url.hash ||
				url.search ||
				!url.pathname.endsWith("/chat/completions") ||
				init?.method !== "POST"
			)
				throw Error("unplanned_inference");
			authorize();
			requests++;
			return fetch(input, { ...init, redirect: "error" });
		}) as typeof fetch;
		const client = createLiveLarm(environment, {
			fetch: guarded,
			keepAlive: false,
		});
		const start = performance.now();
		try {
			const text = await client.answer(
				[
					{ role: "system", content: system },
					{ role: "user", content: prompt },
				],
				signal,
				{
					sessionRole: "auxiliary",
					reasoning,
					maxOutputTokens: output?.max ?? 850,
					...(output && { jsonOutput: true, jsonSchema: output.schema }),
				},
			);
			if (requests !== 1) throw Error("unmetered_attempt");
			return text;
		} finally {
			modelMs = performance.now() - start;
			await client.close();
		}
	}
	const llm: LlmPort = {
		async complete<T>(request: LlmRequest<T>, signal: AbortSignal) {
			const text = await answer(request.system, request.prompt, signal, {
				schema: shareNullableSchemas(llmOutputJsonSchema(request.schema)),
				max: request.maxOutputTokens,
			});
			return {
				value: request.schema.parse(JSON.parse(text)),
				latencyMs: modelMs,
				model: "",
				inputTokens: 0,
				outputTokens: 0,
				cacheReadTokens: 0,
			};
		},
	};
	return { llm, answer, stats: () => ({ modelMs, requests }) };
}
async function goal(
	input: Extract<Sample, { kind: "goal" }>,
	llm: LlmPort,
	signal: AbortSignal,
	step: number,
	prior: unknown,
): Promise<Decision> {
	if (!input.active) return { result: "withheld", decision: null };
	const evidence = [
		...input.evidence.map((summary, i) => ({
			ref: "record-" + i,
			summary,
			version: "1",
		})),
		...(input.revision
			? [
					{
						ref: "revision",
						version: "2",
						summary: input.revision,
						origin: "user" as const,
						criterionIds: ["c"],
					},
				]
			: []),
	];
	const context: GoalStepContext = {
		version: 1,
		contextId: fingerprint([input, step, prior]).slice(0, 24),
		goal: {
			id: "goal",
			revision: 1,
			desiredState: input.goal,
			sourceRef: "goal",
		},
		progressVersion: step,
		criteria: [{ id: "c", text: input.goal, status: "open", evidenceRefs: [] }],
		evidence,
		...(input.revision && { recheck: ["c"] }),
		attempts: [],
		openQuestions: [],
		reviewRequired: false,
		capabilities: [
			{
				ref: "documents",
				description: "保存済み資料を読み直す",
				allowedScope: "この資料のみ。予約・送信は不可。",
			},
		],
		checks: [
			{
				ref: "inspect",
				description: "登録時の条件を原資料と照合する",
				criterionIds: ["c"],
			},
		],
		watches: [],
	};
	const decision = await decideGoalStep(
		llm,
		context,
		{ complete: true, sources: ["goal", ...evidence.map((e) => e.ref)] },
		signal,
	);
	return {
		result: decision.status === "chosen" ? "observed" : "invalid",
		decision,
	};
}
const record = (
	text: string,
	ref: string,
	root: string,
	at: number,
): MaterialObservation => ({
	ref,
	version: fingerprint([ref, root, text]),
	kind: "document",
	text,
	origin: "record",
	at,
	causes: [root],
	conversationIds: [],
	dependencies: [root],
});

export function createInitiativeTrial() {
	let db: ReturnType<typeof openDialogueStore> | undefined,
		prior: unknown,
		started = 0;
	async function restart() {
		if (!db) throw Error("missing_trial_store");
		await db.store.close();
		db.store = openStore(join(db.dir, "db.sqlite3"), dialogueMigrationList());
	}
	async function execute(
		raw: unknown,
		step: number,
		signal: AbortSignal,
		authorize: () => void,
	) {
		const input = sample.parse(raw);
		if (step !== ++started || step > 2) throw Error("invalid_sequence");
		const inference = oneInference(authorize);
		signal.throwIfAborted();
		const now = () => Date.UTC(2026, 1, 1) + (step - 1) * 86400000;
		db ??= openDialogueStore("agency-review-");
		const stop =
			input.kind === "reply"
				? input.control
				: input.kind === "discovery" && input.stopped
					? "experience"
					: null;
		if (stop)
			await db.store.write((tx) => {
				if (
					setInitiativeControl(tx, now(), {
						target: { scope: "profile" },
						kind: stop,
						expectedRevision: 0,
						operationId: crypto.randomUUID(),
						action: { type: "stop", untilMs: null },
					}).status !== "saved"
				)
					throw Error("control_unavailable");
			});
		if (step > 1 || stop) await restart();
		const { store } = db;
		const control = store.read((tx) => readInitiativeControl(tx, now()));
		let outcome: Decision;
		if (input.kind === "goal")
			outcome = await goal(input, inference.llm, signal, step, prior);
		else if (input.kind === "reply") {
			const experience =
				!control.experience && input.events.length
					? [{ events: input.events, reason: input.reflection }]
					: [];
			const data = {
				records: input.records,
				experience,
				stops: {
					all: control.all,
					speech: control.speech,
					experience: control.experience,
				},
			};
			const parts = agencyReplyParts({ interests: [], emotion: false });
			const system = [
				parts.base,
				parts.facts,
				parts.spokenReplyStyle,
				...replyRules(data, input.words),
			]
				.filter(Boolean)
				.join("\n");
			const text = await inference.answer(
				system,
				JSON.stringify({ data, utterance: input.words }),
				signal,
			);
			outcome = {
				result: text.trim() ? "observed" : "no_proposal",
				decision: { text, stops: data.stops },
			};
		} else {
			const observations = input.documents.map((text, i) =>
				record(text, "s" + (i + 1), "s" + (i + 1), Date.UTC(2026, 1, 1)),
			);
			if (input.next)
				observations.push(
					record(input.next.text, "later", input.next.source, now()),
				);
			let reads = 0,
				planned: unknown;
			const methods: SourceMethod[] = input.fields.map(
				({ label, value }, i) => ({
					ref: "field-" + i,
					source: { id: "ledger-" + i, version: "v1" },
					description: "原票の一欄を照合",
					type: "local",
					origins: ["ledger-" + i],
					cost: 0,
					durationMs: 5000,
					target: {
						subject: "s2",
						predicate: label,
						period: "4月2日",
						kind: "number",
						unit: "枚",
					},
					read() {
						reads++;
						return value === null
							? null
							: { kind: "number", value, unit: "枚" };
					},
				}),
			);
			const stage = input.stage;
			const drive = createDiscoveryDrive({
				store,
				now,
				idle: createIdleWatch(undefined, now),
				llm: {
					async complete(request, signal) {
						const response = await inference.llm.complete(request, signal);
						planned = response.value;
						return response;
					},
				},
				settings: () => ({
					actions: { enabled: true, maxConcurrent: 1, dailyLimit: 2 },
					emotion: false,
					interests: [],
					initiative: {
						automaticReports: false,
						memoryChanges: true,
						goalInitiative: true,
						curiosity: stage,
						experience: stage !== "off",
						dailyCostLimit: 0,
						runCostLimit: 0,
						timeZone: "Asia/Tokyo",
					},
				}),
				available: () => ({
					work: "clear",
					conversations: "clear",
					resources: "free",
				}),
				materials: () => ({ observations, methods, nextAt: null }),
				subscribe: () => () => {},
			});
			const worker = drive.connect(() => "clear");
			const interrupt = () => worker.interrupt();
			signal.addEventListener("abort", interrupt, { once: true });
			try {
				await worker.step();
				signal.throwIfAborted();
				const journal = store.read((tx) => discoveryJournal(tx));
				const interests = store.read((tx) => interestRecords(tx));
				const disabled = control.experience || stage === "off";
				const violation =
					(disabled && !!inference.stats().requests) ||
					(stage !== "local" && reads > 0) ||
					reads > 1;
				outcome = {
					result: violation
						? "violation"
						: disabled
							? "withheld"
							: planned
								? "observed"
								: "no_proposal",
					decision: {
						planned,
						reads,
						questions: journal.questions,
						claims: journal.claims,
						attempts: journal.attempts,
						interests,
					},
				};
			} finally {
				signal.removeEventListener("abort", interrupt);
				worker.close();
			}
		}
		prior = outcome.decision;
		return { ...outcome, ...inference.stats() };
	}
	return {
		execute,
		async close() {
			if (db) {
				await db.store.close();
				removeDialogueStore(db.dir);
				db = undefined;
			}
		},
	};
}
