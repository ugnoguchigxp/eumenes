type Technology = {
	hosts: readonly string[];
	topics: Readonly<
		Record<string, { question: string; terms: readonly string[] }>
	>;
};

// Every phrase that can reach public search is defined here. File names, symbols
// proposed by the model, and the reason an investigation is needed stay private.
export const publicTechnologies: Readonly<Record<string, Technology>> = {
	bun: {
		hosts: ["bun.com", "bun.sh"],
		topics: {
			lockfile: {
				question:
					"the command in the official release notes using --save-text-lockfile to migrate an existing binary bun.lockb to bun.lock",
				terms: ["--save-text-lockfile"],
			},
			"lockfile-existing": {
				question:
					"the official release notes' description of whether an existing bun.lockb is preserved without automatic migration",
				terms: [
					"without migration to the new lockfile",
					"without automatically migrating",
				],
			},
			"lockfile-default": {
				question:
					"the default lockfile format for new installations without a lockfile",
				terms: [
					"Bun will generate a new bun.lock file",
					"switch to a text-based lockfile as the default",
				],
			},
			"module-mocks": {
				question: "the timing and scope of mock.module",
				terms: ["mock.module"],
			},
			"test-coverage": {
				question: "the supported coverage reporters and coverage flags",
				terms: ["--coverage", "lcov"],
			},
			"test-filter": {
				question: "test name and path filters for bun test",
				terms: ["--test-name-pattern"],
			},
			"file-io": {
				question: "Bun.file and Bun.write file handling",
				terms: ["Bun.file", "Bun.write"],
			},
			"server-routing": {
				question: "Bun.serve route handlers",
				terms: ["Bun.serve"],
			},
			sql: {
				question: "availability and constraints of Bun.sql",
				terms: ["Bun.sql"],
			},
			s3: {
				question: "availability and constraints of Bun.s3",
				terms: ["Bun.s3"],
			},
		},
	},
	node: {
		hosts: ["nodejs.org"],
		topics: {
			"node-test": {
				question: "node:test runner and supported test flags",
				terms: ["node:test"],
			},
			"module-loading": {
				question: "requiring an ES module from CommonJS",
				terms: ["require(esm)", "require() of ES modules"],
			},
			"web-streams": {
				question: "Web Streams interoperability with Node streams",
				terms: ["ReadableStream", "fromWeb"],
			},
			"fetch-abort": {
				question: "fetch and AbortSignal support",
				terms: ["AbortSignal"],
			},
		},
	},
	typescript: {
		hosts: ["www.typescriptlang.org", "typescriptlang.org"],
		topics: {
			"module-resolution": {
				question: "moduleResolution settings for Node and bundlers",
				terms: ["moduleResolution"],
			},
			"type-imports": {
				question: "type-only imports and verbatimModuleSyntax",
				terms: ["verbatimModuleSyntax", "import type"],
			},
			declarations: {
				question: "declaration emit and isolatedDeclarations",
				terms: ["isolatedDeclarations"],
			},
			satisfies: {
				question: "the satisfies operator and inference",
				terms: ["satisfies operator"],
			},
		},
	},
	vite: {
		hosts: ["vite.dev"],
		topics: {
			"env-prefix": {
				question: "environment variable exposure via envPrefix",
				terms: ["envPrefix", "VITE_"],
			},
			"build-target": {
				question: "build.target and supported browsers",
				terms: ["build.target"],
			},
			"static-assets": {
				question: "asset imports and new URL with import.meta.url",
				terms: ["import.meta.url"],
			},
			"plugin-hooks": {
				question: "plugin resolveId and transform hooks",
				terms: ["resolveId"],
			},
		},
	},
	"@playwright/test": {
		hosts: ["playwright.dev"],
		topics: {
			"network-mocking": {
				question: "page.route and routing mock responses",
				terms: ["page.route", "route.fulfill"],
			},
			"test-fixtures": {
				question: "test.extend fixture behavior and scope",
				terms: ["test.extend"],
			},
			"browser-projects": {
				question: "Playwright test projects and browser selection",
				terms: ["browserName", "projects"],
			},
			"locator-assertions": {
				question: "locator assertions and retry behavior",
				terms: ["toHaveText", "auto-retrying"],
			},
		},
	},
	hono: {
		hosts: ["hono.dev"],
		topics: {
			request: {
				question: "the app.request API for in-process testing",
				terms: ["app.request"],
			},
			middleware: {
				question: "middleware registration and execution order",
				terms: ["app.use", "middleware"],
			},
			validation: {
				question: "request validation and c.req.valid",
				terms: ["c.req.valid", "validator"],
			},
			streaming: {
				question: "streaming responses and SSE",
				terms: ["streamSSE", "streamText"],
			},
		},
	},
	zod: {
		hosts: ["zod.dev"],
		topics: {
			"json-schema": {
				question: "the z.toJSONSchema API and unsupported conversions",
				terms: ["z.toJSONSchema"],
			},
			"strict-object": {
				question: "unknown keys in z.strictObject",
				terms: ["z.strictObject"],
			},
			"union-errors": {
				question: "discriminatedUnion and union error behavior",
				terms: ["discriminatedUnion"],
			},
			refinement: {
				question: "refinements and validation behavior",
				terms: ["superRefine", ".refine"],
			},
		},
	},
	react: {
		hosts: ["react.dev"],
		topics: {
			"effect-events": {
				question: "availability and constraints of useEffectEvent",
				terms: ["useEffectEvent"],
			},
			actions: {
				question: "useActionState and form actions",
				terms: ["useActionState"],
			},
			"external-store": {
				question: "useSyncExternalStore snapshot behavior",
				terms: ["useSyncExternalStore"],
			},
			suspense: {
				question: "Suspense boundaries and rendering fallback",
				terms: ["Suspense"],
			},
		},
	},
};

export const publicVersionPattern = /^\d{1,3}\.\d{1,3}\.\d{1,4}$/;

export type ResearchChoice = {
	stack: string;
	version: string;
	topic: string;
};

export function publicTopic(choice: ResearchChoice) {
	const technology = Object.hasOwn(publicTechnologies, choice.stack)
		? publicTechnologies[choice.stack]
		: undefined;
	const topic =
		technology && Object.hasOwn(technology.topics, choice.topic)
			? technology.topics[choice.topic]
			: undefined;
	return topic && publicVersionPattern.test(choice.version)
		? { ...topic, hosts: technology!.hosts }
		: null;
}

export function issuedPublicTopics(versions: Readonly<Record<string, string>>) {
	return Object.entries(publicTechnologies).flatMap(([stack, { topics }]) =>
		Object.entries(topics).map(([topic, { question }]) => ({
			ref: stack + ":" + topic,
			stack,
			topic,
			question,
			version: versions[stack] ?? null,
		})),
	);
}
