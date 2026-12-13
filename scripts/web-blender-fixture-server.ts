import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedModelUpgrade } from "../api/application/media/model-archive.fixture";
import { harness } from "../api/application/toolchain/toolchain.fixture";
import type { LarmPort } from "../api/domains/larm";
import { createLiveLarm } from "./live-larm";

import { configureLogging } from "../api/infrastructure/logger";
if (process.env.EUMENES_BLENDER_TEST_LOG)
	configureLogging({
		file: process.env.EUMENES_BLENDER_TEST_LOG,
		level: "info",
	});

const scripted: LarmPort = {
	status: () => ({ state: "ready", capabilities: ["llm"] }),
	connect: async () => {},
	close: async () => {},
	transcribe: async () => "",
	speak: async () => new Uint8Array(48),
	async answer(messages) {
		const system = messages[0]!.content;
		if (system.includes("転記された発話の主要な言語"))
			return JSON.stringify({
				status: "identified",
				languages: ["ja"],
				confidence: 0.99,
			});
		if (system.includes("TOOLS=")) {
			const text = messages.map((m) => m.content).join("\n");
			if (text.includes("選択 seat"))
				return JSON.stringify({
					action: "invoke",
					tool: "web-blender.propose",
					arguments: {
						change: {
							type: "createProject",
							title: "検査用の台座",
							source: 'units("mm")\nbase = box(80,80,5,z0=0)',
						},
						expectations: [
							{
								kind: "size",
								part: "base",
								mm: [80, 80, 5],
								toleranceMm: 0.05,
							},
						],
					},
					text: "新しい台座の候補を検査します。",
				});
			const rear = text.includes("画面右の単位ベクトル -1,0,0");
			if (!text.includes("選択 rest") && !rear)
				return JSON.stringify({
					action: "reply",
					text: "選択を確認できません。",
				});
			return JSON.stringify({
				action: "invoke",
				tool: "web-blender.propose",
				arguments: rear
					? {
							change: { type: "translate", part: "lip", deltaMm: [-1, 0, 0] },
							expectations: [],
						}
					: {
							change: { type: "params", values: { angle: 10 } },
							expectations: [
								{
									kind: "slope",
									part: "rest",
									axis: "y",
									zMm: [20, 70],
									degrees: 10,
									toleranceDeg: 0.1,
								},
								{ kind: "contact", a: "base", b: "rest" },
							],
						},
				text: "変更候補の検査を依頼しました。",
			});
		}
		return "変更の状態を確認しました。";
	},
};
// The opt-in cloud test goes through Eumenes settings and its own HTTP adapter.
// Resolve the requested ID against the provider catalog before creating a DB.
async function openAiTestConnection() {
	const envRef = process.env.OPEN_AI_API_KEY
		? "OPEN_AI_API_KEY"
		: "OPENAI_API_KEY";
	const key = process.env[envRef];
	const requested = process.env.WB_LLM_MODEL;
	if (!key || !requested) throw Error("missing_cloud_test_settings");
	const baseUrl = "https://api.openai.com/v1";
	const response = await fetch(`${baseUrl}/models`, {
		headers: { authorization: `Bearer ${key}` },
		redirect: "error",
		signal: AbortSignal.timeout(10000),
	});
	if (!response.ok) throw Error("cloud_test_catalog_unavailable");
	const catalog = (await response.json()) as { data: { id: string }[] };
	const selected = catalog.data.find((entry) => entry.id === requested);
	if (!selected) throw Error("cloud_test_model_unavailable");
	return { envRef, baseUrl, model: selected.id };
}
const mode = process.env.EUMENES_LIVE_BLENDER;
const cloud = mode === "openai" ? await openAiTestConnection() : null;
const model: LarmPort =
	mode === "1"
		? createLiveLarm(process.env, { agentSessions: true })
		: cloud
			? {
					...scripted,
					status: () => ({ state: "unconfigured", capabilities: [] }),
					async answer() {
						throw Error("unexpected_local_model");
					},
				}
			: scripted;
const directory =
	process.env.EUMENES_BLENDER_UPGRADE === "1"
		? mkdtempSync(join(tmpdir(), "blender-upgrade-"))
		: undefined;
if (directory) await seedModelUpgrade(directory);
const h = await harness({
	directory,
	resources: true,
	model,
	settingsEnv: cloud ? { [cloud.envRef]: process.env[cloud.envRef] } : {},
});
const settings = h.settings.get();
if (cloud) {
	const connectionId = crypto.randomUUID();
	const id = crypto.randomUUID();
	settings.connections.push({
		id: connectionId,
		kind: "openai-compatible",
		name: "Web Blender test",
		baseUrl: cloud.baseUrl,
		enabled: true,
		epoch: 0,
		envRef: cloud.envRef,
	});
	settings.resources.push({
		id,
		connectionId,
		purpose: "llm",
		model: cloud.model,
		contextWindow: 128000,
		voice: null,
	});
	settings.routes.llm = {
		...settings.routes.llm,
		mode: "cloud-only",
		cloudAllowed: true,
		fallbackId: id,
	};
}
await h.settings.apply({
	requestId: crypto.randomUUID(),
	expectedRevision: settings.revision,
	settings: { ...settings, voice: { ...settings.voice, autoSpeak: false } },
	keys: [],
});
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.EUMENES_PORT),
	fetch: h.app.fetch,
	idleTimeout: 60,
});
const stop = async () => {
	await server.stop(true);
	await h.close();
	if (directory) rmSync(directory, { recursive: true, force: true });
	process.exit(0);
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
