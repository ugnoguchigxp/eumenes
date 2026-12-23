import { expect, test } from "bun:test";
import type { WebNoteAttempt } from "../../domains/web-note";
import { researchPublicDocumentation } from "./preparation-research";

const middleware = { stack: "hono", topic: "middleware", version: "4.1.0" };
const docs = "https://hono.dev/releases/4.1.0";
const page = (content: string) =>
	new Response(
		`<title>Hono 4.1.0</title><h1>Hono 4.1.0</h1><h2>Middleware</h2><p>${content}</p>`,
		{ headers: { "Content-Type": "text/html" } },
	);
const signal = () => new AbortController().signal;
const usage = { input: 14, cachedInput: 0, output: 9, reasoning: 2 };

test("a term match is a candidate until the paragraph answers the actual public question", async () => {
	const modes: string[] = [];
	const records: WebNoteAttempt[] = [];
	const mention = "This release includes an updated middleware example.";
	const lookup = researchPublicDocumentation(
		{
			async turn({ webSearch, prompt }) {
				modes.push(webSearch);
				if (webSearch === "live")
					return { text: JSON.stringify([{ url: docs }]), searches: 1, usage };
				expect(prompt).toContain("middleware registration and execution order");
				expect(prompt).toContain(mention);
				return { text: "[]", searches: 0, usage };
			},
			async record(attempt) {
				records.push(attempt);
			},
		},
		() => "public",
		async () => page(mention),
	);
	expect(await lookup(middleware, signal())).toEqual([]);
	expect(modes).toEqual(["live", "disabled"]);
	expect(records.map((item) => item.usage)).toEqual([usage, usage]);
	expect(new Set(records.map((item) => item.subject)).size).toBe(2);
});

test("official redirects and an unavailable usage ledger do not discard applicable evidence", async () => {
	const calls: string[] = [];
	const original = "https://bun.sh/blog/v1.2";
	const canonical = "https://bun.com/blog/v1.2";
	const quote =
		"Migrating the binary lockfile requires the --save-text-lockfile flag.";
	const lookup = researchPublicDocumentation(
		{
			async turn({ webSearch }) {
				return webSearch === "live"
					? {
							text: JSON.stringify([
								{ url: original, heading: "Migration", quote },
							]),
							searches: 1,
							usage,
						}
					: { text: "[1]", searches: 0, usage };
			},
			async record() {
				throw new Error("Fixture ledger unavailable");
			},
		},
		() => "public",
		async (url, options) => {
			expect(options.redirect).toBe("manual");
			calls.push(url.href);
			return url.href === original
				? new Response(null, { status: 301, headers: { Location: canonical } })
				: new Response(`<h1>Bun 1.2</h1><h2>Migration</h2><p>${quote}</p>`, {
						headers: { "Content-Type": "text/html" },
					});
		},
	);
	expect(
		await lookup(
			{ stack: "bun", topic: "lockfile", version: "1.2.0" },
			signal(),
		),
	).toMatchObject([
		{ url: canonical, versionEvidence: "Bun 1.2", fact: quote },
	]);
	expect(calls).toEqual([original, canonical]);
});

test("a redirect to a nonofficial host is not followed and search usage is retained", async () => {
	const calls: string[] = [];
	const records: WebNoteAttempt[] = [];
	const lookup = researchPublicDocumentation(
		{
			async turn({ webSearch }) {
				expect(webSearch).toBe("live");
				return { text: JSON.stringify([{ url: docs }]), searches: 1, usage };
			},
			async record(attempt) {
				records.push(attempt);
			},
		},
		() => "public",
		async (url) => {
			calls.push(url.href);
			return new Response(null, {
				status: 302,
				headers: { Location: "https://example.invalid/doc" },
			});
		},
	);
	expect(await lookup(middleware, signal())).toEqual([]);
	expect(calls).toEqual([docs]);
	expect(records.map((item) => item.usage)).toEqual([usage]);
});
