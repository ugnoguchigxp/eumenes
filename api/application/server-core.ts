import { dirname, join, resolve } from "node:path";
import { reportIdsInTransaction } from "../domains/dialogue";
import {
	createGoogleAccounts,
	googleProviderFromEnv,
	type GoogleProvider,
} from "../domains/google-accounts";
import {
	createAttitudeDataset,
	createLazyAttitudeStore,
} from "../domains/attitude-dataset";
import { createConversationService } from "../domains/conversation";
import { buildScratch } from "./scratch/scratch-composition";
import { createSettings } from "../domains/settings";
import {
	createInference,
	type InferenceLifecycle,
	createCloudAgents,
	createCodexHost,
	createConnectionModels,
} from "../domains/inference";
import { createQueue } from "../domains/queue";
import { LOCAL_CURATION_RESOURCE } from "../domains/steward";
import { createActivityRecorder } from "../domains/larm";
import { createTtsDictionary } from "../domains/tts-dictionary";
import { createServiceTests } from "../domains/service-tests";
import { openStore } from "../infrastructure/sqlite";
import { projectDatabasePath } from "./projects/storage-migration";
import { openProjectStorage } from "./projects/storage";
import type { Config } from "../infrastructure/config";
import { WEB_NOTE_RESOURCE } from "../domains/web-note";
import { createChanges } from "./events";
import { migrations } from "./migrations";

/** The store and the services every other group is built on: conversation, settings, inference, queue. */
export async function buildCore(
	config: Config,
	dependencies: { googleProvider?: GoogleProvider },
) {
	const { dbPath } = config;
	projectDatabasePath(dbPath); // Reject a collision before creating either file.
	const store = openStore(dbPath, migrations);
	const projectStorage = await openProjectStorage(store, dbPath).catch(
		async (error) => {
			await store.close();
			throw error;
		},
	);
	const changes = createChanges();
	const unlisten = [store, projectStorage.store].map((db) =>
		db.onCommit(() => changes.publish()),
	);
	const unsubscribeCommits = () => {
		for (const stop of unlisten) stop();
	};
	const scratch = buildScratch(dbPath);
	const conversation = createConversationService(store, {
		reportIdsInTransaction,
		requireOutbox: true,
		attachmentStored: scratch.attachmentStored,
	});
	const settings = await createSettings(store, { dbPath, env: config.env });
	const googleAccounts = createGoogleAccounts(store, {
		key: () => settings.derivedKey("google-accounts.credentials"),
		secureCookies: new URL(config.origin).protocol === "https:",
		provider:
			dependencies.googleProvider ??
			googleProviderFromEnv(config.env, config.origin),
	});
	const ttsDictionary = createTtsDictionary(store);
	const datasetPath = resolve(config.attitudeDatasetPath);
	const datasetStore = createLazyAttitudeStore(datasetPath);
	const attitudeDataset = createAttitudeDataset(datasetStore, datasetPath);
	await attitudeDataset.recover();
	// Monitoring reads these; the judge and embedding calls leave no attempt record of their own.
	const activity = {
		judge: createActivityRecorder(),
		embedding: createActivityRecorder(),
	};
	// Codex runs in a home of its own next to the database (see codex-home.ts), never the person's ~/.codex.
	const codexHost = createCodexHost(config.env, {
		executable: config.researchCodexExecutable,
		home: join(dirname(resolve(dbPath)), "codex-home"),
	});
	const connectionModels = createConnectionModels(settings, config.env, {
		store,
		codexHost,
	});
	const { recover, close, ...inference } = createInference(store, settings, {
		connectionModels,
		cloudAgents: createCloudAgents(config.env, { codexHost }),
		token: config.larmToken,
		providerHosts: config.larmProviderHosts,
		keepLarmConnection: true,
		speechText: ttsDictionary.apply,
		attitudeDataset,
		judgeActivity: activity.judge,
	});
	const inferenceLifecycle: InferenceLifecycle = { recover, close };
	const unsubscribeStatus = inference.onChange(() => changes.publish());
	const serviceTests = createServiceTests(
		store,
		settings,
		{ testResource: inference.testResource },
		{
			token: config.larmToken,
		},
	);
	const queue = createQueue(store, {
		resourceAliases: { "larm.llm": "inference.llm" },
		resources: {
			"vision.perception": 1,
			"inference.llm": 1,
			"inference.aux": 2,
			[LOCAL_CURATION_RESOURCE]: 1,
			"web.fetch": 6,
			// Research notes: Codex's own web search, a process of its own per run.
			[WEB_NOTE_RESOURCE]: 2,
		},
	});
	return {
		store,
		projectStorage,
		changes,
		unsubscribeCommits,
		conversation,
		scratch: scratch.store,
		settings,
		googleAccounts,
		ttsDictionary,
		datasetStore,
		attitudeDataset,
		inference,
		inferenceLifecycle,
		connectionModels,
		unsubscribeStatus,
		serviceTests,
		queue,
		activity,
	};
}
export type Core = Awaited<ReturnType<typeof buildCore>>;
