import { redactGoogleOAuthProxyError } from "./api/domains/google-accounts/proxy-errors.ts";
import { excalidrawAssets } from "./scripts/excalidraw-assets.ts";
import { devWebApplyPlugin } from "./scripts/dev-web-apply.ts";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { resolve } from "node:path";
import { resolveApiToken } from "./api/infrastructure/auth-config.ts";
import {
	worksFrameSource,
	worksPreviewPort,
} from "./api/infrastructure/works-preview.ts";
import {
	canonicalLoopbackRedirect,
	shouldAuthorize,
} from "./api/infrastructure/dev-proxy.ts";

const first = (value: string | string[] | undefined) =>
	Array.isArray(value) ? value[0] : value;

/**
 * CSP for the SPA. HMR is off, so no inline React Refresh preamble is needed.
 * The Vite client WebSocket is limited to the request's own host.
 */
function spaCsp(
	host: string | undefined,
	embedded = false,
	worksFrame?: string,
): string {
	const ws = host && /^[a-z0-9.-]+(:\d+)?$/i.test(host) ? ` ws://${host}` : "";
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
		`connect-src 'self'${ws}`,
		"worker-src 'self' blob:",
		"object-src 'none'",
		"base-uri 'none'",
		"form-action 'self'",
		...(worksFrame ? ["frame-src 'self' " + worksFrame] : []),
		`frame-ancestors '${embedded ? "self" : "none"}'`,
	].join("; ");
}

export default defineConfig(({ command, mode }) => {
	// Read backend settings on the dev server; never expose them through VITE_*.
	const env = { ...loadEnv(mode, process.cwd(), "EUMENES_"), ...process.env };
	const expectedOrigin = env.EUMENES_ORIGIN ?? "http://127.0.0.1:5173";
	const worksFrame =
		env.EUMENES_WORKS_DIR && env.EUMENES_PROTOTYPE_HOME
			? worksFrameSource(worksPreviewPort(env))
			: undefined;
	const token = command === "serve" ? resolveApiToken(env) : undefined;
	return {
		plugins: [
			react(),
			excalidrawAssets(),
			devWebApplyPlugin(),
			{
				name: "eumenes-security-headers",
				configureServer(server) {
					server.middlewares.use((req, res, next) => {
						const method = req.method ?? "GET";
						const url = req.url ?? "/";
						if (
							(method === "GET" || method === "HEAD") &&
							!url.startsWith("/api")
						) {
							const target = canonicalLoopbackRedirect(
								req.headers.host,
								url,
								expectedOrigin,
							);
							if (target) {
								res.statusCode = 307;
								res.setHeader("Location", target);
								res.end();
								return;
							}
						}
						const embedded = url.split("?")[0] === "/excalidraw";
						res.setHeader("X-Frame-Options", embedded ? "SAMEORIGIN" : "DENY");
						res.setHeader(
							"Content-Security-Policy",
							spaCsp(req.headers.host, embedded, worksFrame),
						);
						next();
					});
				},
				configurePreviewServer(server) {
					server.middlewares.use((req, res, next) => {
						const embedded = (req.url ?? "/").split("?")[0] === "/excalidraw";
						res.setHeader("X-Frame-Options", embedded ? "SAMEORIGIN" : "DENY");
						res.setHeader(
							"Content-Security-Policy",
							spaCsp(req.headers.host, embedded, worksFrame),
						);
						next();
					});
				},
			},
		],
		root: "web",
		resolve: {
			dedupe: ["zod"],
		},
		// Fixture servers must not replace the running developer server's dependencies.
		cacheDir:
			env.EUMENES_VITE_CACHE_DIR ?? resolve("node_modules/.vite/development"),
		// Lazy artifacts need these on first open, without a mid-session dependency rebuild.
		optimizeDeps: {
			include: [
				"three",
				"@openuidev/react-lang",
				"@excalidraw/excalidraw",
				// Reached only from the voice detector's worker on the first microphone start.
				"onnxruntime-web/wasm",
			],
		},
		server: {
			host: "127.0.0.1",
			// The development launcher refreshes modules on explicit apply requests.
			hmr: false,
			watch: null,
			cors: false,
			fs: {
				strict: true,
				allow: [
					resolve("web"),
					resolve("client"),
					resolve("packages"),
					resolve("api"),
					// The apps on Eumenes (their registries and screens).
					resolve("apps"),
					resolve("node_modules"),
				],
				deny: [
					"**/.git/**",
					".env",
					".env.*",
					"*.{crt,pem,key}",
					// Absolute project paths: a bare `**/data/**` would also match any
					// parent directory named data (e.g. /data/work/eumenes).
					`${resolve("data")}/**`,
					"**/*.sqlite3*",
					`${resolve("verification-reports")}/**`,
				],
			},
			proxy: {
				"^/oauth/google/(callback|result)(\\?|$)": {
					target: env.EUMENES_PROXY_URL ?? "http://127.0.0.1:8787",
					configure(proxy) {
						proxy.on("error", redactGoogleOAuthProxyError);
					},
				},
				"/api": {
					target: env.EUMENES_PROXY_URL ?? "http://127.0.0.1:8787",
					configure(proxy) {
						proxy.on("proxyReq", (request, incoming) => {
							const authorized = shouldAuthorize(
								{
									origin: first(incoming.headers.origin),
									"sec-fetch-site": first(incoming.headers["sec-fetch-site"]),
								},
								expectedOrigin,
							);
							if (!authorized) {
								request.removeHeader("authorization");
								return;
							}
							if (token) request.setHeader("Authorization", `Bearer ${token}`);
							request.setHeader("Origin", expectedOrigin);
						});
					},
				},
			},
		},
		build: {
			outDir: "../dist-web",
			emptyOutDir: true,
			// Models are fetched, and the page's rules let nothing be fetched from a data: address.
			assetsInlineLimit: (file) => (file.endsWith(".glb") ? false : undefined),
			rollupOptions: {
				output: {
					manualChunks(id) {
						if (!id.includes("node_modules")) return undefined;
						if (/node_modules\/(react|react-dom|scheduler)\//.test(id))
							return "react";
						// Table widgets and other optional UI packages follow their own import graph.
						if (/node_modules\/@tanstack\/(query-core|react-query)\//.test(id))
							return "query";
						return undefined;
					},
				},
			},
		},
	};
});
