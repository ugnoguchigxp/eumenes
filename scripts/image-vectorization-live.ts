import { strict as assert } from "node:assert";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { chromium, type Page } from "@playwright/test";
import sharp from "sharp";
import { createApp } from "../api/application/app";
import { appModules } from "../api/application/app-modules";
import { createLifecycleRunner } from "../api/application/lifecycle";
import { appServices } from "../api/application/server-app-services";
import { createLifecycles } from "../api/application/server-lifecycles";
import { buildServices } from "../api/application/server-services";
import { imageImportView } from "../api/domains/image/contracts/imports";
import { conversionWorkspace } from "../api/domains/image-vectorization/contracts";
import { imageLibrary } from "../api/domains/larm/contracts";
import { resolveLarmToken } from "../api/infrastructure/auth-config";
import { loadConfig } from "../api/infrastructure/config";
import { sha256Hex } from "../api/infrastructure/digest";
import { formatResourceUri } from "../api/domains/resources";
import { liveLarmSettings } from "./live-larm";

const origin = "http://127.0.0.1:5173";
const artifactId = "artifact:image-vectorization.workspace@1";
const workspacePath = "/api/image-vectorizations";
const samples = [
	{
		name: "図形",
		body: '<circle cx="74" cy="78" r="41" fill="#24589c"/><rect x="137" y="44" width="66" height="66" rx="5" fill="#18a389"/>',
	},
	{
		name: "グラフ",
		body: '<path d="M35 25V132H211" fill="none" stroke="#243247" stroke-width="2"/><g fill="#24589c"><rect x="58" y="95" width="29" height="37"/><rect x="108" y="70" width="29" height="62"/><rect x="158" y="39" width="29" height="93"/></g><g font-family="sans-serif" font-size="15" text-anchor="middle"><text x="72" y="87">10</text><text x="122" y="62">20</text><text x="172" y="31">30</text></g>',
	},
	{
		name: "日本語図解",
		body: '<rect x="18" y="50" width="80" height="58" rx="8" fill="#24589c"/><path d="M103 79H135 M126 71L135 79L126 87" fill="none" stroke="#223148" stroke-width="4"/><rect x="142" y="50" width="80" height="58" rx="8" fill="#118979"/><g font-family="Hiragino Sans, Noto Sans CJK JP, sans-serif" font-size="22" text-anchor="middle" fill="white"><text x="58" y="87">受付</text><text x="182" y="87">完了</text></g>',
	},
];

/** Observe only this process's dedicated connections. The report includes no request bodies or credentials. */
function observeLarm() {
	const native = globalThis.fetch;
	const owned = new Set<string>();
	const calls: {
		step: string;
		status: number;
		ms: number;
		id?: string;
		digest?: string;
	}[] = [];
	globalThis.fetch = (async (input, init) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		const method = init?.method ?? "GET";
		const path = url.pathname;
		const id = /^\/v1\/agent-connections\/([\w-]+)/.exec(path)?.[1];
		const discovery =
			path === "/v3/agent-profiles" &&
			url.searchParams.get("profile") === "imageVectorization";
		const create =
			method === "POST" &&
			path === "/v1/agent-connections" &&
			JSON.parse(String(init?.body)).profile === "imageVectorization";
		const inference = method === "POST" && path === "/v1/images/vectorize";
		const step = discovery
			? "discover"
			: create
				? "create"
				: inference
					? "infer"
					: id && owned.has(id)
						? method === "DELETE"
							? "release"
							: path.endsWith("/claim")
								? "claim"
								: "readiness"
						: null;
		const start = performance.now();
		let response: Response;
		try {
			response = await native(input, init);
		} catch (error) {
			if (step)
				calls.push({
					step,
					status: 0,
					ms: Math.round(performance.now() - start),
					id,
				});
			throw error;
		}
		if (!step) return response;
		const entry = {
			step,
			status: response.status,
			ms: Math.round(performance.now() - start),
			id,
		} as (typeof calls)[number];
		if (create && response.ok) {
			const created = (await response.clone().json()) as { id?: unknown };
			if (typeof created.id === "string") {
				owned.add(created.id);
				entry.id = created.id;
			}
		}
		if (inference && response.ok) {
			const result = (await response.clone().json()) as { svg?: unknown };
			if (typeof result.svg === "string") entry.digest = sha256Hex(result.svg);
		}
		calls.push(entry);
		return response;
	}) as typeof fetch;
	return {
		calls,
		restore: () => {
			globalThis.fetch = native;
		},
	};
}

async function mountBrowserRoutes(
	page: Page,
	app: ReturnType<typeof createApp>,
	apiToken: string,
	savedImageId: string,
) {
	const webRoot = resolve("dist-web");
	await page.route(`${origin}/**`, async (route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname;
		if (path === "/api/events") return route.fulfill({ status: 204 });
		if (path.startsWith("/api/")) {
			const headers = new Headers(await request.allHeaders());
			headers.set("Authorization", `Bearer ${apiToken}`);
			const body = request.postDataBuffer();
			const response = await app.request(request.url(), {
				headers,
				method: request.method(),
				...(body ? { body: new Uint8Array(body) } : {}),
			});
			if (path === "/api/images/library" && response.ok) {
				const data = imageLibrary.parse(await response.json());
				const images = data.images.filter((image) => image.id === savedImageId);
				return route.fulfill({
					json: {
						...data,
						images,
						totalBytes: images.reduce((sum, image) => sum + image.bytes, 0),
					},
				});
			}
			return route.fulfill({
				status: response.status,
				headers: Object.fromEntries(response.headers),
				body: Buffer.from(await response.arrayBuffer()),
			});
		}
		const file = resolve(webRoot, `.${path === "/" ? "/index.html" : path}`);
		if (!file.startsWith(webRoot + sep)) return route.fulfill({ status: 404 });
		const asset = Bun.file(file);
		return (await asset.exists())
			? route.fulfill({
					status: 200,
					contentType: asset.type,
					body: Buffer.from(await asset.arrayBuffer()),
				})
			: route.fulfill({ status: 404 });
	});
}

async function run() {
	const saved = liveLarmSettings();
	const larmToken = resolveLarmToken(process.env);
	assert(saved.baseUrl && larmToken, "saved_larm_connection_unconfigured");
	assert(await Bun.file("dist-web/index.html").exists(), "web_build_required");
	const directory = await mkdtemp(
		join(tmpdir(), "eumenes-vectorization-live-"),
	);
	const output = resolve(
		"verification-reports/image-vectorization",
		new Date().toISOString().replace(/[:.]/g, "-"),
	);
	await mkdir(output, { recursive: true });
	const apiToken = crypto.randomUUID();
	const config = loadConfig({
		EUMENES_DB: join(directory, "db.sqlite3"),
		EUMENES_ORIGIN: origin,
		EUMENES_LOG_FILE: "-",
		LARM_API_TOKEN: larmToken,
		EUMENES_LARM_PROVIDER_HOSTS: process.env.EUMENES_LARM_PROVIDER_HOSTS,
	});
	const trace = observeLarm();
	const checks: {
		sample: string;
		jobId: string;
		downloadedBytes?: number;
		outputTokens?: number;
		inferenceMs?: number;
	}[] = [];
	let lifecycle: ReturnType<typeof createLifecycleRunner> | undefined;
	let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
	let cleanupImage: (() => Promise<void>) | undefined;
	try {
		const services = await buildServices(config);
		lifecycle = createLifecycleRunner(
			createLifecycles(services, { name: "http" }),
		);
		const app = createApp({
			token: apiToken,
			origin,
			modules: appModules(appServices(services)),
		});
		const api = async (path: string, init?: RequestInit) =>
			app.request(path, {
				...init,
				headers: { Authorization: `Bearer ${apiToken}`, ...init?.headers },
			});
		const settings = services.settings.get();
		const configured = await api("/api/settings/apply", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				requestId: crypto.randomUUID(),
				expectedRevision: settings.revision,
				settings: {
					...settings,
					larm: {
						...settings.larm,
						baseUrl: saved.baseUrl,
						audience: saved.audience,
					},
				},
				keys: [],
				confirmLarmOrigin: new URL(saved.baseUrl).origin,
			}),
		});
		assert.equal(configured.status, 200, "settings_apply_failed");
		services.queue.start();
		const probe = () =>
			api(workspacePath)
				.then((r) => r.json())
				.then((v) => conversionWorkspace.parse(v));
		const sourceRefs = new Map<string, string>();
		let savedImageId = "";
		for (const sample of samples) {
			const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"><rect width="240" height="160" fill="white"/>${sample.body}</svg>`;
			const png = await sharp(Buffer.from(svg)).png().toBuffer();
			await writeFile(join(output, `${sample.name}.png`), png);
			const form = new FormData();
			form.append(
				"file",
				new File([new Uint8Array(png)], `${sample.name}.png`, {
					type: "image/png",
				}),
			);
			if (sample.name === "グラフ") {
				const path = "/api/images/imports";
				const requestId = crypto.randomUUID();
				const uploaded = await api(`${path}?requestId=${requestId}`, {
					method: "POST",
					body: form,
				});
				assert.equal(uploaded.status, 200, "library_import_failed");
				let receipt = imageImportView.parse(await uploaded.json());
				const until = Date.now() + 45_000;
				while (
					["pending", "unknown"].includes(receipt.status) &&
					Date.now() < until
				) {
					await Bun.sleep(500);
					receipt = imageImportView.parse(
						await (await api(`${path}/${requestId}`)).json(),
					);
				}
				assert(
					receipt.status === "succeeded" && receipt.artifact,
					"library_import_unconfirmed",
				);
				savedImageId = receipt.artifact.id;
				const imagePath = `/api/images/${encodeURIComponent(savedImageId)}`;
				cleanupImage = async () => {
					assert.equal(
						(await api(imagePath, { method: "DELETE" })).status,
						200,
						"fixture_image_cleanup_failed",
					);
				};
				sourceRefs.set(sample.name, formatResourceUri("image", savedImageId));
				continue;
			}
			const uploaded = await api(
				`/api/conversations/main/scratch?requestId=${crypto.randomUUID()}`,
				{
					method: "POST",
					body: form,
				},
			);
			assert.equal(uploaded.status, 201, "attachment_failed");
			const { uri } = (await uploaded.json()) as { uri: string };
			sourceRefs.set(sample.name, uri);
		}
		assert.equal((await probe()).availability, "available");
		browser = await chromium.launch({ args: ["--mute-audio"] });
		const page = await browser.newPage({
			viewport: { width: 1440, height: 920 },
			acceptDownloads: true,
			serviceWorkers: "block",
		});
		await mountBrowserRoutes(page, app, apiToken, savedImageId);
		await page.goto(origin, { waitUntil: "domcontentloaded" });
		await page
			.getByRole("button", { name: "アーティファクトを開く" })
			.click({ timeout: 20_000 });
		await page
			.getByRole("menuitem", { name: "SVG変換", exact: true })
			.click({ timeout: 20_000 });
		const panel = page.getByRole("region", { name: "SVG変換", exact: true });
		const convert = panel.getByRole("button", {
			name: "SVGに変換",
			exact: true,
		});
		const attachments = panel.getByRole("button", { name: "添付画像を選ぶ" });
		const select = async (name: string) => {
			if (name !== "グラフ") {
				await attachments.click();
				await panel
					.getByRole("button", { name: `${name}.pngを選ぶ`, exact: true })
					.click();
				return;
			}
			await panel.getByRole("button", { name: "保存画像を選ぶ" }).click();
			const card = panel.getByRole("article").filter({
				has: page.locator(
					`img[src="/api/images/${encodeURIComponent(savedImageId)}/content"]`,
				),
			});
			await card.getByRole("button", { name: /を選ぶ$/ }).click();
			await panel.getByRole("button", { name: "この画像を使う" }).click();
		};
		await attachments.waitFor({ timeout: 20_000 });
		assert.equal(
			trace.calls.filter(({ step }) =>
				["create", "claim", "infer"].includes(step),
			).length,
			0,
		);

		for (const sample of samples) {
			if (sample.name === "日本語図解") {
				await select(sample.name);
				await convert.click();
				await panel
					.getByText("SVGに変換しています", { exact: true })
					.waitFor({ timeout: 150_000 });
				await panel.getByRole("button", { name: "生成を取り消す" }).click();
				await panel
					.getByText("取消済み", { exact: true })
					.waitFor({ timeout: 30_000 });
				const cancelled = (await probe()).jobs[0]!;
				assert.equal(cancelled.state, "cancelled");
				assert.equal(cancelled.releaseUnconfirmed, false);
				assert.equal(
					(await api(`${workspacePath}/${cancelled.id}/svg`)).status,
					404,
				);
				checks.push({ sample: "取消", jobId: cancelled.id });
				console.log("実LARMの変換を取り消し、Connectionを解放しました。");
			}
			await select(sample.name);
			const submitted = page.waitForResponse(
				(response) =>
					response.url().endsWith("/api/toolchain-actions") &&
					response.request().method() === "POST",
			);
			await convert.click();
			const accepted = await (await submitted).json();
			assert.equal(
				accepted.status,
				"accepted",
				`ui_action_${accepted.errorCode ?? accepted.status}`,
			);
			const jobId: string = accepted.result.receipt.jobId;
			if (sample === samples[0]) {
				const registration = await api(
					`/api/toolchain-artifacts/${encodeURIComponent(artifactId)}`,
				);
				const { scopeRef } = (await registration.json()) as {
					scopeRef: string;
				};
				const overlapping = await api("/api/toolchain-actions", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						version: 1,
						eventId: crypto.randomUUID(),
						eventCreatedAt: new Date().toISOString(),
						eventExpiresAt: new Date(Date.now() + 60_000).toISOString(),
						artifactId: "live-check",
						artifactRevisionId: artifactId,
						scopeRef,
						source: "vectorization",
						sourceRevision: 0,
						actionId: "convert",
						input: { imageRef: sourceRefs.get(sample.name) },
					}),
				});
				assert.equal(
					(await overlapping.json()).errorCode,
					"vectorization_busy",
				);
			}
			await panel
				.getByText("保存済み", { exact: true })
				.or(panel.getByText("変換できませんでした", { exact: true }))
				.waitFor({ timeout: 480_000 });
			const job = (await probe()).jobs.find(
				(candidate) => candidate.id === jobId,
			);
			assert(
				job?.artifact && job.state === "completed" && !job.releaseUnconfirmed,
				`svg_not_saved_or_release_unconfirmed:${job?.errorCode ?? job?.state ?? "missing"}`,
			);
			assert.equal(job.source.ref, sourceRefs.get(sample.name));
			for (const name of ["元画像", "変換したSVG"]) {
				const image = panel.getByRole("img", { name, exact: true });
				await image.waitFor({ timeout: 20_000 });
				await image.evaluate((img) => (img as HTMLImageElement).decode());
			}
			const pendingDownload = page.waitForEvent("download");
			await panel.getByRole("button", { name: "SVGをダウンロード" }).click();
			const download = await pendingDownload;
			assert.equal(download.suggestedFilename(), job.artifact.name);
			const destination = join(output, `${sample.name}.svg`);
			await download.saveAs(destination);
			const file = await readFile(destination);
			const wire = trace.calls
				.filter(({ step, status }) => step === "infer" && status === 200)
				.at(-1);
			assert.equal(
				sha256Hex(file),
				wire?.digest,
				"download_must_match_the_provider_bytes",
			);
			await panel.screenshot({
				path: join(output, `${sample.name}-artifact.png`),
			});
			checks.push({
				sample: sample.name,
				jobId,
				downloadedBytes: file.length,
				outputTokens: job.artifact.metadata.usage.outputTokens,
				inferenceMs: job.artifact.metadata.timings.inferenceMs,
			});
			console.log(
				`${sample.name}の変換・プレビュー・原本ダウンロード・解放を確認しました。`,
			);
		}
		await panel.getByRole("button", { name: "SVG一覧", exact: true }).click();
		const thumbnail = panel.getByRole("img", { name: "図形.svg", exact: true });
		await thumbnail.evaluate((img) => (img as HTMLImageElement).decode());
		await panel.screenshot({ path: join(output, "SVG一覧.png") });
		await panel
			.getByRole("button", { name: "図形.svgを表示", exact: true })
			.click();
		await panel
			.getByText("図形.svg", { exact: true })
			.waitFor({ timeout: 20_000 });
		const previous = panel.getByRole("img", {
			name: "変換したSVG",
			exact: true,
		});
		await previous.evaluate((img) => (img as HTMLImageElement).decode());
		const created = trace.calls.filter(
			(entry) => entry.step === "create" && entry.id,
		);
		const released = trace.calls.filter(
			(entry) => entry.step === "release" && [200, 204].includes(entry.status),
		);
		assert.equal(created.length, 4, "unexpected_connection_count");
		assert.deepEqual(
			released.map((entry) => entry.id),
			created.map((entry) => entry.id),
		);
		assert.equal(
			trace.calls.filter((entry) => entry.step === "infer").length,
			4,
		);
		await page.setViewportSize({ width: 390, height: 844 });
		await panel.screenshot({ path: join(output, "狭幅-artifact.png") });
	} finally {
		try {
			await browser?.close();
			await cleanupImage?.();
		} finally {
			await lifecycle?.closeAll(20_000);
			trace.restore();
			await writeFile(
				join(output, "report.json"),
				JSON.stringify({ checks, calls: trace.calls }, null, 2) + "\n",
			);
			console.log(output);
			await rm(directory, { recursive: true, force: true });
		}
	}
}

if (process.argv[2] !== "--run")
	throw new Error("Usage: bun scripts/image-vectorization-live.ts --run");
await run();
