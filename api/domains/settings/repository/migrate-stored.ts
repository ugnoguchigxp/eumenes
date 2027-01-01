import type { Database } from "bun:sqlite";
import { effectiveBackground, settingsSchema } from "../contracts";

type Json = Record<string, unknown>;
/** The walk's former countries, and the towns that are no longer gone to: all are read as "nature". */
const formerLands: readonly unknown[] = [
	"auto",
	"coast",
	"hills",
	"forest",
	"plain",
	"mountain",
	"europe",
	"medina",
	"china",
];
/** Avatar themes that are gone. */
const retiredThemes: readonly unknown[] = ["retro-fps", "snow-globe", "ai-lab"];
const isObject = (v: unknown): v is Json =>
	typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * One-time migration of a stored settings document, applied before the strict parse:
 * - Managed Agents connections (a removed kind) go with their models; routes and the dedicated
 *   World model that pointed at them fall back to LARM.
 * - Claude Agent SDK connections get the explicit `auth` the key used to imply
 *   (a stored key or an env ref: "api-key"; nothing: "subscription").
 * - The removed Managed Agents fields are dropped.
 * - Drop obsolete language routing and voice-pair settings. Keep the selected TTS settings.
 * - The removed dedicated LLM selections (`subagent`, `agency.resourceId`, and `agency.searchResourceId`: the research
 *   model is fixed, user 2026-11-11) and the agency ON/OFF (`agency.enabled`: spontaneous speech is always on) are dropped: every inference
 *   other than World curation runs on the one LLM configured for the conversation.
 * - The removed `agency.thinkReasoning` (the background's own thinking level) is dropped: every call thinks at the one
 *   level `general.reasoningEffort` saves (absent: the default).
 * - The removed `agency.runtime` (the F host / always-on switch) is dropped: the always-on agenda is the only runtime.
 * - The removed `agency.idleSec` and `agency.maxUnanswered` (the F host's silence timer and run of unanswered speech;
 *   the agenda reads neither) are dropped.
 * - The removed `memory` section (the deep consolidation's time window) is dropped: the sleeping
 *   layer is gone.
 * - The removed `codingSupervision` section (instruction approval for the retired CLI runner) is dropped.
 * - Midnight selections follow batler; other retired or missing backgrounds use the default.
 * - The avatar's ribbons and its voyage through space became one choice, `general.avatarTheme`: ribbons that were
 *   "off" become the theme "none", and the short-lived `general.avatarSpace` switch becomes the theme "space".
 * - The retired avatar themes "retro-fps", "snow-globe" and "ai-lab" use the default theme; the
 *   lab's own time, season and weather are dropped.
 * - The walk's countries (any, coast, hills, forest, plain, mountain) became one land, "nature". The towns of Europe,
 *   the Islamic world and China are not gone to any longer (user 2026-12-31): "nature" too, and their areas are dropped.
 * - Speech has no fallback: a `larm-preferred` speech route becomes `larm-only`.
 * - The retired standalone router settings (`router`) and user-intent judge settings (`intent`) are dropped.
 * It is idempotent: a migrated document passes through unchanged.
 */
export function migrateStoredSettings(
	db: Database,
	raw: unknown,
): { document: unknown; removedConnectionIds: string[] } {
	if (isObject(raw)) {
		const {
			subagent: _subagent,
			codingSupervision: _coding,
			memory: _memory,
			...rest
		} = raw;
		if (isObject(rest.agency)) {
			const {
				resourceId: _resourceId,
				searchResourceId: _searchResourceId,
				enabled: _enabled,
				thinkReasoning: _thinkReasoning,
				runtime: _runtime,
				idleSec: _idleSec,
				maxUnanswered: _maxUnanswered,
				...agency
			} = rest.agency;
			rest.agency = agency;
		}
		if (
			isObject(rest.general) &&
			(rest.general.background === undefined ||
				rest.general.background === "glb-midnight" ||
				rest.general.background === "light-fairy" ||
				rest.general.background === "live2d-hiyori")
		)
			rest.general = {
				...rest.general,
				background: effectiveBackground(rest.general.background),
			};
		if (
			isObject(rest.general) &&
			(rest.general.avatarRibbons === "off" ||
				rest.general.avatarSpace !== undefined)
		) {
			const { avatarSpace, avatarRibbons, ...general } = rest.general;
			rest.general = {
				...general,
				...(avatarRibbons === "off" ? {} : { avatarRibbons }),
				avatarTheme:
					general.avatarTheme ??
					(avatarSpace === true
						? "space"
						: avatarRibbons === "off"
							? "none"
							: "ribbons"),
			};
		}
		if (
			isObject(rest.general) &&
			retiredThemes.includes(rest.general.avatarTheme)
		) {
			const { avatarTheme: _retired, ...general } = rest.general;
			rest.general = general;
		}
		if (isObject(rest.general)) {
			const {
				aiLabTime: _labTime,
				aiLabSeason: _labSeason,
				aiLabWeather: _labWeather,
				walkEuropeArea: _europe,
				walkMedinaArea: _medina,
				walkChinaArea: _china,
				...general
			} = rest.general;
			rest.general = general;
		}
		if (isObject(rest.general) && formerLands.includes(rest.general.walkLand))
			rest.general = { ...rest.general, walkLand: "nature" };
		raw = rest;
	}
	if (isObject(raw) && isObject(raw.larm)) {
		const {
			sentenceLanguageEnabled: _classification,
			sentenceLanguageProvider: _provider,
			englishSpeechEnabled: _routing,
			englishVoice: _voice,
			englishMasculineVoice: _masculineVoice,
			englishSpeed: _speed,
			...larm
		} = raw.larm;
		raw = { ...raw, larm };
	}
	if (isObject(raw)) {
		const { intent: _intent, router: _router, ...rest } = raw;
		if (rest.curationLarmProfile === undefined) {
			const world = rest.world;
			const wasLocal =
				isObject(rest.historyTopicCuration) ||
				(isObject(world) &&
					world.enabled === true &&
					(world.localCuration === true ||
						(Array.isArray(world.reviewSubjects) &&
							world.reviewSubjects.length > 0)));
			rest.curationLarmProfile =
				wasLocal && isObject(rest.larm) && typeof rest.larm.profile === "string"
					? rest.larm.profile
					: null;
		}
		raw = rest;
	}
	if (
		isObject(raw) &&
		isObject(raw.routes) &&
		isObject(raw.routes.tts) &&
		raw.routes.tts.mode === "larm-preferred"
	)
		raw = {
			...raw,
			routes: {
				...raw.routes,
				tts: { ...raw.routes.tts, mode: "larm-only" },
			},
		};
	if (!isObject(raw) || !Array.isArray(raw.connections))
		return { document: raw, removedConnectionIds: [] };
	const hasCredential = (c: Json) =>
		!!db
			.query("SELECT 1 FROM settings_credentials WHERE id=?")
			.get(`${String(c.id)}:${String(c.epoch)}`);
	const removed = new Set<string>();
	const connections: unknown[] = [];
	for (const c of raw.connections) {
		if (!isObject(c)) {
			connections.push(c);
			continue;
		}
		if (c.kind === "claude-managed-agents") {
			removed.add(String(c.id));
			continue;
		}
		const { agentId: _agentId, environmentId: _environmentId, ...rest } = c;
		if (rest.kind === "claude-agent-sdk" && rest.auth === undefined)
			rest.auth =
				rest.envRef || hasCredential(rest) ? "api-key" : "subscription";
		connections.push(rest);
	}
	const out: Json = { ...raw, connections };
	if (removed.size === 0) return { document: out, removedConnectionIds: [] };
	const removedResources = new Set<string>();
	if (Array.isArray(raw.resources))
		out.resources = raw.resources.filter((r) => {
			const drop = isObject(r) && removed.has(String(r.connectionId));
			if (drop) removedResources.add(String((r as Json).id));
			return !drop;
		});
	if (isObject(raw.routes))
		out.routes = Object.fromEntries(
			Object.entries(raw.routes).map(([purpose, route]) => {
				if (!isObject(route) || !removedResources.has(String(route.fallbackId)))
					return [purpose, route];
				return [
					purpose,
					{
						...route,
						fallbackId: null,
						mode:
							route.mode !== "cloud-only"
								? route.mode
								: purpose === "tts"
									? "larm-only"
									: "larm-preferred",
					},
				];
			}),
		);
	const world = raw.world;
	if (isObject(world) && removedResources.has(String(world.curationResourceId)))
		out.world = { ...world, curationResourceId: null };
	return { document: out, removedConnectionIds: [...removed] };
}

/**
 * Persists the migration at startup: the normalized document is saved and the credentials of the
 * removed connections are deleted (their epochs are raised so an in-flight snapshot is fenced).
 * A migrated document that still does not fit the schema fails here, loudly, instead of being saved.
 */
export function persistStoredMigration(db: Database) {
	const row = db
		.query("SELECT document FROM settings_document WHERE id=1")
		.get() as { document: string } | null;
	if (!row) return;
	const before = JSON.parse(row.document) as unknown;
	const { document, removedConnectionIds } = migrateStoredSettings(db, before);
	if (JSON.stringify(document) === JSON.stringify(before)) return;
	db.query("UPDATE settings_document SET document=? WHERE id=1").run(
		JSON.stringify(settingsSchema.parse(document)),
	);
	for (const id of removedConnectionIds) {
		const epoch = (before as { connections: Json[] }).connections.find(
			(c) => c.id === id,
		)?.epoch;
		db.query("DELETE FROM settings_credentials WHERE id LIKE ?").run(`${id}:%`);
		db.query(
			"INSERT INTO settings_connection_epochs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET epoch=MAX(epoch,excluded.epoch)",
		).run(id, (typeof epoch === "number" ? epoch : 0) + 1);
	}
}
