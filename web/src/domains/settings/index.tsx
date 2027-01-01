import {
	type QueryClient,
	useQueries,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { EumenesClient } from "../../../../client";
import {
	avatarShaders,
	type BackgroundKind,
	billingPath,
	defaultReasoningEffort,
	effectiveBackground,
	isAgentConnection,
	larmReasoningEfforts,
	type Settings,
} from "../../../../api/domains/settings/contracts";
import { queryRoots } from "../../queryKeys";
import { billingPathLabels } from "./shared";

export { billingPathLabels };

export function useSettings(client: EumenesClient) {
	return useQuery({
		queryKey: [queryRoots.settings, client.identity],
		queryFn: () => client.settings(),
		retry: 0,
	});
}

const larmPrefix = "larm:";
const larmGroup = { id: "larm", label: "LARM" };

export type ConversationModelOption = {
	id: string;
	/** The model's own name; the group label carries the billing path. */
	label: string;
	groupId: string;
	groupLabel: string;
	/**
	 * The thinking levels this model accepts, in its catalog's order. `[]`: the model has no level to choose.
	 * `null`: not known (its catalog is not read yet, or could not be).
	 */
	efforts: readonly string[] | null;
	/** The level the model runs at when none is named (its catalog's, or LARM's declared `low`); null: the catalog names none. */
	defaultEffort: string | null;
};

/** The level a model switch saves when the saved one is not among the new model's: its default, else its first. */
function adjustedEffort(option: ConversationModelOption, saved: string) {
	const { efforts } = option;
	if (!efforts?.length || efforts.includes(saved)) return saved;
	return option.defaultEffort && efforts.includes(option.defaultEffort)
		? option.defaultEffort
		: efforts[0]!;
}

type Connection = Settings["connections"][number];

function groupLabelOf(connection: Connection) {
	const path = billingPath(connection);
	return path === "openai-compatible"
		? connection.name
		: billingPathLabels[path];
}

/** Picks the conversation model (LARM or a cloud LLM) without opening the settings page. */
export function useConversationModel(client: EumenesClient) {
	const cache = useQueryClient();
	const query = useSettings(client);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const value = query.data;
	const route = value?.routes.llm;
	const larmProfiles = useQuery({
		queryKey: [queryRoots.larmProfiles, client.identity],
		queryFn: () => client.larmProfiles(),
		retry: 0,
		staleTime: 5 * 60_000,
	});
	const savedProfile = value?.larm.profile;
	// The saved profile stays listed even when LARM is unreachable or no longer publishes it.
	const profiles = [
		...(larmProfiles.data ?? []),
		...(savedProfile &&
		!larmProfiles.data?.some((p) => p.profile === savedProfile)
			? [{ profile: savedProfile, model: null }]
			: []),
	];
	// The thinking levels of an agent connection's models come from its catalog (the connection's model list).
	const agentConnections = (value?.connections ?? []).filter(
		(c) =>
			c.enabled &&
			isAgentConnection(c) &&
			value!.resources.some(
				(r) => r.purpose === "llm" && r.connectionId === c.id,
			),
	);
	const catalogs = useQueries({
		queries: agentConnections.map((c) => ({
			queryKey: [queryRoots.connectionModels, client.identity, c.id, c.epoch],
			queryFn: ({ signal }: { signal: AbortSignal }) =>
				client.connectionModels(c.id, signal),
			retry: 0,
			staleTime: 5 * 60_000,
		})),
	});
	// Only registered resources are offered; a connection's full model list (aliases, unwanted tiers) stays in settings.
	const options: ConversationModelOption[] = [];
	if (value) {
		for (const p of profiles)
			options.push({
				id: `${larmPrefix}${p.profile}`,
				label: p.model ?? p.profile,
				groupId: larmGroup.id,
				groupLabel: larmGroup.label,
				efforts: larmReasoningEfforts,
				defaultEffort: defaultReasoningEffort,
			});
		for (const c of value.connections) {
			if (!c.enabled) continue;
			const groupLabel = groupLabelOf(c);
			const catalog =
				catalogs[agentConnections.findIndex((a) => a.id === c.id)]?.data;
			for (const r of value.resources)
				if (r.purpose === "llm" && r.connectionId === c.id) {
					// A connection that sends no level (an OpenAI-compatible one) has none to choose.
					const reasoning = catalog?.models.find(
						(m) => m.id === r.model,
					)?.reasoning;
					options.push({
						id: r.id,
						label: r.model,
						groupId: c.id,
						groupLabel,
						efforts: isAgentConnection(c) ? (reasoning?.efforts ?? null) : [],
						defaultEffort: reasoning?.default ?? null,
					});
				}
		}
	}
	const selected =
		route?.mode === "cloud-only" &&
		route.fallbackId &&
		options.some((o) => o.id === route.fallbackId)
			? route.fallbackId
			: savedProfile
				? `${larmPrefix}${savedProfile}`
				: "";

	async function select(id: string) {
		if (!value || busy || id === selected) return;
		setBusy(true);
		setError(null);
		try {
			await saveNext(cache, client, ({ general, larm, routes: { llm } }) => {
				// The saved level moves with the model when the new one does not accept it, in the same save.
				const next = options.find((o) => o.id === id);
				if (next)
					general.reasoningEffort = adjustedEffort(
						next,
						general.reasoningEffort,
					);
				if (id.startsWith(larmPrefix)) {
					larm.profile = id.slice(larmPrefix.length);
					if (llm.mode === "cloud-only") llm.mode = "larm-preferred";
				} else {
					llm.mode = "cloud-only";
					llm.cloudAllowed = true;
					llm.fallbackId = id;
				}
			});
			void cache.invalidateQueries({
				queryKey: [queryRoots.larmDetails, client.identity],
			});
		} catch {
			setError("会話モデルを切り替えられませんでした");
		} finally {
			setBusy(false);
		}
	}
	const current = options.find((option) => option.id === selected);
	/** Saves the thinking level: the next utterance's calls use it. Only a level the selected model accepts is saved. */
	async function selectEffort(effort: string) {
		if (!value || busy || !current?.efforts?.includes(effort)) return;
		if (effort === value.general.reasoningEffort) return;
		await saveEffort(effort);
	}
	async function saveEffort(effort: string) {
		if (!value) return;
		setBusy(true);
		setError(null);
		try {
			await saveNext(cache, client, ({ general }) => {
				general.reasoningEffort = effort;
			});
		} catch {
			setError("思考レベルを切り替えられませんでした");
		} finally {
			setBusy(false);
		}
	}
	// Once the selected model's levels are known and the saved level is not among them, the level moves to the model's
	// default the way a model switch moves it. One try per (model, saved level): a failed save is not repeated.
	const adjustTried = useRef<string | null>(null);
	const savedEffort = value?.general.reasoningEffort;
	const adjusted =
		current && savedEffort !== undefined
			? adjustedEffort(current, savedEffort)
			: undefined;
	useEffect(() => {
		if (!current || savedEffort === undefined || adjusted === undefined) return;
		if (adjusted === savedEffort || busy) return;
		const key = `${current.id}:${savedEffort}`;
		if (adjustTried.current === key) return;
		adjustTried.current = key;
		void saveEffort(adjusted);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [current?.id, savedEffort, adjusted, busy]);
	return {
		ready: !!value,
		options,
		selected,
		busy,
		error,
		select,
		effort: {
			/** The saved level. */
			value: value?.general.reasoningEffort ?? "",
			/** The levels the selected model accepts; null while they are not known. */
			choices: current?.efforts ?? null,
			select: selectEffort,
		},
	};
}

/** Toggles spoken replies without opening the settings page. */
export function useVoiceMute(client: EumenesClient) {
	const cache = useQueryClient();
	const query = useSettings(client);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const value = query.data;
	async function toggle() {
		if (!value || busy) return;
		setBusy(true);
		setError(null);
		try {
			const autoSpeak = !value.voice.autoSpeak;
			await saveNext(cache, client, ({ voice }) => {
				voice.autoSpeak = autoSpeak;
			});
		} catch {
			setError("ミュートを切り替えられませんでした");
		} finally {
			setBusy(false);
		}
	}
	return {
		muted: value ? !value.voice.autoSpeak : false,
		ready: !!value,
		busy,
		error,
		toggle,
	};
}

/** The last save on its way from any part of the screen. */
const lines = new WeakMap<QueryClient, Promise<unknown>>();

/**
 * Saves one change to the settings document, after every save asked for before it and on what those left:
 * two parts of the screen that save at once would otherwise send the same revision, and the later be refused.
 */
function saveNext(
	cache: QueryClient,
	client: EumenesClient,
	change: (settings: Settings) => void,
) {
	const queryKey = [queryRoots.settings, client.identity];
	async function send() {
		const latest = cache.getQueryData<Settings>(queryKey);
		if (!latest) throw new Error("The settings are not loaded");
		const settings = structuredClone(latest);
		change(settings);
		try {
			const saved = await client.applySettings({
				requestId: crypto.randomUUID(),
				expectedRevision: latest.revision,
				settings,
				keys: [],
			});
			cache.setQueryData(queryKey, saved);
		} catch (error) {
			// Whoever is next saves on what is there now, not on what was just refused.
			await cache.invalidateQueries({ queryKey });
			throw error;
		}
	}
	const sent = (lines.get(cache) ?? Promise.resolve()).then(send);
	lines.set(
		cache,
		sent.catch(() => {}),
	);
	return sent;
}

/** Saves one change to the general settings through the shared settings document. */
function useGeneralChange(client: EumenesClient, failure: string) {
	const cache = useQueryClient();
	const query = useSettings(client);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	/** A save is on its way: known at once, where `busy` is only from the next render on. */
	const saving = useRef(false);
	const value = query.data;
	/** False when nothing was saved (not loaded, another save of this part in flight, or a failure). */
	async function save(
		change: (general: Settings["general"]) => void,
	): Promise<boolean> {
		if (!value || busy || saving.current) return false;
		saving.current = true;
		setBusy(true);
		setError(null);
		try {
			await saveNext(cache, client, ({ general }) => change(general));
			return true;
		} catch {
			setError(failure);
			return false;
		} finally {
			saving.current = false;
			setBusy(false);
		}
	}
	return { general: value?.general, busy, saving, error, save };
}

/** Switches the conversation background without opening the settings page. */
export function useBackground(client: EumenesClient) {
	const { general, busy, error, save } = useGeneralChange(
		client,
		"背景を切り替えられませんでした",
	);
	const selected = effectiveBackground(general?.background);
	async function select(kind: BackgroundKind) {
		if (kind === selected) return;
		await save((next) => {
			next.background = kind;
		});
	}
	return { ready: !!general, selected, busy, error, select };
}

/** The avatar drawing area's saved image (from the image library) and colour, kept in the settings. */
export function useAvatarBackdrop(client: EumenesClient) {
	const { general, busy, error, save } = useGeneralChange(
		client,
		"背景を保存できませんでした",
	);
	const imageId = general?.avatarBackdropImageId ?? null;
	const color = general?.avatarBackgroundColor ?? null;
	/** null removes the image. */
	async function select(id: string | null) {
		if (id === imageId) return;
		await save((next) => {
			next.avatarBackdropImageId = id;
		});
	}
	/** null returns to the built-in gradient. */
	async function selectColor(next: string | null) {
		if (next === color) return true;
		return save((general) => {
			if (next === null) delete general.avatarBackgroundColor;
			else general.avatarBackgroundColor = next;
		});
	}
	/** Removes the image and the colour in one save. */
	async function reset() {
		if (imageId === null && color === null) return;
		await save((general) => {
			general.avatarBackdropImageId = null;
			delete general.avatarBackgroundColor;
		});
	}
	return {
		ready: !!general,
		imageId,
		color,
		busy,
		error,
		select,
		selectColor,
		reset,
	};
}

/** The train window's time, season, weather and landscape, as the settings keep them. */
type TrainChoice = {
	time: Settings["general"]["trainTime"];
	season: Settings["general"]["trainSeason"];
	weather: Settings["general"]["trainWeather"];
	landscape: Settings["general"]["trainLandscape"];
};
/** The settings' own defaults: the clock's time, the calendar's season, fine weather, any landscape. */
const defaultTrainChoice: TrainChoice = {
	time: "auto",
	season: "auto",
	weather: "fine",
	landscape: "auto",
};
/** The submarine window's time, sight and water, as the settings keep them. */
type SubmarineChoice = {
	time: Settings["general"]["submarineTime"];
	sight: Settings["general"]["submarineSight"];
	water: Settings["general"]["submarineWater"];
};
/** The settings' own defaults: the clock's time, each sight in turn, the water as it is. */
const defaultSubmarineChoice: SubmarineChoice = {
	time: "auto",
	sight: "auto",
	water: "normal",
};

/** The walk's time, season, weather, pace, place and the area chosen in each place, as the settings keep them. */
type WalkChoice = {
	time: Settings["general"]["walkTime"];
	season: Settings["general"]["walkSeason"];
	weather: Settings["general"]["walkWeather"];
	pace: Settings["general"]["walkPace"];
	land: Settings["general"]["walkLand"];
	nature: Settings["general"]["walkNatureArea"];
	cyberpunk: Settings["general"]["walkCyberpunkArea"];
	edo: Settings["general"]["walkEdoArea"];
	steampunk: Settings["general"]["walkSteampunkArea"];
	spacestation: Settings["general"]["walkSpacestationArea"];
	hangar: Settings["general"]["walkHangarArea"];
	garden: Settings["general"]["walkGardenArea"];
	tiny: Settings["general"]["walkTinyArea"];
};
/** The settings' own defaults for the walk: the clock's time and season, fine weather, on foot, through all of nature. */
const defaultWalkChoice: WalkChoice = {
	time: "auto",
	season: "auto",
	weather: "fine",
	pace: "walk",
	land: "nature",
	nature: "auto",
	cyberpunk: "auto",
	edo: "auto",
	steampunk: "auto",
	spacestation: "auto",
	hangar: "auto",
	garden: "auto",
	tiny: "auto",
};

/** The flight's time and country, as the settings keep them. */
type FlightChoice = {
	time: Settings["general"]["flightTime"];
	land: Settings["general"]["flightLand"];
};
/** The settings' own defaults for the flight: the clock's time, any country in turn. */
const defaultFlightChoice: FlightChoice = { time: "auto", land: "auto" };

const sameChoice = <C extends Record<string, string>>(a: C, b: C) =>
	Object.keys(a).every((key) => a[key] === b[key]);

/**
 * A scene's own choice kept in the general settings. Picks made while a save is on its way are
 * not lost: the latest one shows at once and is saved when the line is free; a failure shows
 * the saved choice again, with the error.
 */
function useHeldChoice<C extends Record<string, string>>(
	{ general, busy, saving, save }: ReturnType<typeof useGeneralChange>,
	saved: C,
	write: (general: Settings["general"], choice: C) => void,
) {
	const [wanted, setWanted] = useState<C | null>(null);
	// Saved: nothing is waiting any more.
	if (wanted && !busy && sameChoice(wanted, saved)) setWanted(null);
	const choice = wanted ?? saved;
	const pending =
		wanted && !busy && general && !sameChoice(wanted, saved) ? wanted : null;
	useEffect(() => {
		// (Another choice's save that began just now makes this one wait for the next free line.)
		if (!pending || saving.current) return;
		void save((general) => write(general, pending)).then((done) => {
			if (!done) setWanted((now) => (now === pending ? null : now));
		});
		// eslint-disable-next-line react-hooks/exhaustive-deps -- save changes every render; the pick decides
	}, [pending]);
	/** Saves the parts given; the others stay as they are. */
	function select(next: Partial<C>) {
		const merged = { ...choice, ...next };
		if (sameChoice(merged, choice)) return;
		setWanted(merged);
	}
	return { choice, select };
}

/**
 * What the maid wears; kept for every device, like the theme behind her. She changes at once and the
 * choice is saved behind that.
 */
export function useAvatarOutfit(client: EumenesClient) {
	const change = useGeneralChange(client, "服装を保存できませんでした");
	const { choice, select } = useHeldChoice(
		change,
		{ outfit: change.general?.avatarOutfit ?? "maid" },
		(general, { outfit }) => {
			general.avatarOutfit = outfit;
		},
	);
	return {
		worn: choice.outfit,
		error: change.error,
		onWear: (outfit: Settings["general"]["avatarOutfit"]) => select({ outfit }),
	};
}

/** How the avatar is drawn, whichever model it is; kept for every device, and shown before it is saved. */
export function useAvatarShader(client: EumenesClient) {
	const change = useGeneralChange(client, "シェーダーを保存できませんでした");
	const { choice, select } = useHeldChoice(
		change,
		{ shader: change.general?.avatarShader ?? "standard" },
		(general, { shader }) => {
			general.avatarShader = shader;
		},
	);
	return {
		chosen: choice.shader,
		error: change.error,
		onChoose(id: string) {
			const shader = avatarShaders.find((known) => known === id);
			if (shader) select({ shader });
		},
	};
}

/**
 * What moves behind the avatar (nothing, the ribbons of light or a full scene) and how strongly
 * the ribbons follow the agent. Each theme keeps its choices while another is shown.
 */
export function useAvatarTheme(client: EumenesClient) {
	const change = useGeneralChange(client, "背景テーマを保存できませんでした");
	const { general, busy, error } = change;
	const shown = useHeldChoice(
		change,
		{
			kind: general?.avatarTheme ?? "none",
			ribbons: general?.avatarRibbons ?? "subtle",
			vision: general?.avatarVision ?? "none",
		},
		(general, choice) => {
			general.avatarTheme = choice.kind;
			general.avatarRibbons = choice.ribbons;
			general.avatarVision = choice.vision;
		},
	);
	const train = useHeldChoice(
		change,
		{
			time: general?.trainTime ?? defaultTrainChoice.time,
			season: general?.trainSeason ?? defaultTrainChoice.season,
			weather: general?.trainWeather ?? defaultTrainChoice.weather,
			landscape: general?.trainLandscape ?? defaultTrainChoice.landscape,
		},
		(general, choice) => {
			general.trainTime = choice.time;
			general.trainSeason = choice.season;
			general.trainWeather = choice.weather;
			general.trainLandscape = choice.landscape;
		},
	);
	const submarine = useHeldChoice(
		change,
		{
			time: general?.submarineTime ?? defaultSubmarineChoice.time,
			sight: general?.submarineSight ?? defaultSubmarineChoice.sight,
			water: general?.submarineWater ?? defaultSubmarineChoice.water,
		},
		(general, choice) => {
			general.submarineTime = choice.time;
			general.submarineSight = choice.sight;
			general.submarineWater = choice.water;
		},
	);
	const walk = useHeldChoice(
		change,
		{
			time: general?.walkTime ?? defaultTrainChoice.time,
			season: general?.walkSeason ?? defaultTrainChoice.season,
			weather: general?.walkWeather ?? defaultTrainChoice.weather,
			pace: general?.walkPace ?? defaultWalkChoice.pace,
			land: general?.walkLand ?? defaultWalkChoice.land,
			nature: general?.walkNatureArea ?? defaultWalkChoice.nature,
			cyberpunk: general?.walkCyberpunkArea ?? defaultWalkChoice.cyberpunk,
			edo: general?.walkEdoArea ?? defaultWalkChoice.edo,
			steampunk: general?.walkSteampunkArea ?? defaultWalkChoice.steampunk,
			spacestation:
				general?.walkSpacestationArea ?? defaultWalkChoice.spacestation,
			hangar: general?.walkHangarArea ?? defaultWalkChoice.hangar,
			garden: general?.walkGardenArea ?? defaultWalkChoice.garden,
			tiny: general?.walkTinyArea ?? defaultWalkChoice.tiny,
		},
		(general, choice) => {
			general.walkTime = choice.time;
			general.walkSeason = choice.season;
			general.walkWeather = choice.weather;
			general.walkPace = choice.pace;
			general.walkLand = choice.land;
			general.walkNatureArea = choice.nature;
			general.walkCyberpunkArea = choice.cyberpunk;
			general.walkSteampunkArea = choice.steampunk;
			general.walkEdoArea = choice.edo;
			general.walkSpacestationArea = choice.spacestation;
			general.walkHangarArea = choice.hangar;
			general.walkGardenArea = choice.garden;
			general.walkTinyArea = choice.tiny;
		},
	);
	const flight = useHeldChoice(
		change,
		{
			time: general?.flightTime ?? defaultFlightChoice.time,
			land: general?.flightLand ?? defaultFlightChoice.land,
		},
		(general, choice) => {
			general.flightTime = choice.time;
			general.flightLand = choice.land;
		},
	);
	return {
		ready: !!general,
		...shown.choice,
		flight: flight.choice,
		train: train.choice,
		submarine: submarine.choice,
		walk: walk.choice,
		busy,
		error,
		async selectKind(kind: Settings["general"]["avatarTheme"]) {
			shown.select({ kind });
		},
		async selectRibbons(ribbons: Settings["general"]["avatarRibbons"]) {
			shown.select({ ribbons });
		},
		async selectVision(vision: Settings["general"]["avatarVision"]) {
			shown.select({ vision });
		},
		/** Saves the parts given; the others stay as they are. */
		async selectTrain(next: Partial<TrainChoice>) {
			train.select(next);
		},
		/** Time and season follow the clock and the date again; the weather is fine. */
		async resetTrain() {
			train.select(defaultTrainChoice);
		},
		async selectSubmarine(next: Partial<SubmarineChoice>) {
			submarine.select(next);
		},
		/** The clock's time, each sight in turn, and the water as it is. */
		async resetSubmarine() {
			submarine.select(defaultSubmarineChoice);
		},
		selectFlight: flight.select,
		/** The clock's time again, and any country in turn. */
		resetFlight: () => flight.select(defaultFlightChoice),
		async selectWalk(next: Partial<WalkChoice>) {
			walk.select(next);
		},
		/** Time and season follow the clock and the date again; the weather is fine; on foot, through all of nature. */
		async resetWalk() {
			walk.select(defaultWalkChoice);
		},
	};
}

export { notificationSoundWav, completionVoiceWav } from "./notification-sound";
