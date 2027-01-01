import { AsyncLocalStorage } from "node:async_hooks";
import {
	appendFileSync,
	chmodSync,
	existsSync,
	mkdirSync,
	renameSync,
	rmSync,
	statSync,
} from "node:fs";
import { dirname } from "node:path";
import type { BuildRevision } from "./build-revision";
import { jstIso } from "./jst-time";

/** The dialogue call site. Only used for timing and prefix comparisons. */
export const dialogueSteps = [
	"intake",
	"intake_history",
	"intake_repair",
	"intake_history_repair",
	"feature_selection",
	"fill",
	"reply",
	"after_tool",
	"joint",
] as const;
export type DialogueStep = (typeof dialogueSteps)[number];

// Only operational metadata crosses this boundary. Never pass request bodies,
// settings, provider responses, credentials, or raw Error objects to the log.
export interface LogFields {
	httpRequestId?: string;
	requestId?: string;
	runId?: string;
	jobId?: string;
	timerId?: string;
	operationId?: string;
	notificationId?: string;
	taskId?: string;
	workTaskId?: string;
	invocationId?: string;
	subjectId?: string;
	utteranceId?: string;
	sessionId?: string;
	/** A conversation screen (tab) of the Web, e.g. the one that plays sound. */
	screenId?: string;
	inferenceId?: string;
	attemptId?: string;
	stepId?: string;
	phase?: string;
	dialogueStep?: DialogueStep;
	controlSchema?: string;
	controlAction?: string;
	outputType?: string;
	outputCharacters?: number;
	/** A feeling label (e.g. an agency utterance's), never text. */
	emotion?: string;
	repairAttempt?: number;
	validationPath?: string;
	validationCode?: string;
	/** A rejected operation's repair note: a position and a rule, never a value. */
	repairHint?: string;
	/** A rejected output's broken points: the fields and kinds of break, a reply's measured length; never a value. */
	violations?: string;
	/** The form of an output the decoder rejected (empty, not_object, trailing_text, syntax); never its text. */
	shape?: string;
	expectedType?: string;
	actualType?: string;
	issueCount?: number;
	reportedIssueCount?: number;
	limit?: number;
	jsonOffset?: number;
	hitCount?: number;
	documentCount?: number;
	externalDocumentCount?: number;
	failureCount?: number;
	method?: string;
	route?: string;
	status?: string | number;
	purpose?: string;
	source?: string;
	reason?: string;
	kind?: string;
	freshness?: string;
	next?: string;
	durationMs?: number;
	/** The time limit that applied (ms). */
	limitMs?: number;
	/** LARM's own refusal code: a short identifier only (`unknown` otherwise), never its message. */
	larmCode?: string;
	/** A wait for LARM memory: Retry-After, tries scheduled, time waited and time to the next try (ms). */
	retryAfterMs?: number;
	waitCount?: number;
	waitedMs?: number;
	nextInMs?: number;
	bytes?: number;
	count?: number;
	/** Counts only. Provider tool descriptions and unverified names stay out of logs. */
	/** Process-local sequence of a Codex thread, unrelated to the provider's id. */
	sdkThreadSlot?: number;
	/** Time between a lease ending and the next acquisition, before any revert. */
	sdkThreadIdleMs?: number;
	/** Connection, lease, input preparation and turn events. No provider payloads. */
	sdkProcessMs?: number;
	sdkThreadMs?: number;
	sdkInputMs?: number;
	sdkAckMs?: number;
	sdkUserMessageMs?: number;
	sdkAgentMessageMs?: number;
	/** A router's mode (`shadow`, `on`) and the decision table's row it decided by. */
	mode?: string;
	row?: number;
	attempt?: number;
	generation?: number;
	port?: number;
	exitCode?: number;
	processSignal?: string;
	selectionId?: string;
	toolchainId?: string;
	/** Guidance delivery metadata. Situation values and SKILL text stay out of logs. */
	bindingRevisionId?: string;
	workRevision?: number;
	lastAttemptCount?: number;
	skillDigest?: string;
	recipeId?: string;
	decision?: string;
	outcome?: string;
	retrieval?: string;
	candidateCount?: number;
	/** Toolchain ids a search could not offer though named or standing, comma-separated. */
	unavailable?: string;
	profile?: string;
	sessionRole?: string;
	finishReason?: string;
	streamDone?: number;
	streamFailure?: string;
	ttftMs?: number;
	providerTtftMs?: number;
	providerPromptMs?: number;
	providerDecodeMs?: number;
	providerPromptTokens?: number;
	providerCachedTokens?: number;
	providerOutputTokens?: number;
	/** Effective context window reported by the SDK. */
	modelContextWindow?: number;
	reasoningChars?: number;
	totalMs?: number;
	/** voice.input_timing: the browser's side of speech end → transcript on screen. */
	audioMs?: number;
	asrMs?: number;
	llmMs?: number;
	ttsMs?: number;
	playbackMs?: number;
	playedCount?: number;
	preRollMs?: number;
	trailMs?: number;
	endToSegmentMs?: number;
	encodeMs?: number;
	uploadMs?: number;
	uploadToShownMs?: number;
	/** voice.chunk_gap: silence before a reply chunk, and how late its audio arrived. */
	chunkIndex?: number;
	gapMs?: number;
	fetchLateMs?: number;
	requestBytes?: number;
	droppedMessages?: number;
	promptTokens?: number;
	completionTokens?: number;
	cachedTokens?: number;
	/** The output tokens a model call was sent with, and what it asked for when the provider's reserve cut it. */
	maxTokens?: number;
	requestedMaxTokens?: number;
	omitted?: number;
	messageCount?: number;
	applied?: number;
	rejected?: number;
	requestedRejected?: number;
	/** Saved connection id (an opaque id, never a URL or credential). */
	connectionId?: string;
	/** LARM diagnostics: validated endpoint without credentials/query, opaque response IDs and lease deadline. */
	providerOrigin?: string;
	upstreamRequestId?: string;
	leaseExpiresAt?: number;
	bootEpoch?: string;
	configRevision?: string;
	/** Agent connection auth: `subscription` or `api-key`. */
	auth?: string;
	/** Billing path the call ran or would have run on. */
	billingPath?: string;
	/** Credential kinds the agent CLI reported (enum values, never the credential). */
	apiProvider?: string;
	apiKeySource?: string;
	tokenSource?: string;
	/** A conversation's opaque id (never its title or text). */
	conversationId?: string;
	/**
	 * The sections of one model input as `role:label:tokens:hash` joined by `|`: labels, estimated tokens and
	 * short hashes, never text. Longer than the limit, whole sections from the front and then `|…+N`.
	 */
	sections?: string;
	/** Opaque terminal event identity and file count (never text or file paths). */
	eventId?: string;
	seq?: number;
	fileCount?: number;
}
const keys = new Set<keyof LogFields>([
	"eventId",
	"seq",
	"fileCount",
	"conversationId",
	"sections",
	"connectionId",
	"providerOrigin",
	"upstreamRequestId",
	"leaseExpiresAt",
	"bootEpoch",
	"configRevision",
	"auth",
	"billingPath",
	"apiProvider",
	"apiKeySource",
	"tokenSource",
	"profile",
	"sessionRole",
	"finishReason",
	"streamDone",
	"streamFailure",
	"ttftMs",
	"providerTtftMs",
	"providerPromptMs",
	"providerDecodeMs",
	"providerPromptTokens",
	"providerCachedTokens",
	"providerOutputTokens",
	"modelContextWindow",
	"reasoningChars",
	"totalMs",
	"requestBytes",
	"droppedMessages",
	"promptTokens",
	"completionTokens",
	"cachedTokens",
	"maxTokens",
	"requestedMaxTokens",
	"audioMs",
	"asrMs",
	"llmMs",
	"ttsMs",
	"playbackMs",
	"playedCount",
	"preRollMs",
	"trailMs",
	"endToSegmentMs",
	"encodeMs",
	"uploadMs",
	"uploadToShownMs",
	"chunkIndex",
	"gapMs",
	"fetchLateMs",
	"omitted",
	"messageCount",
	"applied",
	"rejected",
	"requestedRejected",
	"selectionId",
	"toolchainId",
	"bindingRevisionId",
	"workRevision",
	"lastAttemptCount",
	"skillDigest",
	"recipeId",
	"decision",
	"outcome",
	"retrieval",
	"candidateCount",
	"unavailable",
	"httpRequestId",
	"requestId",
	"runId",
	"jobId",
	"timerId",
	"operationId",
	"notificationId",
	"taskId",
	"workTaskId",
	"invocationId",
	"subjectId",
	"utteranceId",
	"sessionId",
	"screenId",
	"inferenceId",
	"attemptId",
	"stepId",
	"phase",
	"dialogueStep",
	"controlSchema",
	"controlAction",
	"outputType",
	"outputCharacters",
	"emotion",
	"repairAttempt",
	"validationPath",
	"validationCode",
	"repairHint",
	"violations",
	"shape",
	"expectedType",
	"actualType",
	"issueCount",
	"reportedIssueCount",
	"limit",
	"jsonOffset",
	"hitCount",
	"documentCount",
	"externalDocumentCount",
	"failureCount",
	"method",
	"route",
	"status",
	"purpose",
	"source",
	"reason",
	"kind",
	"freshness",
	"next",
	"durationMs",
	"limitMs",
	"larmCode",
	"retryAfterMs",
	"waitCount",
	"waitedMs",
	"nextInMs",
	"bytes",
	"count",
	"sdkThreadSlot",
	"sdkThreadIdleMs",
	"sdkProcessMs",
	"sdkThreadMs",
	"sdkInputMs",
	"sdkAckMs",
	"sdkUserMessageMs",
	"sdkAgentMessageMs",
	"mode",
	"row",
	"attempt",
	"generation",
	"port",
	"exitCode",
	"processSignal",
]);
/** Internal stages of an operation with its own summary. Never serialized. */
type LogContext = LogFields & { debugComponents?: readonly string[] };
const scope = new AsyncLocalStorage<LogContext>();
const bootId = crypto.randomUUID();

/** A batch is written once this many characters are buffered. */
const FLUSH_BYTES = 64 * 1024;
/** Longest a buffered record waits before it is written. */
const FLUSH_INTERVAL_MS = 100;
/** Error and fatal records bypass the buffer so a crash right after them still leaves a trace. */
const URGENT_LEVEL = /"level":"(?:error|fatal)"/;

/** Where finished JSONL lines go. */
export interface LogDestination {
	write(line: string): void;
}

export interface RotatingLogFile extends LogDestination {
	/** Writes everything buffered, synchronously. */
	flush(): void;
	/** Flushes and detaches the sink from the process-exit flush. */
	close(): void;
}

const openSinks = new Set<RotatingLogFile>();
let exitHookInstalled = false;
function installExitHook() {
	if (exitHookInstalled) return;
	exitHookInstalled = true;
	// A synchronous flush on exit keeps the final records of a crash or shutdown.
	process.on("exit", () => {
		for (const sink of openSinks) sink.flush();
	});
}

/**
 * Size-rotated JSONL file. Records are buffered and written in batches (interval, size,
 * rotation, error-level record, `flush()` and process exit) instead of one syscall per record.
 */
export function rotatingLogFile(
	path: string,
	maxBytes = 10 * 1024 * 1024,
	backups = 4,
	options?: { now?: () => number },
): RotatingLogFile {
	let retryAt = 0; // 0 = healthy
	let backoffMs = 1_000;
	let size = 0;
	let buffer: string[] = [];
	let buffered = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const now = options?.now ?? Date.now;
	function notice(level: string, event: string) {
		process.stderr.write(
			JSON.stringify({
				time: jstIso(Date.now()),
				level,
				event,
				component: "logger",
				service: "eumenes",
				pid: process.pid,
				bootId,
				schemaVersion: 1,
			}) + "\n",
		);
	}
	function fail() {
		if (retryAt === 0) notice("error", "logging.file_unavailable");
		retryAt = now() + backoffMs;
		backoffMs = Math.min(backoffMs * 2, 60_000);
	}
	function recovered() {
		if (retryAt !== 0) notice("info", "logging.file_recovered");
		retryAt = 0;
		backoffMs = 1_000;
	}
	function prepare() {
		mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
		appendFileSync(path, "", { mode: 0o600 });
		chmodSync(path, 0o600);
		size = statSync(path).size;
	}
	function rotate() {
		rmSync(`${path}.${backups}`, { force: true });
		for (let n = backups - 1; n >= 1; n--)
			if (existsSync(`${path}.${n}`))
				renameSync(`${path}.${n}`, `${path}.${n + 1}`);
		renameSync(path, `${path}.1`);
		size = 0;
	}
	try {
		prepare();
	} catch {
		fail();
	}
	function flush() {
		if (timer !== undefined) clearTimeout(timer);
		timer = undefined;
		const lines = buffer;
		buffer = [];
		buffered = 0;
		if (lines.length === 0) return;
		// An outage drops what arrives during its backoff; stderr still carries every record.
		if (retryAt !== 0 && now() < retryAt) return;
		try {
			if (retryAt !== 0) prepare();
			let batch = "";
			let batchBytes = 0;
			const append = () => {
				if (!batch) return;
				appendFileSync(path, batch, { mode: 0o600 });
				size += batchBytes;
				batch = "";
				batchBytes = 0;
			};
			for (const line of lines) {
				const bytes = Buffer.byteLength(line);
				if (size + batchBytes && size + batchBytes + bytes > maxBytes) {
					append();
					rotate();
				}
				batch += line;
				batchBytes += bytes;
			}
			append();
			recovered();
		} catch {
			fail();
		}
	}
	const sink: RotatingLogFile = {
		write(line) {
			buffer.push(line);
			buffered += line.length;
			if (buffered >= FLUSH_BYTES || URGENT_LEVEL.test(line)) flush();
			else if (timer === undefined) {
				timer = setTimeout(flush, FLUSH_INTERVAL_MS);
				timer.unref();
			}
		},
		flush,
		close() {
			flush();
			openSinks.delete(sink);
		},
	};
	openSinks.add(sink);
	installExitHook();
	return sink;
}

const logLevels = [
	"trace",
	"debug",
	"info",
	"warn",
	"error",
	"fatal",
	"silent",
] as const;
type LogLevel = (typeof logLevels)[number];

/** Writes one JSON line per record at or above `level`. */
export function createLogWriter(
	destination: LogDestination,
	level: LogLevel = "info",
	build?: BuildRevision,
) {
	const isLevelEnabled = (label: LogLevel) =>
		logLevels.indexOf(label) >= logLevels.indexOf(level);
	const record =
		(label: Exclude<LogLevel, "silent">) =>
		(fields: Record<string, unknown>) => {
			if (!isLevelEnabled(label)) return;
			destination.write(
				`${JSON.stringify({
					level: label,
					// JST with offset: records written before this format are UTC (`Z`); readers compare by instant.
					time: jstIso(Date.now()),
					service: "eumenes",
					pid: process.pid,
					bootId,
					schemaVersion: 1,
					...build,
					...fields,
				})}\n`,
			);
		};
	return {
		isLevelEnabled,
		debug: record("debug"),
		info: record("info"),
		warn: record("warn"),
		error: record("error"),
	};
}
let writer = createLogWriter(
	process.stderr,
	process.env.NODE_ENV === "test" ? "silent" : "info",
);

let fileSink: RotatingLogFile | undefined;

/** Make already emitted records visible to readers without replacing the logger. */
export function flushLogging() {
	fileSink?.flush();
}

/** How long repeated warnings with the same component, event and reason are folded into one record. */
const WARN_THROTTLE_MS = 60_000;
const warnThrottle = new Map<string, { lastAt: number; suppressed: number }>();

export function configureLogging(options: {
	file?: string;
	level?: string;
	destination?: LogDestination;
	build?: BuildRevision;
}) {
	warnThrottle.clear();
	const level = logLevels.find((label) => label === options.level) ?? "info";
	fileSink?.close();
	const file = options.file ? rotatingLogFile(options.file) : undefined;
	fileSink = file;
	writer = createLogWriter(
		{
			write(line) {
				(options.destination ?? process.stderr).write(line);
				file?.write(line);
			},
		},
		level,
		options.build,
	);
}

export function withLogContext<T>(fields: LogContext, action: () => T): T {
	return scope.run({ ...scope.getStore(), ...fields }, action);
}

/** Provider callbacks can run under the context of another request on a reused connection. */
export function bindLogContext<Args extends unknown[], Result>(
	callback: (...args: Args) => Result,
) {
	const context = scope.getStore();
	return (...args: Args) =>
		scope.getStore() === context
			? callback(...args)
			: scope.run(context ?? {}, callback, ...args);
}

/** Longest `sections` value: far above the 256 characters of every other string. */
const SECTIONS_MAX = 4096;

/** Whole sections from the front that fit with the omission marker `|…+N`; a section is never cut. */
function fitSections(value: string): string {
	if (value.length <= SECTIONS_MAX) return value;
	const parts = value.split("|");
	let kept = 0;
	let length = 0;
	for (; kept < parts.length; kept++) {
		const next = length + (kept ? 1 : 0) + parts[kept]!.length;
		if (next + `|…+${parts.length - kept - 1}`.length > SECTIONS_MAX) break;
		length = next;
	}
	const rest = parts.length - kept;
	return kept ? `${parts.slice(0, kept).join("|")}|…+${rest}` : `…+${rest}`;
}

function metadata(fields: LogFields) {
	return Object.fromEntries(
		Object.entries({ ...scope.getStore(), ...fields })
			.filter(
				([key, value]) =>
					keys.has(key as keyof LogFields) &&
					((typeof value === "string" &&
						(key === "sections" || value.length <= 256)) ||
						(typeof value === "number" && Number.isFinite(value))),
			)
			.map(([key, value]) =>
				key === "sections" && typeof value === "string"
					? [key, fitSections(value)]
					: [key, value],
			),
	);
}

export function getLogger(component: string) {
	const isDetail = () =>
		scope.getStore()?.debugComponents?.includes(component) ?? false;
	function log(
		level: "debug" | "info" | "warn" | "error",
		event: string,
		fields: LogFields = {},
		error?: unknown,
	) {
		if (level === "info" && isDetail()) level = "debug";
		if (!writer.isLevelEnabled(level)) return;
		// Error messages can contain tokens, URLs, SQL parameters or provider text.
		// Frames retain source locations, but never retain the first (message) line.
		const errorFrames =
			error instanceof Error
				? error.stack
						?.split("\n")
						.flatMap((line) => {
							const frame =
								/^\s+at .*?(?:\(|\s)(\/[^()\s?]+\.[cm]?[jt]sx?:\d+:\d+)\)?$/.exec(
									line,
								);
							return frame ? [frame[1]!.slice(0, 300)] : [];
						})
						.slice(0, 8)
				: undefined;
		writer[level]({
			...metadata(fields),
			component,
			event,
			...(errorFrames ? { errorFrames } : {}),
		});
	}
	/**
	 * A warning that can repeat with the same reason: at most one record per
	 * minute per component, event, reason and phase. The next record that is
	 * let through carries `count`, the number folded into it including itself,
	 * so a suppressed burst is still visible as a total.
	 */
	function warnThrottled(
		event: string,
		fields: LogFields = {},
		error?: unknown,
	) {
		const key = [
			component,
			event,
			typeof fields.reason === "string" ? fields.reason : "",
			typeof fields.phase === "string" ? fields.phase : "",
		].join("\0");
		const now = Date.now();
		const state = warnThrottle.get(key);
		if (state && now - state.lastAt < WARN_THROTTLE_MS) {
			state.suppressed += 1;
			return;
		}
		if (warnThrottle.size > 512)
			for (const [stale, value] of warnThrottle)
				if (now - value.lastAt >= WARN_THROTTLE_MS) warnThrottle.delete(stale);
		const count = (state?.suppressed ?? 0) + 1;
		warnThrottle.set(key, { lastAt: now, suppressed: 0 });
		log("warn", event, count > 1 ? { ...fields, count } : fields, error);
	}
	return {
		isDebugEnabled: () => writer.isLevelEnabled("debug"),
		isDetail,
		debug: (event: string, fields?: LogFields, error?: unknown) =>
			log("debug", event, fields, error),
		info: (event: string, fields?: LogFields) => log("info", event, fields),
		warn: (event: string, fields?: LogFields, error?: unknown) =>
			log("warn", event, fields, error),
		warnThrottled,
		error: (event: string, fields?: LogFields, error?: unknown) =>
			log("error", event, fields, error),
	};
}
