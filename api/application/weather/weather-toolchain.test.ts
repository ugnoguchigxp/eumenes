import { expect, test } from "bun:test";
import { harness } from "../toolchain/toolchain.fixture";
import {
	candidatesOf,
	choiceRound,
	searchThenDelegate,
	UNAVAILABLE_TEXT,
	type Candidate,
} from "../toolchain/conversation-script.fixture";
import { waitFor } from "../../infrastructure/wait-for";
import { tomorrowKamakura, weatherFetch } from "./weather.fixture";

const ask = "明日の鎌倉の天気を教えて";
const kamakura = { place: "鎌倉", prefecture: "神奈川県", day: "tomorrow" };
/** The weather toolchain is the instant candidate the search names. */
const isWeather = (candidate: Candidate) =>
	candidate.execution === "instant" && candidate.id === "weather.forecast";

/** The model's usual path: search for the weather toolchain, then answer instantly with the inputs it reads. */
const askWeather = (args: Record<string, unknown> = kamakura) =>
	searchThenDelegate(isWeather, ask, { inputs: args });

async function weatherHarness(
	over: Parameters<typeof weatherFetch>[0] = {},
	extra: Parameters<typeof harness>[0] = {},
	args?: Record<string, unknown>,
) {
	const service = weatherFetch(over);
	const candidates: Array<Candidate[] | undefined> = [];
	const h = await harness({
		weather: { fetch: service.fetch },
		firstRound: (_tools, _question, messages) => {
			candidates.push(candidatesOf(messages));
			return askWeather(args)(messages);
		},
		...extra,
	});
	return { h, service, candidates };
}

test("a cold weather request is answered after the router's decision and one fill call: no assignment, no notice", async () => {
	const { h, service, candidates } = await weatherHarness();
	try {
		expect(service.urls).toEqual([]);
		const run = await h.dialogue.submit({
			requestId: crypto.randomUUID(),
			conversationId: "main",
			text: ask,
		});
		expect(
			(await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 }))?.status,
		).toBe("completed");
		expect(h.dialogue.answerText(run.id)).toBe(tomorrowKamakura);
		// The model reads the search's result, the router's one fill call gives the inputs, and the model reads the answer:
		// nothing reached a worker, the web, or another model call.
		expect(candidates.filter(Boolean)).toHaveLength(3);
		expect(h.calls).toBe(4);
		expect(h.workerContexts).toHaveLength(0);
		expect(h.routeContexts).toHaveLength(0);
		expect(h.acquisitions).toBe(0);
		const final = await (await h.request(`/api/runs/${run.id}`)).json();
		expect(final.announcement ?? null).toBeNull();
		const messages = h.conversation.get("main").messages;
		expect(messages).toHaveLength(2);
		expect(messages.at(-1)!.text).toBe(tomorrowKamakura);
		expect(
			service.urls.filter((url) => url.endsWith("/area.json")),
		).toHaveLength(1);
		expect(service.urls.at(-1)).toBe(
			"https://weather.tsukumijima.net/api/forecast/city/140010",
		);
		// The instant answer is traced as a selection of the weather toolchain, completed (no assignment was made for it).
		const traced = h.store.read((db) =>
			db
				.query(
					"SELECT decision,toolchain_id,function_name,outcome FROM toolchain_selections WHERE run_id=?",
				)
				.all(run.id),
		);
		expect(traced).toEqual([
			{
				decision: "toolchain",
				toolchain_id: "weather.forecast",
				function_name: "weather_forecast",
				outcome: "completed",
			},
		]);
		expect(h.toolchain.agents.executions.list("main")).toEqual([]);
	} finally {
		await h.close();
	}
});

test("work intake answers a daily forecast immediately and hands a follow-up web request to research", async () => {
	const service = weatherFetch();
	const text = "鎌倉市の今日の天気を教えて。";
	const followUp = "いや、普通にウェブ検索してくれればいいよ。";
	const research = "鎌倉市の今日の天気をウェブ検索で調べてください。";
	const offered: string[] = [];
	const assigned: Array<{ toolchainId: string; request: string }> = [];
	const h = await harness({
		weather: { fetch: service.fetch },
		webNote: {
			turn: async () => {
				throw new Error("the_assignment_recorder_owns_execution");
			},
		},
		agency: {
			servesRepliesInTransaction: () => true,
			assign() {
				throw new Error("work_must_be_checkpointed");
			},
			assignWorkInTransaction(_db, { toolchainId, request }) {
				return {
					status: "accepted",
					id: "web-assignment",
					committed: () => assigned.push({ toolchainId, request }),
				};
			},
		},
		structuredResponse(messages) {
			if (choiceRound(messages) === "request")
				return {
					choice: "weather.forecast",
					inputs: { ...kamakura, place: "鎌倉市", day: "today" },
				};
			const intake = JSON.parse(messages.at(-1)!.content);
			if (intake.user === followUp) {
				const prior = intake.history.find(
					(item: { text: string }) => item.text === text,
				);
				return {
					choice: "execute",
					kind: "research",
					basis: "user",
					authority: followUp,
					contextRefs: [prior.id],
					request: research,
				};
			}
			offered.push(...intake.features.map((item: { id: string }) => item.id));
			return {
				choice: "execute",
				kind: "feature",
				query: "weather.forecast",
				basis: "user",
				authority: text,
				request: text,
			};
		},
	});
	try {
		const run = await h.dialogue.submit({
			requestId: crypto.randomUUID(),
			conversationId: "main",
			text,
		});
		await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 });
		expect(offered).toContain("weather.forecast");
		expect(h.dialogue.answerText(run.id)).toBe(
			"今日（10/18）の鎌倉市は晴れ、最高24℃、降水確率は最大0%です（神奈川県東部の予報・5時発表）。",
		);
		expect(
			service.urls.filter((url) => url.endsWith("/city/140010")),
		).toHaveLength(1);
		expect(h.calls).toBe(2);
		expect(assigned).toEqual([]);
		const next = await h.dialogue.submit({
			requestId: crypto.randomUUID(),
			conversationId: "main",
			text: followUp,
		});
		await h.dialogue.waitForTerminal(next.id, { timeoutMs: 5000 });
		expect(assigned).toEqual([{ toolchainId: "web.note", request: research }]);
		expect(
			service.urls.filter((url) => url.endsWith("/city/140010")),
		).toHaveLength(1);
	} finally {
		await h.close();
	}
});

test("the search lists the weather toolchain as an instant candidate with its place, prefecture and day inputs", async () => {
	const { h, candidates } = await weatherHarness();
	try {
		const run = await h.dialogue.submit({
			requestId: crypto.randomUUID(),
			conversationId: "main",
			text: ask,
		});
		await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 });
		const found = candidates.find(Boolean)!;
		const weather = found.find(isWeather);
		expect(weather).toBeDefined();
		// The card the search offers carries the typed inputs the model fills. The place is the user's own words; the host finds its area.
		const card = h.store.read((db) =>
			h.routing
				.catalogInTransaction(db)
				.find((c) => c.id === "weather.forecast"),
		)!;
		const offered = h.store.read((db) =>
			h.routing.cardInTransaction(db, card.revisionId),
		)!;
		const parameters = offered.instant!.parameters as {
			required: string[];
			properties: Record<string, { type: string; enum?: string[] }>;
		};
		expect(parameters.required).toEqual(["place", "prefecture", "day"]);
		expect(parameters.properties.place!.type).toBe("string");
		expect(parameters.properties.prefecture!.type).toBe("string");
		expect(parameters.properties.day!.enum).toEqual([
			"today",
			"tomorrow",
			"day_after",
		]);
	} finally {
		await h.close();
	}
});

test("without the list of areas the weather toolchain is not among the candidates", async () => {
	const service = weatherFetch({
		areas: () => new Response("", { status: 500 }),
	});
	const candidates: Array<Candidate[] | undefined> = [];
	const h = await harness({
		weather: { fetch: service.fetch },
		firstRound: (_tools, _question, messages) => {
			candidates.push(candidatesOf(messages));
			return undefined;
		},
	});
	try {
		await h.toolchain.weather!.maintain();
		const features = h.store.read((db) =>
			h.routing.workIntakeFeaturesInTransaction!(db),
		);
		expect(features.some((item) => item.id === "weather.forecast")).toBe(false);
		const run = await h.dialogue.submit({
			requestId: crypto.randomUUID(),
			conversationId: "main",
			text: ask,
		});
		await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 });
		const found = candidates.find(Boolean)!;
		expect(found.some(isWeather)).toBe(false);
		expect(
			service.urls.filter((u) => u.includes("/api/forecast/")),
		).toHaveLength(0);
	} finally {
		await h.close();
	}
});

test("instant inputs outside the schema are refused: the host says it could not hand it over, and nothing is fetched", async () => {
	const service = weatherFetch();
	const g = await harness({
		weather: { fetch: service.fetch },
		// The fill call leaves out the prefecture the schema requires.
		firstRound: (_tools, _question, messages) =>
			askWeather({ place: "鎌倉", day: "tomorrow" })(messages),
	});
	try {
		const run = await g.dialogue.submit({
			requestId: crypto.randomUUID(),
			conversationId: "main",
			text: ask,
		});
		const done = await g.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 });
		expect(done?.status).toBe("completed");
		// The router's choice is not made again (spec router-package-integration 2026-11-04): the hand-over failed, and the
		// reply says the request could not be done.
		expect(g.dialogue.answerText(run.id)).toBe(UNAVAILABLE_TEXT);
		expect(service.urls).toEqual([]);
	} finally {
		await g.close();
	}
});

test("a spoken weather request is read as the answer, with no notice before it", async () => {
	const { h } = await weatherHarness({}, { voiceText: ask });
	try {
		const session = crypto.randomUUID(),
			utterance = crypto.randomUUID();
		const wav = new Uint8Array(48);
		wav.set(new TextEncoder().encode("RIFF"));
		wav.set(new TextEncoder().encode("WAVE"), 8);
		h.voice.start(session, 1);
		await h.voice.accept(session, 1, 1, utterance, wav);
		await waitFor(() => h.voice.get(utterance)?.status === "input_ready");
		await h.voice.commit(utterance, h.voice.get(utterance)!.revision);
		await waitFor(
			() => ["ready", "failed"].includes(h.voice.get(utterance)?.status ?? ""),
			{ timeout: 4000 },
		).catch(() => {
			throw new Error(
				`speech stage: ${JSON.stringify({ turn: h.voice.get(utterance), spoken: h.spoken })}`,
			);
		});
		const turn = h.voice.get(utterance)!;
		expect(turn.status).toBe("ready");
		expect(h.spoken.join("")).toContain("明日（10/19）の鎌倉市は曇時々晴");
		expect(h.dialogue.answerText(turn.runId!)).toBe(tomorrowKamakura);
		expect(h.workerContexts).toHaveLength(0);
	} finally {
		await h.close();
	}
});

const localWeather = "今日の天気教えてよ。";
const earlierRun = "さて、ジョギングしてきますかね。";
const forecastToday =
	"今日（10/18）の鎌倉市は晴れ、最高24℃、降水確率は最大0%です（神奈川県東部の予報・5時発表）。";

async function rememberLocality(
	h: Awaited<ReturnType<typeof harness>>,
	text: string,
	key: string,
) {
	const messageId = crypto.randomUUID();
	await h.conversation.append({
		id: messageId,
		conversationId: "memory-source",
		role: "user",
		text,
		createdAt: new Date().toISOString(),
		runId: null,
	});
	const [saved] = await h.store.write((db) =>
		h.memory!.applyCurationInTransaction(db, {
			conversationId: "memory-source",
			items: [
				{
					op: "remember",
					kind: "personal_fact",
					key,
					text,
					messageId,
					quote: text,
				},
			],
		}),
	);
	expect(saved?.status).toBe("applied");
	return h.memory!.list().find((item) => item.text === text)!;
}

function localWeatherHarness(
	route: "intake" | "talk",
	scenario: {
		missing?: boolean;
		override?: "forged" | "unknown" | "overwriting";
		beforeForecast?: () => Promise<void>;
		unavailable?: () => boolean;
	} = {},
) {
	const phases: string[] = [];
	const service = weatherFetch();
	const h = harness({
		weather: {
			fetch: (async (input, init) => {
				const response = await service.fetch(input, init);
				if (String(input).includes("/city/")) await scenario.beforeForecast?.();
				return response;
			}) as typeof fetch,
		},
		memory: true,
		voiceText: localWeather,
		...(route === "intake"
			? {
					agency: {
						servesRepliesInTransaction: () => true,
						assign() {
							throw new Error("unexpected_assignment");
						},
						assignWorkInTransaction() {
							throw new Error("unexpected_assignment");
						},
					},
				}
			: {}),
		firstRound(_tools, question, messages) {
			if (question !== localWeather) return { text: "いってらっしゃい。" };
			return searchThenDelegate(isWeather, localWeather)(messages);
		},
		structuredResponse(messages) {
			if (choiceRound(messages) === "request") {
				const content = messages.at(-1)!.content;
				if (!content.includes("変更しない入力")) {
					phases.push("lookup");
					expect(content).not.toContain("七里ヶ浜に住んでいる");
					return {
						choice: "lookup_memory",
						query: "住んでいる地域",
						knownInputs: { day: "today" },
					};
				}
				phases.push("resolve");
				if (scenario.missing || scenario.unavailable?.())
					return { choice: "ask", say: "どの地域の予報を見ますか？" };
				expect(content).toContain("引っ越す前");
				const fact = content.match(/(fact_\d+) .*七里ヶ浜に住んでいる/)?.[1];
				expect(fact).toBeDefined();
				return {
					choice: "use_memory",
					memoryRef: scenario.override === "unknown" ? "fact_999" : fact,
					quote: scenario.override === "forged" ? "札幌" : "七里ヶ浜",
					...(scenario.override === "overwriting"
						? { knownInputs: { day: "tomorrow" } }
						: {}),
				};
			}
			if (route !== "intake") return undefined;
			const intake = JSON.parse(messages.at(-1)!.content);
			return intake.user === localWeather
				? {
						choice: "execute",
						kind: "feature",
						query: "weather.forecast",
						basis: "user",
						authority: localWeather,
						request: localWeather,
					}
				: { choice: "reply" };
		},
	});
	return { h, service, phases };
}

async function submitText(
	h: Awaited<ReturnType<typeof harness>>,
	text: string,
) {
	const run = await h.dialogue.submit({
		requestId: crypto.randomUUID(),
		conversationId: "main",
		text,
	});
	await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 });
	return run.id;
}

test.each(["intake", "talk"] as const)(
	"%s resolves the town in memory before asking and fetches just its forecast area",
	async (route) => {
		const fixture = localWeatherHarness(route);
		const h = await fixture.h;
		try {
			const current = await rememberLocality(
				h,
				"七里ヶ浜に住んでいる。",
				"residence.current",
			);
			await rememberLocality(
				h,
				"引っ越す前は深沢に住んでいると話した。",
				"residence.past",
			);
			await submitText(h, earlierRun);
			const runId = await submitText(h, localWeather);
			expect(h.dialogue.answerText(runId)).toBe(forecastToday);
			expect(fixture.phases).toEqual(["lookup", "resolve"]);
			expect(
				fixture.service.urls.filter((url) => url.includes("/city/")),
			).toEqual(["https://weather.tsukumijima.net/api/forecast/city/140010"]);
			expect(
				h.store.read((db) => h.routing.usageOfRunInTransaction?.(db, runId))
					?.request ?? null,
			).toBeNull();
			const evidence = h.store.read((db) =>
				h.memory!.referenceInputs.readRunInTransaction(db, runId),
			);
			expect(evidence?.sources).toContain(`memory:${current.id}`);
			const answer = h.conversation.get("main").messages.at(-1)!;
			const exchanges = h.store.read(
				(db) =>
					h.conversation.input.utterancesByMessageIdsInTransaction(db, "main", [
						answer.id,
					])[0]?.toolCalls,
			);
			expect(
				exchanges?.some(
					({ name }) => name === "delegate" || name === "read_memory",
				) ?? false,
			).toBe(false);
		} finally {
			await h.close();
		}
	},
);

test.each(["forged", "unknown", "overwriting"] as const)(
	"rejects %s memory-derived weather inputs before any forecast request",
	async (override) => {
		const fixture = localWeatherHarness("intake", { override });
		const h = await fixture.h;
		try {
			await rememberLocality(h, "七里ヶ浜に住んでいる。", "residence.current");
			await rememberLocality(
				h,
				"引っ越す前は深沢に住んでいると話した。",
				"residence.past",
			);
			const runId = await submitText(h, localWeather);
			expect(h.dialogue.answerText(runId)).not.toBe(forecastToday);
			expect(
				fixture.service.urls.filter((url) => url.includes("/city/")),
			).toEqual([]);
			expect(fixture.phases).toEqual(["lookup", "resolve"]);
		} finally {
			await h.close();
		}
	},
);

test("asks once when no personal fact matches the weather location", async () => {
	const fixture = localWeatherHarness("intake", { missing: true });
	const h = await fixture.h;
	try {
		const runId = await submitText(h, localWeather);
		expect(h.dialogue.answerText(runId)).toBe("どの地域の予報を見ますか？");
		expect(fixture.phases).toEqual(["lookup", "resolve"]);
		expect(fixture.service.urls).toEqual([]);
	} finally {
		await h.close();
	}
});

test("a memory withdrawn during forecast acquisition cannot become the answer", async () => {
	let invalidated = false;
	let withdraw: () => Promise<unknown>;
	const fixture = localWeatherHarness("intake", {
		unavailable: () => invalidated,
		async beforeForecast() {
			if (invalidated) return;
			invalidated = true;
			await withdraw();
		},
	});
	const h = await fixture.h;
	try {
		const item = await rememberLocality(
			h,
			"七里ヶ浜に住んでいる。",
			"residence.current",
		);
		await rememberLocality(
			h,
			"引っ越す前は深沢に住んでいると話した。",
			"residence.past",
		);
		withdraw = () =>
			h.memory!.maintenance.apply({
				conversationId: "main",
				active: false,
				refs: [{ kind: "state", id: item.id, revision: item.revision }],
			});
		const run = await submitText(h, localWeather);
		expect(invalidated).toBe(true);
		expect(h.dialogue.answerText(run) ?? "").not.toContain("鎌倉市");
		expect(
			h.store.read((db) => h.routing.usageOfRunInTransaction?.(db, run))
				?.outcome,
		).not.toBe("completed");
		expect(
			fixture.service.urls.filter((url) => url.includes("/city/")),
		).toHaveLength(1);
	} finally {
		await h.close();
	}
});

test("the voice path commits the forecast from a town-only memory without a question", async () => {
	const fixture = localWeatherHarness("intake");
	const h = await fixture.h;
	try {
		await rememberLocality(h, "七里ヶ浜に住んでいる。", "residence.current");
		await rememberLocality(
			h,
			"引っ越す前は深沢に住んでいると話した。",
			"residence.past",
		);
		await submitText(h, earlierRun);
		const session = crypto.randomUUID();
		const utterance = crypto.randomUUID();
		const wav = new Uint8Array(48);
		wav.set(new TextEncoder().encode("RIFF"));
		wav.set(new TextEncoder().encode("WAVE"), 8);
		h.voice.start(session, 1);
		await h.voice.accept(session, 1, 1, utterance, wav);
		await waitFor(() => h.voice.get(utterance)?.status === "input_ready");
		await h.voice.commit(utterance, h.voice.get(utterance)!.revision);
		await waitFor(() => h.voice.get(utterance)?.status === "ready", {
			timeout: 5000,
		});
		expect(h.dialogue.answerText(h.voice.get(utterance)!.runId!)).toBe(
			forecastToday,
		);
		expect(h.spoken.join("")).toBe(forecastToday);
		expect(fixture.phases).toEqual(["lookup", "resolve"]);
		expect(
			fixture.service.urls.filter((url) => url.includes("/city/")),
		).toHaveLength(1);
	} finally {
		await h.close();
	}
});
