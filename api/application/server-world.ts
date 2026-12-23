import { resolve } from "node:path";
import type { Config } from "../infrastructure/config";
import { sha256Hex } from "../infrastructure/digest";
import type { InferenceService } from "../domains/inference";
import {
	createWorldAssembly,
	defaultWorldJournalPath,
	resolveWorldCursorSecret,
	resolveWorldMode,
	WORLD_DEFAULT_SCOPE,
} from "./world/world";
import { isAdoptedAnswerInTransaction } from "../domains/dialogue";
import { createGoalsAssembly, GOALS_ACCESS } from "./world/goals-assembly";
import { createStewardAssembly } from "./world/steward-assembly";
import { createMemoryReviewAssembly } from "./world/memory-review";
import type { MemoryService } from "../domains/memory";
import { createWorldView, type StewardService } from "../domains/steward";
import type { Settings } from "../domains/settings";
import { WORLD_CURATE_PURPOSE } from "../domains/world";
import { agendaInterval } from "./agency/always-on-scope";
import { type ContinuityService } from "../domains/continuity";

type WorldInput = Parameters<typeof createWorldAssembly>[0];

/**
 * World as the server runs it. The mode is decided here, once, from the saved setting
 * `world.enabled` and the presence of World content (see `resolveWorldMode`): nothing when off;
 * lifecycle only for protect; with World ON the steward curates what the feeds received
 * (`assembly.curation`). World never starts a model call itself.
 */
export function assembleServerWorld(
	config: Config,
	deps: Pick<WorldInput, "store" | "conversation"> & {
		memory: WorldInput["memory"] &
			Pick<MemoryService, "blockedMessageIdsInTransaction">;
		/** Received input wakes the steward, which curates it. */
		steward: Pick<StewardService, "kickInTransaction">;
		dbPath: string;
		memoryJournalPath: string;
		continuity: ContinuityService;
	},
) {
	const { store, conversation, memory, steward } = deps;
	// An adopted answer is the only assistant input; blocked messages are never input.
	const intake = {
		isAdoptedAnswer: isAdoptedAnswerInTransaction,
		blockedMessageIds: (
			db: Parameters<typeof isAdoptedAnswerInTransaction>[0],
			ids: readonly string[],
		) => memory.blockedMessageIdsInTransaction(db, ids),
		onEventsReceived: (conversationIds: readonly string[]) =>
			store.write((db) => {
				for (const id of conversationIds) steward.kickInTransaction(db, id);
			}),
	};
	const mode = resolveWorldMode(store);
	return mode === "off"
		? undefined
		: createWorldAssembly({
				store,
				conversation,
				memory,
				mode,
				intake,
				journalPath: resolve(
					config.worldJournalPath ??
						defaultWorldJournalPath(deps.memoryJournalPath),
				),
				cursorSecret: resolveWorldCursorSecret({
					dbPath: deps.dbPath,
					keyDir: config.env.EUMENES_KEY_DIR,
					env: { EUMENES_WORLD_CURSOR_SECRET: config.worldCursorSecret },
				}),
				...(config.worldPollMs ? { pollMs: config.worldPollMs } : {}),
			});
}

/**
 * What keeps the conversation's memory: the steward, the goals it maintains and the World it
 * curates (World only when its setting or its content asks for it).
 */
export function assembleCuration(
	config: Config,
	deps: Omit<
		Parameters<typeof createStewardAssembly>[0],
		"worldResourceId" | "restMs" | "localMemoryReview"
	> &
		Omit<Parameters<typeof assembleServerWorld>[1], "steward"> & {
			memory: MemoryService;
			/** The saved settings the steward reads at each use: World's resource and the user's interval. */
			settings: { get(): Settings; onChange?(fn: () => void): () => void };
			inference: Pick<InferenceService, "checkCurationProfile">;
		},
) {
	const goals = createGoalsAssembly();
	// World wakes the steward after its intake, and the steward curates World: the kick is bound late.
	let kick: StewardService["kickInTransaction"] | undefined;
	const world = assembleServerWorld(config, {
		...deps,
		steward: { kickInTransaction: (db, id) => kick?.(db, id) },
	});
	const curationSettings = () => {
		const {
			world,
			larm,
			curationLarmProfile,
			curationLarmEpoch,
			historyTopicCuration,
		} = deps.settings.get();
		const larmKey = sha256Hex(
			JSON.stringify([
				larm.baseUrl,
				larm.audience,
				curationLarmProfile,
				curationLarmEpoch ?? 0,
			]),
		);
		return { world, larm, larmKey, curationLarmProfile, historyTopicCuration };
	};
	const { conversation, memory } = deps;
	const localCurationConnection = () => {
		const { larm, curationLarmProfile, larmKey } = curationSettings();
		return larm.baseUrl && curationLarmProfile ? larmKey : null;
	};
	const { localMemoryReview } = createMemoryReviewAssembly({
		memory,
		conversation,
		continuity: deps.continuity,
		now: Date.now,
		route: () => curationSettings().larmKey,
		canProject: () => localCurationConnection() !== null,
	});
	const reviewSubjects = () => {
		const settings = curationSettings().world;
		return settings.enabled ? (settings.reviewSubjects ?? []) : [];
	};
	const reviewRoute = () =>
		sha256Hex(JSON.stringify([curationSettings().larmKey, reviewSubjects()]));
	world?.documents.reviews.configure(
		reviewSubjects,
		(db, ids) => memory.blockedMessageIdsInTransaction(db, ids),
		(db) =>
			`${memory.forgetSeqInTransaction(db)}:${conversation.outboxHeadInTransaction(db)}`,
		reviewRoute,
	);
	conversation.topics.attach({
		ready: (db) => memory.readyInTransaction(db),
		enabled: (id) =>
			curationSettings().historyTopicCuration?.conversationId === id,
		blocked: (db, ids) => memory.blockedMessageIdsInTransaction(db, ids),
		confirmed: (db, id) => {
			const source = conversation.sourceInTransaction(db, id);
			return (
				source.state === "available" &&
				(source.message.role === "user" || isAdoptedAnswerInTransaction(db, id))
			);
		},
	});
	conversation.addCorrectHook((db, id) => conversation.topics.purge(db, [id]));
	conversation.addRetractHook((db, id) => conversation.topics.purge(db, [id]));
	memory.registerForgetPurge((db, purge) =>
		conversation.topics.purge(db, purge.messageIds),
	);
	const stewardAssembly = createStewardAssembly({
		...deps,
		localMemoryReview,
		logFile: () => config.logFile,
		worldResourceId: () => deps.settings.get().world.curationResourceId,
		localWorldRoute: (conversationId) => {
			const { world, larmKey } = curationSettings();
			return world.enabled &&
				world.localCuration &&
				(!conversationId ||
					!world.localCurationConversationId ||
					world.localCurationConversationId === conversationId)
				? sha256Hex(
						JSON.stringify([larmKey, world.localCurationConversationId]),
					)
				: null;
		},
		localWorldConversation: () =>
			curationSettings().world.localCurationConversationId,
		localTopics: () => {
			const { historyTopicCuration, larmKey } = curationSettings();
			return historyTopicCuration
				? {
						...historyTopicCuration,
						route: sha256Hex(JSON.stringify([larmKey, historyTopicCuration])),
					}
				: null;
		},
		localReview: () => {
			const subjects = reviewSubjects();
			return world && subjects.length
				? {
						scope: WORLD_DEFAULT_SCOPE,
						reviews: world.documents.reviews,
						route: reviewRoute(),
					}
				: null;
		},
		localCurationConnection,
		checkLocalCuration: (signal) => deps.inference.checkCurationProfile(signal),
		// The conversation rests once the user's own interval between the agent's utterances is past.
		restMs: () =>
			agendaInterval(deps.settings.get().agency.speechIntervalSec) * 1000,
		goals: { ops: goals.goals, access: GOALS_ACCESS },
		...(world
			? {
					world: {
						curation: world.curation,
						view: createWorldView({
							service: world.service,
							purpose: WORLD_CURATE_PURPOSE,
							scope: WORLD_DEFAULT_SCOPE,
						}),
						resumeForget: (forgetId: string) =>
							world.lifecycle.resumeForget(forgetId),
						scope: WORLD_DEFAULT_SCOPE,
					},
				}
			: {}),
	});
	const { steward } = stewardAssembly;
	kick = steward.kickInTransaction;
	const curationKey = () => {
		const { world, larmKey, historyTopicCuration } = curationSettings();
		return JSON.stringify([
			larmKey,
			historyTopicCuration,
			world.enabled,
			world.localCuration,
			world.localCurationConversationId,
			world.reviewSubjects,
		]);
	};
	let lastCurationKey = curationKey();
	deps.settings.onChange?.(() => {
		const next = curationKey();
		if (next === lastCurationKey) return;
		lastCurationKey = next;
		void deps.store
			.write((db) => {
				steward.localCurationRouteChangedInTransaction(db);
				steward.kickInTransaction(db);
			})
			.catch(() => {});
	});
	return { stewardAssembly, steward, goals, world };
}
