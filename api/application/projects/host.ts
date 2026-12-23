import { consultationGate, type ProjectGoalHost } from "./consultation-gate";
import { independentReader, type WithRead } from "./consultation-reader";
import { createConsultationDialogue } from "./consultation-dialogue";
import type { DialogueService } from "../../domains/dialogue";
import {
	closeProjectSession,
	createProjectOutput,
	createProjects,
	projectSessionMayRemain,
	projectSessionClosed,
	reserveProjectSessionOperation,
} from "../../domains/projects";
import {
	CONVERSATION_DEFAULT_PRINCIPAL,
	type ConversationService,
} from "../../domains/conversation";
import type { Capabilities } from "../../domains/capabilities";
import { createProjectToolDispatch } from "./toolchain";
import type { Config } from "../../infrastructure/config";
import type { ProjectStorage } from "./storage";
import { projectDialogue } from "./dialogue";
import { createProjectExecution } from "./execution";
import {
	plannedProjectSchema,
	projectModels,
	type ProjectControl,
} from "./models";
import { preparedPlanner } from "./prepared-planner";
import { prepareDevelopment, type Research } from "./preparation";
import { projectSessionPool } from "./session-pool";
import { projectRunners } from "./runner";
import { projectFolderHost } from "./folders";
import { dirname } from "node:path";
import { limitTrialWork } from "./first-edit-trial";
import { getLogger } from "../../infrastructure/logger";

export function createProjectHost(
	config: Config,
	storage: ProjectStorage,
	inference: ProjectControl,
	conversation: ConversationService,
	capabilities: () => Capabilities | null,
	options: {
		defaultAssignee?: () => "claude-code" | "codex-cli" | undefined;
		research?: Research;
		preparationRead?: WithRead;
		/** Only the isolated harness supplies its own admission. */
		admit?: Parameters<typeof projectSessionPool>[0]["admit"];
		observeSessionStorage?: Parameters<
			typeof projectSessionPool
		>[0]["observeStorage"];
	} = {},
) {
	const { main, store, transactions, workspaceOccupied } = storage;
	let goalHost: ProjectGoalHost | undefined;
	const output = createProjectOutput();
	const folderHost = projectFolderHost(config, process.cwd());
	const pool = projectSessionPool({
		dataRoot: dirname(config.dbPath),
		codexExecutable: () =>
			Bun.which(config.env.EUMENES_CODEX_WORK_EXECUTABLE ?? "codex") ??
			undefined,
		current: (ref) =>
			store.read((db) => projectSessionMayRemain(db, ref, Date.now())),
		retired: (ref) =>
			store.write((db) => closeProjectSession(db, ref, Date.now())),
		closed: (ref) => store.read((db) => projectSessionClosed(db, ref)),
		reserve: (ref, execution, input) =>
			store.write((db) =>
				reserveProjectSessionOperation(db, ref, execution, input, Date.now()),
			),
		admit: options.admit,
		observeStorage: options.observeSessionStorage,
	});
	const runners = projectRunners(
		config,
		(id, text) => {
			if (execution.mayPublish(id)) output.push(id, text);
		},
		(ref, projectId): string | undefined =>
			projects.folders.resolve(CONVERSATION_DEFAULT_PRINCIPAL, ref, projectId),
		pool,
	);
	const models = projectModels(config, main, inference, runners, {
		failed(reason) {
			getLogger("projects").warn("project.preparation_failed", {
				reason:
					reason instanceof Error && /^project_[a-z_]+$/.test(reason.message)
						? reason.message
						: reason instanceof Error && /^[a-z][a-z_]+$/.test(reason.message)
							? reason.message
							: reason instanceof Error
								? reason.name
								: "unavailable",
			});
		},
		...preparedPlanner({
			pool,
			defaultAssignee: options.defaultAssignee ?? (() => undefined),
			schema: plannedProjectSchema,
		}),
		research: prepareDevelopment(
			options.preparationRead ?? independentReader(main, inference, true),
			options.research,
		),
	});
	const execution = createProjectExecution({
		store,
		workspaceOccupied,
		projects: () => projects,
		runtime: limitTrialWork(
			runners.runtime,
			store,
			dirname(config.dbPath),
			(ref, id) =>
				projects.folders.resolve(CONVERSATION_DEFAULT_PRINCIPAL, ref, id),
		),
		dropOutput: output.drop,
	});
	const projects: ReturnType<typeof createProjects> = createProjects({
		store,
		transactions,
		output,
		folderHost,
		planner: models.planner,
		execution: execution.port,
		goalCurrent: (goal) =>
			main.read((db) => goalHost?.current(db, goal) === true),
	});
	const legacy = projectDialogue(
		projects,
		models.classify,
		(id) => conversation.get(id).messages.slice(-4),
		{
			wake: execution.wake,
			dispatch: createProjectToolDispatch(store, projects, capabilities, main),
		},
	);
	let ui:
		| (Pick<DialogueService, "screenOf"> &
				Partial<Pick<DialogueService, "specialistSession" | "openingIntent">>)
		| undefined;
	const gate = consultationGate(
		projects,
		capabilities,
		(cid, sid) => ui?.screenOf(cid, sid),
		main,
		(cid) => !!ui && !ui.specialistSession?.(cid),
		() => goalHost,
	);
	const dialogue = createConsultationDialogue(
		store,
		projects,
		legacy,
		gate,
		independentReader(main, inference),
		execution.wake,
		main,
		undefined,
		independentReader(main, inference, true),
		(...args) => {
			if (!ui?.openingIntent) throw new Error("project_intent_unavailable");
			return ui.openingIntent(...args);
		},
	);
	return {
		attachGoals(service: ProjectGoalHost) {
			goalHost = service;
		},
		attach(service: NonNullable<typeof ui>) {
			ui = service;
		},
		projects,
		dialogue,
		step: execution.step,
		register(
			workspace?: { workspaceRef: string; root: string },
			reserved: readonly string[] = [],
		) {
			folderHost.protect(workspace ? [...reserved, workspace.root] : reserved);
			const allowCodex = !!workspace;
			if (!workspace)
				workspace = { workspaceRef: "eumenes", root: process.cwd() };
			runners.register(workspace, allowCodex);
		},
		start() {
			void dialogue.recover();
			execution.start();
		},
		async close() {
			await dialogue.close();
			await execution.close();
			await pool.dispose();
			await runners.close();
		},
	};
}
