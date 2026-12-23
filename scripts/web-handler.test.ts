import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webHandler } from "./web-handler";

const origin = "http://127.0.0.1:5173";
let dir: string;
let api: ReturnType<typeof Bun.serve>;
let handle: ReturnType<typeof webHandler>;
const logged: string[] = [];
beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), "web-handler-"));
	for (const [folder, name] of [
		["now", "new"],
		["before", "old"],
	] as const) {
		mkdirSync(join(dir, folder, "assets"), { recursive: true });
		writeFileSync(join(dir, folder, "index.html"), `page ${name}`);
		writeFileSync(join(dir, folder, `assets/${name}.js`), `script ${name}`);
	}
	writeFileSync(join(dir, "secret.txt"), "outside the build");
	api = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: async (request) =>
			Response.json(
				{
					path: new URL(request.url).pathname,
					authorization: request.headers.get("authorization"),
					origin: request.headers.get("origin"),
					length: request.headers.get("content-length"),
					body: await request.text(),
				},
				{ headers: { "X-Frame-Options": "SAMEORIGIN" } },
			),
	});
	handle = webHandler({
		folders: () => [join(dir, "now"), join(dir, "before")],
		origin,
		api: api.url.origin,
		token: "the-token",
		log: (message) => logged.push(message),
	});
});
afterAll(async () => {
	await api.stop(true);
	rmSync(dir, { recursive: true, force: true });
});
const ask = (path: string, init: RequestInit = {}) =>
	handle(
		new Request(origin + path, {
			...init,
			headers: { host: "127.0.0.1:5173", ...init.headers },
		}),
	);

test("a name made to point at this machine gets nothing", async () => {
	const status = async (host: string, path: string) =>
		(await ask(path, { headers: { host, "sec-fetch-site": "same-origin" } }))
			.status;
	for (const path of ["/", "/api/conversations", "/oauth/google/callback"])
		expect(await status("rebind.example:5173", path)).toBe(403);
	expect(await status("127.0.0.1.example:5173", "/api/x")).toBe(403);
	for (const host of ["127.0.0.1:5173", "localhost:5173", "[::1]:5173"])
		expect(await status(host, "/api/conversations")).toBe(200);
});

test("only the screen's own requests get the API credential", async () => {
	const sent = async (path: string, headers: Record<string, string>) =>
		(await ask(path, { headers })).json();
	expect(await sent("/api/x", { "sec-fetch-site": "same-origin" })).toEqual({
		path: "/api/x",
		authorization: "Bearer the-token",
		origin,
		length: null,
		body: "",
	});
	const others: Record<string, string>[] = [
		{ origin: "http://foreign.invalid", "sec-fetch-site": "same-origin" },
		{ "sec-fetch-site": "cross-site" },
		{ authorization: "Bearer guessed" },
	];
	for (const headers of others)
		expect((await sent("/api/x", headers)).authorization).toBeNull();
	expect(
		(
			await sent("/oauth/google/callback?code=c", {
				"sec-fetch-site": "same-origin",
			})
		).authorization,
	).toBeNull();
});

test("a body reaches the API with its length, which the API's limits read", async () => {
	const answer = await ask("/api/x", {
		method: "POST",
		body: "hello",
		headers: { origin, "content-length": "5" },
	});
	expect(await answer.json()).toMatchObject({ body: "hello", length: "5" });
});

test("what Google's sign-in brings back is not logged when the API is away", async () => {
	const alone = webHandler({
		folders: () => [],
		origin,
		api: "http://127.0.0.1:1",
		token: "the-token",
		log: (message) => logged.push(message),
	});
	const answer = await alone(
		new Request(`${origin}/oauth/google/callback?code=private&state=private`, {
			headers: { host: "127.0.0.1:5173" },
		}),
	);
	expect(answer.status).toBe(500);
	expect(logged).toHaveLength(1);
	expect(logged[0]).toContain("/oauth/google/callback");
	expect(logged[0]).not.toContain("private");
});

test("addresses of the app open the page; files are the build's, or those of the build before it", async () => {
	const text = async (path: string) => {
		const answer = await ask(path);
		return [answer.status, await answer.text()];
	};
	expect(await text("/")).toEqual([200, "page new"]);
	expect(await text("/excalidraw?id=1")).toEqual([200, "page new"]);
	expect(await text("/assets/new.js")).toEqual([200, "script new"]);
	expect(await text("/assets/old.js")).toEqual([200, "script old"]);
	expect(await text("/assets/gone.js")).toEqual([404, ""]);
	expect(await text("/..%2f..%2fsecret.txt")).toEqual([404, ""]);
	expect(await text("/%E0%A4%A")).toEqual([400, ""]);
	expect((await ask("/", { method: "POST" })).status).toBe(404);
});

test("a named file is kept by the browser, the page is asked for again", async () => {
	expect((await ask("/assets/new.js")).headers.get("cache-control")).toContain(
		"immutable",
	);
	const page = await ask("/");
	expect(page.headers.get("cache-control")).toBe("no-cache");
	const again = await ask("/", {
		headers: { "if-none-match": page.headers.get("etag")! },
	});
	expect(again.status).toBe(304);
});

test("other names of this machine move to the one address, and only the drawing page may be framed", async () => {
	const moved = await handle(
		new Request("http://localhost:5173/a?b=1", {
			headers: { host: "localhost:5173" },
		}),
	);
	expect(moved.status).toBe(307);
	expect(moved.headers.get("location")).toBe(`${origin}/a?b=1`);
	const framed = async (path: string) => {
		const { headers } = await ask(path);
		return [
			headers.get("x-frame-options"),
			/frame-ancestors '(\w+)'/.exec(
				headers.get("content-security-policy") ?? "",
			)?.[1],
		];
	};
	expect(await framed("/")).toEqual(["DENY", "none"]);
	expect(await framed("/excalidraw")).toEqual(["SAMEORIGIN", "self"]);
	// The API's own answer stands.
	expect(await framed("/api/x")).toEqual(["SAMEORIGIN", "none"]);
});
