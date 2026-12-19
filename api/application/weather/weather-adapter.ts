import { weatherPlace } from "../../domains/capabilities";
import type { DomainAdapter, InstantResult } from "../../domains/tool-runtime";
import { getLogger } from "../../infrastructure/logger";
import { readBounded } from "../../infrastructure/bounded-read";
import { waitForShared } from "../../infrastructure/wait-for-shared";
import type { WeatherAreas } from "./weather-areas";
import { loadWeatherTowns, type WeatherTowns } from "./weather-towns";

export const WEATHER_ADAPTER_REF = "adapter:weather@1";
const FORECAST = "weather.forecast";
const CONTEXT_FORECAST = "weather.forecast.context";
const INPUT_SCHEMA = "builtin:weatherPlace";

const log = getLogger("weather");

/**
 * The forecast service and the forecast agency's list of areas (whose area ids are the service's). Only these
 * two documents are read; their addresses are fixed here.
 */
const SERVICE = "https://weather.tsukumijima.net";
const AREAS_URL = "https://www.jma.go.jp/bosai/common/const/area.json";
const forecastUrl = (id: string) => `${SERVICE}/api/forecast/city/${id}`;

const AREAS_LIMIT_BYTES = 1024 * 1024;
const FORECAST_LIMIT_BYTES = 512 * 1024;
const AREAS_TIMEOUT_MS = 10_000;
const FORECAST_TIMEOUT_MS = 8_000;
/** The list changes about never; it is read again once a day, and a failed read is retried after a minute. */
const AREAS_TTL_MS = 24 * 3_600_000;
const AREAS_RETRY_MS = 60_000;

/** What the adapter offers a bundle check without a running service. */
export const describeWeatherAdapter = () => ({
	owner: "weather",
	operations: new Map([
		[FORECAST, { inputSchemaRef: INPUT_SCHEMA, effect: "read" as const }],
		[
			CONTEXT_FORECAST,
			{
				inputSchemaRef: INPUT_SCHEMA,
				effect: "read" as const,
				memoryInputFields: ["place", "prefecture"],
				memoryInputGuidance:
					"日単位の天気では、今回の行き先が示されていればそこを調べます。日常の外出に先立つ天気の依頼で行き先が示されていなければ、現在の住まいの地域を対象にします。現在の居住地域の記録が一つなら、その記録の町名を使います。",
			},
		],
	]),
	queries: new Set<string>(),
	inputAdapters: new Map(),
	projections: new Set<string>(),
	availability: "availability:weather@1",
	instant: true,
});

class FetchFailure extends Error {}

/**
 * One document of the forecast service: no redirect is followed, the wait and the size are bounded, and
 * anything but a plain 200 is a failure of the service, not of the caller.
 */
async function load(
	fetcher: typeof fetch,
	url: string,
	options: { timeoutMs: number; limit: number; signal?: AbortSignal },
) {
	const signal = AbortSignal.any([
		AbortSignal.timeout(options.timeoutMs),
		...(options.signal ? [options.signal] : []),
	]);
	try {
		const response = await fetcher(url, {
			redirect: "manual",
			signal,
			headers: { "user-agent": "eumenes-weather" },
		});
		if (response.status !== 200) {
			await response.body?.cancel().catch(() => {});
			throw new FetchFailure("weather_http_status");
		}
		const bytes = await readBounded(response.body, {
			limit: options.limit,
			tooLarge: "weather_too_large",
			missing: "weather_empty",
			signal,
		});
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch (error) {
		// The caller's own abort (a cancelled run) is not a failure of the service.
		if (options.signal?.aborted) throw options.signal.reason;
		if (error instanceof FetchFailure) throw error;
		if (
			error instanceof Error &&
			(error.message === "weather_too_large" ||
				error.message === "weather_empty")
		)
			throw new FetchFailure(error.message);
		throw new FetchFailure(
			signal.aborted ? "weather_timeout" : "weather_unreachable",
		);
	}
}

/**
 * The weather toolchain's adapter (spec weather-instant-toolchain-design 2026-10-18 §7). It keeps the list of
 * areas in memory, finds the forecast area of the place the call names, and answers with the fixed sentence
 * made from the forecast service's answer. A selected call loads the list. A failed first load temporarily
 * removes the candidate during the retry interval.
 */
export function createWeatherAdapter(
	options: {
		fetch?: typeof fetch;
		now?: () => number;
		towns?: () => Promise<WeatherTowns>;
	} = {},
): DomainAdapter & { maintain(): Promise<void> } {
	const fetcher = options.fetch ?? fetch;
	const now = options.now ?? Date.now;
	let areas: WeatherAreas | undefined;
	let loadedAt = Number.NEGATIVE_INFINITY;
	let triedAt = Number.NEGATIVE_INFINITY;
	let loading: Promise<void> | undefined;

	function refresh() {
		loading ??= (async () => {
			triedAt = now();
			try {
				const { parseAreas } = await import("./weather-areas");
				areas = parseAreas(
					await load(fetcher, AREAS_URL, {
						timeoutMs: AREAS_TIMEOUT_MS,
						limit: AREAS_LIMIT_BYTES,
					}),
				);
				loadedAt = now();
				log.info("weather.areas_loaded", { count: areas.size });
			} catch (error) {
				// The earlier list, if any, keeps standing.
				log.warn(
					"weather.areas_failed",
					{
						reason:
							error instanceof Error && /^[a-z_]+$/.test(error.message)
								? error.message
								: "weather_areas_failed",
					},
					error,
				);
			} finally {
				loading = undefined;
			}
		})();
		return loading;
	}
	/** Read the list when it is missing or a day old (a failed read waits a minute before the next). */
	async function maintain() {
		if (loading) return loading;
		const at = now();
		if (at - loadedAt >= AREAS_TTL_MS && at - triedAt >= AREAS_RETRY_MS)
			await refresh();
	}

	const unsupported = () => {
		throw new Error("unsupported_operation");
	};
	return {
		ref: WEATHER_ADAPTER_REF,
		describe: describeWeatherAdapter,
		maintain,
		availableInTransaction: () =>
			!!areas || !!loading || now() - triedAt >= AREAS_RETRY_MS,
		snapshotInTransaction: () => ({}),
		invokeInTransaction: unsupported,
		readInTransaction: () => null,
		sourceInTransaction: () => null,
		targetInput: () => ({}),
		instant: {
			async prepareMemoryInputs(operation, locality, known, signal) {
				if (operation !== CONTEXT_FORECAST) return null;
				const prefecture =
					typeof known.prefecture === "string" ? known.prefecture : undefined;
				await waitForShared(maintain(), signal);
				if (!areas) return null;
				let candidates = areas.strict(locality, prefecture);
				if (!candidates.length) {
					try {
						const towns = await waitForShared(
							(options.towns ?? loadWeatherTowns)(),
							signal,
						);
						candidates = towns
							.resolve(locality, prefecture)
							.flatMap((town) =>
								areas!.strict(town.city, town.prefecture, town.code),
							);
					} catch {
						signal.throwIfAborted();
						log.warn("weather.town_index_unavailable", {
							reason: "weather_town_index_unavailable",
						});
						return null;
					}
				}
				const [place] = candidates;
				if (
					!place ||
					candidates.length !== 1 ||
					areas.resolve(place.name, place.prefecture)?.id !== place.id
				)
					return null;
				return { place: place.name, prefecture: place.prefecture };
			},
			async run(operationName, input, signal, context): Promise<InstantResult> {
				if (operationName !== FORECAST && operationName !== CONTEXT_FORECAST)
					return { ok: false, code: "unsupported_operation" };
				const parsed = weatherPlace.safeParse(input);
				if (!parsed.success) return { ok: false, code: "invalid_input" };
				signal.throwIfAborted();
				await waitForShared(maintain(), signal);
				if (!areas) return { ok: false, code: "weather_areas_unavailable" };
				context?.assertCurrent?.();
				const place = areas.resolve(parsed.data.place, parsed.data.prefecture);
				if (!place) {
					log.info("weather.place_unknown", {
						reason: "weather_place_unknown",
					});
					return { ok: false, code: "weather_place_unknown" };
				}
				const started = now();
				try {
					const text = await load(fetcher, forecastUrl(place.id), {
						timeoutMs: FORECAST_TIMEOUT_MS,
						limit: FORECAST_LIMIT_BYTES,
						signal,
					});
					let body: unknown;
					try {
						body = JSON.parse(text);
					} catch {
						throw new FetchFailure("weather_forecast_invalid");
					}
					const { forecastSentence } = await import("./weather-forecast");
					signal.throwIfAborted();
					return {
						ok: true,
						answer: forecastSentence(body, parsed.data.day, place),
					};
				} catch (error) {
					signal.throwIfAborted();
					const code =
						error instanceof Error && /^[a-z_]+$/.test(error.message)
							? error.message
							: "weather_failed";
					log.warn("weather.forecast_failed", {
						reason: code,
						durationMs: now() - started,
					});
					return { ok: false, code };
				}
			},
		},
	};
}
