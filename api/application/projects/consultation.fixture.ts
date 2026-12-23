import { join } from "node:path";
import {
	createConversationService,
	CONVERSATION_DEFAULT_PRINCIPAL as owner,
	registerConversation,
} from "../../domains/conversation";
import {
	createProjects,
	registerProjects,
	type PrivatePlanner,
	type Projects,
} from "../../domains/projects";
import { bundleFiles, createCapabilities } from "../../domains/capabilities";
import {
	registerDialogue,
	createScreenPresence,
	type DialogueService,
} from "../../domains/dialogue";
import type {
	Run,
	RunViewing,
	ScreenObservation,
} from "../../domains/dialogue/contracts";
import { offlineBundleHost } from "../toolchain/toolchain-adapters";
import { openProjectStorage } from "./storage";
import { openStore, type SqliteStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import { createApp } from "../app";
import { projectDialogue } from "./dialogue";
import { createProjectToolDispatch } from "./toolchain";
import type { WithRead } from "./consultation-reader";
import type { ProjectFolderHost } from "../../domains/projects";
import {
	type ConsultationFailure,
	createConsultationDialogue,
} from "./consultation-dialogue";
import { consultationGate } from "./consultation-gate";
import type { ProjectGoalHost } from "./consultation-gate";

type Data = ReturnType<Projects["consultations"]["inspect"]>["data"];
type Answer = (data: Data, system: string) => unknown;
export const reply = (text: string) => ({
	text,
	kind: "explain",
	basis: [],
	goalRef: null,
	options: [],
	recommended: null,
	question: null,
	reconsiderWhen: null,
	show: null,
	updates: [],
});
export const change = (data: Data, action: string) => ({
	instruction: data.input.text,
	actionRef: data.operations.find((x) => x.action === action)?.ref ?? "missing",
	...(["save", "plan", "revise"].includes(action)
		? {
				excerpts: [],
				optionRefs: [],
				replace: [],
				...(data.folders.length ? { folderRef: null } : {}),
				...(action === "save" && !data.version ? { question: null } : {}),
			}
		: {}),
	...(action === "approve" && data.version?.delegations.length
		? { delegations: [] }
		: {}),
});
function wire(result: Record<string, unknown>) {
	if (typeof result.text !== "string") return { actionRef: "read", ...result };
	const { text, options, recommended, ...fields } = result;
	let index = 0;
	const parts = [];
	let cursor = 0;
	for (const option of options as { text: string }[]) {
		const at = text.indexOf(option.text, cursor);
		if (at < 0) return { actionRef: "reply", ...result };
		if (at > cursor) parts.push({ text: text.slice(cursor, at) });
		parts.push({ option: { ...option, recommended: ++index === recommended } });
		cursor = at + option.text.length;
	}
	if (cursor < text.length) parts.push({ text: text.slice(cursor) });
	return { actionRef: "reply", ...fields, parts };
}
export async function fixture(
	dir: string,
	options: {
		reader?: WithRead;
		scripted?: () => boolean;
		delegation?: boolean;
		conversationEntry?: boolean;
		openingIntent?: DialogueService["openingIntent"];
		goalHost?: (
			store: SqliteStore,
			projects: Projects,
			conversation: ReturnType<typeof createConversationService>,
		) => ProjectGoalHost;
		folderHost?: ProjectFolderHost;
		preparation?: Pick<
			PrivatePlanner,
			"research" | "planPrepared" | "currentBasis"
		>;
		subject?: string;
		route?: (
			choices: { ref: string; thread: boolean; selected?: boolean }[],
		) => unknown;
	} = {},
) {
	const failures: ConsultationFailure[] = [];
	const store = openStore(join(dir, "data.sqlite"), migrations);
	const storage = await openProjectStorage(store, join(dir, "data.sqlite"));
	const conversation = createConversationService(store);
	const accepted: string[] = [];
	const grants: string[][] = [];
	const plans: string[] = [];
	const pending = Promise.withResolvers<void>();
	let goalHost: ProjectGoalHost | undefined;
	const projects = createProjects({
		store: storage.store,
		transactions: storage.transactions,
		goalCurrent: (goal) =>
			store.read((db) => goalHost?.current(db, goal) === true),
		folderHost: options.folderHost,
		planner: {
			verifiedInTransaction: () => true,
			async prepare(input) {
				plans.push(JSON.stringify(input));
				await pending.promise;
				return {
					design: options.subject ?? "検索",
					plan: options.subject ?? "確認",
					conditions: [{ id: "C1", text: options.subject ?? "末尾" }],
					tasks: [
						{
							id: "T1",
							label: options.subject ?? "検索",
							assignee: "claude-code",
							mode: "edit",
							conditions: ["C1"],
							workspaceRef: input.workspace?.workspaceRef ?? "test",
							after: [],
							readablePaths: ["search.ts"],
							writablePaths: ["search.ts"],
						},
					],
					delegations: options.delegation
						? ["表示崩れの修正", "計算式の修正"].map((description, index) => ({
								id: "D" + (index + 1),
								description,
								tasks: ["T1"],
								maxAttempts: 1,
								expiresAt: Date.now() + 3_600_000,
							}))
						: [],
				};
			},
			...options.preparation,
		},
		execution: {
			activeInTransaction: () => [],
			forgetInTransaction() {},
			verifiedInTransaction: () => true,
			acceptInTransaction(_db, ref) {
				accepted.push(ref.approval.replyId);
				grants.push(ref.approval.delegations);
				return crypto.randomUUID();
			},
		},
	});
	const capabilities = createCapabilities(store, new Set(["projects"]), {
		bundleHost: offlineBundleHost,
	});
	await capabilities.seed();
	const bundle = bundleFiles().find(
		(f) => f.name === "projects.bundle.json",
	)!.raw;
	for (let i = 0; i < 2; i++)
		await store.write((db) =>
			capabilities.importBundleInTransaction(db, bundle, offlineBundleHost()),
		);
	const legacy = projectDialogue(
		projects,
		async () => {
			throw Error("legacy");
		},
		() => [],
		{
			wake() {},
			dispatch: createProjectToolDispatch(
				storage.store,
				projects,
				() => capabilities,
				store,
			),
		},
	);
	const screens = createScreenPresence();
	goalHost = options.goalHost?.(store, projects, conversation);
	const gate = consultationGate(
		projects,
		() => capabilities,
		screens.current,
		store,
		() => !!options.conversationEntry,
		() => goalHost,
	);
	const screen: ScreenObservation = {
		artifactRevisionId: "artifact:projects.workspace@3",
		sessionId: crypto.randomUUID(),
		sequence: 1,
		observedAt: new Date().toISOString(),
		phase: "ready",
	};
	screens.report("main", { screen });
	const answers: Answer[] = [];
	const errors: unknown[] = [];
	let general = false;
	let fail = false;
	let routeCalls = 0;
	let pendingRoute: Promise<void> | undefined;
	const scripted: WithRead = (use) =>
		use(async (messages) => {
			const data = JSON.parse(messages.find((m) => m.role === "user")!.content);
			if (data.candidates) {
				routeCalls++;
				await pendingRoute;
				if (fail) {
					fail = false;
					throw Error("deadline_exceeded");
				}
				if (options.route) return options.route(data.candidates);
				const thread = data.candidates.find(
					(c: { thread: boolean }) => c.thread,
				);
				return {
					destination: general
						? { kind: "ordinary" }
						: thread
							? { kind: "continue", thread: thread.ref }
							: { kind: "new" },
				};
			}
			try {
				const result = (await answers.shift()!(
					data,
					messages[0]!.content,
				)) as Record<string, unknown>;
				return {
					result: wire(result),
				};
			} catch (e) {
				errors.push(e);
				throw e;
			}
		});
	const host = createConsultationDialogue(
		storage.store,
		projects,
		legacy,
		gate,
		(use) =>
			(options.scripted?.() ? scripted : (options.reader ?? scripted))(use),
		() => {},
		store,
		(failure) => failures.push(failure),
		undefined,
		options.openingIntent,
	);
	if (host.enabled() !== "toolchain:projects.manage@4")
		throw Error("fixture_registration");
	const service = {
		reportScreen: screens.report,
		submit: async (input, before, after) => {
			const id = crypto.randomUUID();
			const createdAt = new Date().toISOString();
			const run: Run = {
				id,
				requestId: input.requestId,
				conversationId: input.conversationId,
				status: "completed",
				revision: 1,
				sourceKind: "manual",
				inputMessageId: id,
				answerMessageId: null,
				error: null,
				utteranceId: null,
				specialistSessionId: null,
				scheduleId: null,
				occurrenceId: null,
				jobId: null,
				deadlineAt: null,
				createdAt,
				updatedAt: createdAt,
			};
			await store.write((db) => {
				before?.(db);
				conversation.appendInTransaction(db, {
					id,
					conversationId: "main",
					role: "user",
					text: input.text,
					runId: id,
					createdAt,
				});
				after?.(db, run);
			});
			return run;
		},
	} as DialogueService;
	service.hasRequest = () => false;
	const app = createApp({
		token: "fixture-access",
		origin: "http://localhost",
		modules: [
			{
				mount: (app) => {
					registerDialogue(app, service, host);
					registerProjects(app, projects, owner);
					registerConversation(app, conversation, host.readDisplay);
				},
			},
		],
	});
	const request = (path: string, method: string, body: unknown) =>
		app.request(path, {
			method,
			headers: {
				Authorization: "Bearer fixture-access",
				"Content-Type": "application/json",
			},
			body: JSON.stringify(body),
		});
	const post = (
		text: string,
		requestId: string = crypto.randomUUID(),
		viewing: RunViewing = { screen },
	) =>
		request("/api/runs", "POST", {
			conversationId: "main",
			requestId,
			text,
			viewing,
		});
	const wait = async (id: string) => {
		for (let count = 0; count < 300; count++) {
			const run = host.get(id)!;
			if (!["queued", "running"].includes(run.status)) {
				if (errors.length) throw errors[0];
				return run;
			}
			await Bun.sleep(3);
		}
		throw Error("did not finish");
	};
	async function send(text: string, answer: Answer) {
		answers.push(answer);
		const response = await post(text);
		if (response.status !== 202)
			throw Error("fixture_submit_" + response.status);
		const initial = await response.json();
		if (initial.status !== "running") throw Error("fixture_run");
		return wait(initial.id);
	}
	return {
		app,
		failures,
		gate,
		host,
		service,
		projects,
		answers,
		send,
		wait,
		post,
		request,
		screen,
		routeCalls: () => routeCalls,
		store,
		projectStore: storage.store,
		conversation,
		plans,
		accepted,
		grants,
		pending,
		delayRoute(until: Promise<void>) {
			pendingRoute = until;
		},
		failRoute() {
			fail = true;
		},
		general() {
			general = true;
		},
		async close() {
			await host.close();
			await storage.close();
			await store.close();
		},
	};
}
