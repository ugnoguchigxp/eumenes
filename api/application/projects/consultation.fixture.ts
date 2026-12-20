import { join } from "node:path";
import {
	createConversationService,
	CONVERSATION_DEFAULT_PRINCIPAL as owner,
	registerConversation,
} from "../../domains/conversation";
import {
	createProjects,
	registerProjects,
	type Projects,
} from "../../domains/projects";
import { bundleFiles, createCapabilities } from "../../domains/capabilities";
import { registerDialogue, type DialogueService } from "../../domains/dialogue";
import type { Run } from "../../domains/dialogue/contracts";
import { offlineBundleHost } from "../toolchain/toolchain-adapters";
import {openProjectStorage} from "./storage";
import { openStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import { createApp } from "../app";
import { projectDialogue } from "./dialogue";
import { createProjectToolDispatch } from "./toolchain";
import { createConsultationDialogue } from "./consultation-dialogue";
import { consultationGate } from "./consultation-gate";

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
	inputRef: data.input.ref,
	targetRef: data.targetRef,
	actionRef: data.operations.find((x) => x.action === action)?.ref ?? "missing",
	folderRef: null,
	excerpts: [],
	optionRefs: [],
	replace: [],
	question: null,
	delegations: [],
});
export async function fixture(dir: string) {
	const store = openStore(join(dir, "data.sqlite"), migrations);
	const storage=await openProjectStorage(store,join(dir,"data.sqlite"));
	const conversation = createConversationService(store);
	const accepted: string[] = [];
	const plans: string[] = [];
	const pending = Promise.withResolvers<void>();
	const projects = createProjects({
		store:storage.store,transactions:storage.transactions,
		planner: {
			verifiedInTransaction: () => true,
			async prepare(input) {
				plans.push(JSON.stringify(input));
				await pending.promise;
				return {
					design: "検索",
					plan: "確認",
					conditions: [{ id: "C1", text: "末尾" }],
					tasks: [
						{
							id: "T1",
							label: "検索",
							assignee: "claude-code",
							mode: "edit",
							conditions: ["C1"],
							workspaceRef: "test",
							after: [],
							readablePaths: ["search.ts"],
							writablePaths: ["search.ts"],
						},
					],
					delegations: [],
				};
			},
		},
		execution: {
			activeInTransaction: () => [],
			forgetInTransaction() {},
			verifiedInTransaction: () => true,
			acceptInTransaction(_db, ref) {
				accepted.push(ref.approval.replyId);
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
			dispatch: createProjectToolDispatch(storage.store, projects, () => capabilities,store),
		},
	);
	const gate = consultationGate(
		projects,
		() => capabilities,
		() => undefined,store,
	);
	const answers: Answer[] = [];
	const errors: unknown[] = [];
	let general = false;
	let fail = false;
	let pendingRoute: Promise<void> | undefined;
	const host = createConsultationDialogue(
		storage.store,
		projects,
		legacy,
		gate,
		(use) =>
			use(async (messages) => {
				const data = JSON.parse(
					messages.find((m) => m.role === "user")!.content,
				);
				if (data.candidates) {
					await pendingRoute;
					if (fail) {
						fail = false;
						throw Error("deadline_exceeded");
					}
					const thread = data.candidates.find(
						(c: { thread: boolean }) => c.thread,
					);
					return {
						route: general ? "ordinary" : "project",
						consultation: thread && !general ? "continue" : "new",
						targetRefs: thread && !general ? [thread.ref] : [],
					};
				}
				try {
					const result = (await answers.shift()!(
						data,
						messages[0]!.content,
					)) as Record<string, unknown>;
					return {
						result: {
							actionRef: "read" in result ? "read" : "reply",
							...result,
						},
					};
				} catch (e) {
					errors.push(e);
					throw e;
				}
			}),
		() => {},store,
	);
	if (host.enabled() !== "toolchain:projects.manage@3")
		throw Error("fixture_registration");
	const service = {
		submit: async (input, before, after) => {
			const id = crypto.randomUUID();
			const run = { id } as Run;
			await store.write((db) => {
				before?.(db);
				conversation.appendInTransaction(db, {
					id,
					conversationId: "main",
					role: "user",
					text: input.text,
					runId: id,
					createdAt: new Date().toISOString(),
				});
				after?.(db, run);
			});
			return run;
		},
	} as DialogueService;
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
	const post = (text: string, requestId: string = crypto.randomUUID()) =>
		app.request("/api/runs", {
			method: "POST",
			headers: {
				Authorization: "Bearer fixture-access",
				"Content-Type": "application/json",
			},
			body: JSON.stringify({ conversationId: "main", requestId, text }),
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
		host,
		service,
		projects,
		answers,
		send,
		wait,
		post,
		store,
		projectStore:storage.store,
		conversation,
		plans,
		accepted,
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
