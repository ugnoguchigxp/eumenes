import { z } from "zod";
import { getLogger } from "../../infrastructure/logger";
import type { ExternalUsageInference } from "../../domains/inference";
import { runProjectWebResearch } from "../../domains/web-note";
import { createCodexWebNote } from "../web-note/codex-web-note";
import type { Research } from "./preparation";

const err = () => new Error("project_public_research_unavailable");
const official: Readonly<Record<string, readonly string[]>> = {
	bun: ["bun.com", "bun.sh"],
	node: ["nodejs.org"],
	typescript: ["www.typescriptlang.org"],
	vite: ["vite.dev"],
	"@playwright/test": ["playwright.dev"],
	hono: ["hono.dev"],
	zod: ["zod.dev"],
	react: ["react.dev"],
};
const result = z
	.array(
		z.strictObject({
			url: z.url(),
			heading: z.string().min(1).max(300),
			quote: z.string().min(15).max(300),
			fact: z.string().min(1).max(1800),
		}),
	)
	.min(1)
	.max(6);

const subjects = {
	runtime: "version-specific runtime behavior",
	testing: "supported automated test behavior and documented limitations",
	compatibility: "version compatibility, migration and deprecation boundaries",
};

function officialUrl(value: string, hosts: readonly string[]) {
	const url = new URL(value);
	if (
		url.protocol !== "https:" ||
		url.username ||
		url.password ||
		url.port ||
		!hosts.includes(url.hostname)
	)
		throw err();
	return url;
}

async function inspectPage(url: URL, signal: AbortSignal) {
	const response = await fetch(url, {
		signal,
		redirect: "error",
		headers: { Accept: "text/html, text/plain" },
	});
	if (!response.ok || !response.body) throw err();
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let text = "";
	try {
		while (text.length < 512 * 1024) {
			const part = await reader.read();
			if (part.done) break;
			text += decoder.decode(part.value, { stream: true });
		}
	} finally {
		await reader.cancel().catch(() => {});
	}
	return text
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.toLowerCase();
}

export function projectResearch(
	env: Readonly<Record<string, string | undefined>>,
	inference: ExternalUsageInference,
	publication: () => string | undefined,
): Research {
	const run = createCodexWebNote(env, undefined, inference);
	return async (question, signal) => {
		const version = publication();
		const hosts = official[question.stack];
		if (
			!version ||
			!hosts ||
			!run.turn ||
			!/^\d{1,3}\.\d{1,3}\.\d{1,4}$/.test(question.version)
		)
			return [];
		const started = Date.now();
		const request = AbortSignal.any([signal, AbortSignal.timeout(90000)]);
		const subject = "projects:public-docs-" + crypto.randomUUID();
		try {
			const answer = await runProjectWebResearch(
				run.turn,
				[
					"Find primary documentation about " +
						subjects[question.topic] +
						" for " +
						question.stack +
						" " +
						question.version +
						".",
					"Search only official sources at " +
						hosts.join(", ") +
						". Return JSON array items with url, heading (exact primary document section heading) quote (a short contiguous excerpt that establishes the behavior) and fact (what applies to this release, including constraints). Return [] if applicability cannot be established.",
				].join("\n"),
				request,
			);
			request.throwIfAborted();
			if (!answer.searches || version !== publication()) throw err();
			const rows = result.parse(
				JSON.parse(
					answer.text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""),
				),
			);
			const checked = [];
			for (const row of rows) {
				const url = officialUrl(row.url, hosts);
				const page = await inspectPage(url, request);
				const normalize = (value: string) =>
					value.trim().replace(/\s+/g, " ").toLowerCase();
				if (
					page.includes(normalize(row.heading)) &&
					page.includes(normalize(row.quote))
				)
					checked.push({
						url: row.url,
						heading: row.heading,
						fact: row.fact,
						id: "W" + (checked.length + 1),
						version: question.version,
						observedOn: new Date().toISOString().slice(0, 10),
					});
			}
			if (!checked.length || version !== publication()) throw err();
			await run.record?.({
				subject,
				model: null,
				started,
				ended: Date.now(),
				status: "succeeded",
				reason: null,
				usage: answer.usage,
			});
			return checked;
		} catch {
			signal.throwIfAborted();
			getLogger("projects").warn("project.public_research_unavailable", {
				reason: "source_not_confirmed",
			});
			return [];
		}
	};
}
