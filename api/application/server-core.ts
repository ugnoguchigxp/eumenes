import { reportIdsInTransaction } from "../domains/dialogue";
import { dirname, join, resolve } from "node:path";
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
	backgroundInference,
	type BackgroundInference,
	type InferenceLifecycle,
	createCloudAgents,
	createCodexHost,
	createConnectionModels,
} from "../domains/inference";
import { createQueue } from "../domains/queue";
import { createActivityRecorder } from "../domains/larm";
import { createTtsDictionary } from "../domains/tts-dictionary";
import { createServiceTests } from "../domains/service-tests";
import {
	createWebResearch,
	createWebAcquisition,
	createWebCache,
	openWebCache,
} from "../domains/web-research";
import { getLogger } from "../infrastructure/logger";
import { openStore } from "../infrastructure/sqlite";
import type { Config } from "../infrastructure/config";
import { WEB_NOTE_RESOURCE } from "../domains/web-note";
import { createChanges } from "./events";
import { migrations } from "./migrations";
import { createCodexWebSearch } from "./toolchain/codex-web-search";
import { createWebReview } from "./toolchain/web-content-review";

const log = getLogger("server");

/** The store and the services every other group is built on: conversation, settings, inference, queue. */
export async function buildCore(
	config: Config,
	dependencies: { googleProvider?: GoogleProvider },
) {
	const { dbPath } = config;
	const store = openStore(dbPath, migrations);
	const changes = createChanges();
	const unsubscribeCommits = store.onCommit(() => changes.publish());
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
			"web.fetch": 6,
			// Research notes: Codex's own web search, a process of its own per run.
			[WEB_NOTE_RESOURCE]: 2,
		},
	});
	return {
		store,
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

/** Web research on its own cache database; an unopenable cache only disables caching. */
export function buildWebResearch(
	config: Config,
	core: Pick<Core, "store" | "queue" | "settings"> & {
		inference: BackgroundInference;
	},
) {
	const { store, queue, settings } = core;
	const inference = backgroundInference(core.inference);
	// v2: named migrations. The earlier file named them by position and is not read.
	const cachePath = resolve(
		join(dirname(config.dbPath), "cache/web-research-v2.sqlite3"),
	);
	let webCache: ReturnType<typeof createWebCache> | undefined;
	try {
		webCache = createWebCache(openWebCache(cachePath), { path: cachePath });
	} catch {
		log.warn("web.cache_unavailable", { reason: "cache_open_failed" });
	}
	return createWebResearch({
		store,
		queue,
		cache: webCache,
		review: createWebReview(store, inference, 120000),
		acquisition: createWebAcquisition({
			...(config.env.EUMENES_CODEX_WEB_SEARCH === "1"
				? {
						search: createCodexWebSearch(store, settings, inference),
						searchTimeoutMs: 30_000,
					}
				: {}),
			review: createWebReview(store, inference, 120000),
		}),
		acquisitionTimeoutMs: 30000,
	});
}
