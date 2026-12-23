import { isIP } from "node:net";
import { resolve, sep } from "node:path";
import {
	canonicalLoopbackRedirect,
	shouldAuthorize,
} from "../api/infrastructure/dev-proxy";

/** Between two parties only, or decided anew by who sends the message on. */
const hopByHop = [
	"connection",
	"keep-alive",
	"proxy-connection",
	"te",
	"trailer",
	"transfer-encoding",
	"upgrade",
];
const oauthPath = /^\/oauth\/google\/(callback|result)$/;

/**
 * Whether the request names this machine. Any other name is a page elsewhere whose name was made to point here;
 * to the browser it would be of one origin with this server, and get the API's credential with its requests.
 */
function namesThisMachine(host: string | null, origin: string) {
	if (!host || !URL.canParse(`http://${host}`)) return false;
	const { hostname } = new URL(`http://${host}`);
	return (
		hostname === new URL(origin).hostname ||
		/(^|\.)localhost$/.test(hostname) ||
		isIP(hostname.replace(/^\[|\]$/g, "")) !== 0
	);
}

/**
 * CSP for the SPA. Built files only, so no inline script is needed.
 */
function spaCsp(embedded: boolean, worksFrame?: string): string {
	return [
		"default-src 'self'",
		// The voice detector runs its model in WebAssembly (compiled, never evaluated as script).
		"script-src 'self' 'wasm-unsafe-eval'",
		"style-src 'self' 'unsafe-inline'",
		// Images are same-origin API content, blob: object URLs or data: URLs, Google account avatars
		// and the studio's sample pictures from picsum.photos (it redirects to fastly.picsum.photos).
		"img-src 'self' blob: data: https://*.googleusercontent.com https://picsum.photos https://fastly.picsum.photos",
		"media-src 'self' blob: data:",
		"font-src 'self' data:",
		"connect-src 'self'",
		"worker-src 'self' blob:",
		"object-src 'none'",
		"base-uri 'none'",
		"form-action 'self'",
		...(worksFrame ? [`frame-src 'self' ${worksFrame}`] : []),
		`frame-ancestors '${embedded ? "self" : "none"}'`,
	].join("; ");
}

export type WebHandlerOptions = {
	/** The built screen's folders, the current one first; those after it serve only a page opened before. */
	folders: () => Promise<readonly string[]> | readonly string[];
	/** The origin the browser is to use, such as http://127.0.0.1:5173. */
	origin: string;
	/** The backend, such as http://127.0.0.1:8787, and its credential. */
	api: string;
	token: string;
	worksFrame?: string;
	log?: (message: string) => void;
};

/** Serves the built screen and hands /api and Google's sign-in on to the backend. */
export function webHandler(options: WebHandlerOptions) {
	const log = options.log ?? console.error;

	async function handOn(request: Request, url: URL) {
		const headers = new Headers(request.headers);
		for (const name of hopByHop) headers.delete(name);
		if (!oauthPath.test(url.pathname)) {
			const own = shouldAuthorize(
				{
					origin: headers.get("origin") ?? undefined,
					"sec-fetch-site": headers.get("sec-fetch-site") ?? undefined,
				},
				options.origin,
			);
			headers.delete("authorization");
			if (own) {
				headers.set("authorization", `Bearer ${options.token}`);
				headers.set("origin", options.origin);
			}
		}
		try {
			const answer = await fetch(
				new URL(url.pathname + url.search, options.api),
				{
					method: request.method,
					headers,
					body: request.body,
					redirect: "manual",
					// A reader that leaves ends the backend's work for it too.
					signal: request.signal,
					decompress: false,
				},
			);
			const handed = new Headers(answer.headers);
			for (const name of hopByHop) handed.delete(name);
			return new Response(answer.body, {
				status: answer.status,
				headers: handed,
			});
		} catch (error) {
			// The path only: the query of Google's answer holds a sign-in code.
			if (!request.signal.aborted)
				log(
					`[web] The API did not answer ${request.method} ${url.pathname} (${(error as { code?: string }).code ?? "failed"})`,
				);
			return new Response(null, { status: 500 });
		}
	}

	async function builtFile(request: Request, url: URL) {
		if (request.method !== "GET" && request.method !== "HEAD")
			return new Response(null, { status: 404 });
		let path: string;
		try {
			path = decodeURIComponent(url.pathname);
		} catch {
			return new Response(null, { status: 400 });
		}
		const folders = await options.folders();
		const isFile = /\.[^/.]+$/.test(path);
		for (const folder of isFile ? folders : folders.slice(0, 1)) {
			// An address of the app's own, such as /excalidraw, opens the page.
			const at = resolve(folder, isFile ? `.${path}` : "index.html");
			if (!at.startsWith(folder + sep)) break;
			const file = Bun.file(at);
			if (!(await file.exists())) continue;
			// A name under /assets changes with what the file holds.
			if (path.startsWith("/assets/"))
				return new Response(file, {
					headers: { "Cache-Control": "public, max-age=31536000, immutable" },
				});
			const etag = `W/"${file.size}-${file.lastModified}"`;
			const headers = { "Cache-Control": "no-cache", ETag: etag };
			return request.headers.get("if-none-match") === etag
				? new Response(null, { status: 304, headers })
				: new Response(file, { headers });
		}
		return new Response(null, { status: 404 });
	}

	return async (request: Request): Promise<Response> => {
		if (!namesThisMachine(request.headers.get("host"), options.origin))
			return new Response(null, { status: 403 });
		const url = new URL(request.url);
		const api = url.pathname.startsWith("/api");
		if (!api && ["GET", "HEAD"].includes(request.method)) {
			const target = canonicalLoopbackRedirect(
				request.headers.get("host") ?? undefined,
				url.pathname + url.search,
				options.origin,
			);
			if (target)
				return new Response(null, {
					status: 307,
					headers: { Location: target },
				});
		}
		const response =
			api || oauthPath.test(url.pathname)
				? await handOn(request, url)
				: await builtFile(request, url);
		const embedded = url.pathname === "/excalidraw";
		for (const [name, value] of [
			["X-Frame-Options", embedded ? "SAMEORIGIN" : "DENY"],
			["Content-Security-Policy", spaCsp(embedded, options.worksFrame)],
		] as const)
			if (!response.headers.has(name)) response.headers.set(name, value);
		return response;
	};
}
