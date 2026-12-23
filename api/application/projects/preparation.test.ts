import { expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PreparationInput, PreparationRole } from "../../domains/projects";
import { sha256Hex } from "../../infrastructure/digest";
import type { WithRead } from "./consultation-reader";
import { prepareDevelopment } from "./preparation";
import { collectExternal } from "./preparation-external";
import type { ExternalNeed } from "./preparation-investigation";
import { preparationSource, type SourceFile } from "./preparation-source";
import { publicVersions } from "./preparation-versions";
import { publicTopic } from "./public-research-topics";
import {
	candidatePublicExcerpts,
	verifyPublicExcerpt,
} from "./preparation-web-evidence";

async function temporary(use: (root: string) => Promise<void>) {
	const root = mkdtempSync(
		join(realpathSync(tmpdir()), "preparation-fixture-"),
	);
	try {
		await use(root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

function fixtureGit(root: string, args: string[], input?: string) {
	const result = Bun.spawnSync(
		[
			"git",
			"-c",
			"user.name=Fixture",
			"-c",
			"user.email=fixture@invalid",
			"-c",
			"commit.gpgsign=false",
			"-c",
			"core.hooksPath=/dev/null",
			"-c",
			"core.fsmonitor=false",
			...args,
		],
		{ cwd: root, stdin: input === undefined ? "ignore" : Buffer.from(input) },
	);
	if (result.exitCode !== 0) throw new Error(result.stderr.toString());
	return result.stdout.toString().trim();
}

function initGit(root: string) {
	const git = (...args: string[]) => fixtureGit(root, args);
	git("init", "-q", "--initial-branch=main");
	git("add", "--all");
	git("commit", "-qm", "Fixture baseline");
	return git;
}

test("an inventory above 6000 files keeps source access bounded and usable", async () => {
	await temporary(async (root) => {
		mkdirSync(join(root, "src"));
		writeFileSync(join(root, "src/file6000.ts"), "export const value = 1;\n");
		writeFileSync(join(root, "package.json"), "{}");
		const git = initGit(root);
		const blob = git("rev-parse", "HEAD:src/file6000.ts");
		const paths = Array.from({ length: 6000 }, (_, i) => `src/file${i}.ts`);
		fixtureGit(
			root,
			["update-index", "-z", "--index-info"],
			paths.map((path) => `100644 ${blob}\t${path}\0`).join(""),
		);
		fixtureGit(
			root,
			["update-index", "--skip-worktree", "-z", "--stdin"],
			paths.join("\0") + "\0",
		);
		git("commit", "-qm", "Large sparse fixture");
		const source = await preparationSource(
			{ root, workspaceRef: "fixture" },
			new AbortController().signal,
		);
		expect(source.first).toEqual(["package.json"]);
		expect(source.list(["src"])).toHaveLength(400);
		expect(source.has("src/file6000.ts")).toBe(true);
		expect((await source.read("src/file6000.ts"))?.lines).toEqual([
			"export const value = 1;",
		]);
		expect(await source.read("src/../../outside.ts")).toBeNull();
	});
});

const statement = "export const accepts = (n: number) => n < 100;";
const lock = (version: string) => `{
	"workspaces": {"": {"dependencies": {"zod": "^4.0.0"}}},
	"packages": {"zod": ["zod@${version}", "", {}, "fixture"],},
}`;

function preparedInput(
	root: string,
	status: Array<[PreparationRole, string]>,
	directory = true,
): PreparationInput {
	const project = {
		id: crypto.randomUUID(),
		title: "Private fixture",
		purpose: "Boundary",
		updatedAt: "2026-12-23",
	};
	const request = {
		id: crypto.randomUUID(),
		projectId: project.id,
		inputId: crypto.randomUUID(),
		conversationId: "main",
		contactGeneration: 0,
		presentationId: null,
		versionId: null,
		previousId: null,
	};
	const original = {
		id: crypto.randomUUID(),
		projectId: project.id,
		requestId: request.id,
		conversationId: "main",
		role: "user" as const,
		text: "境界値と利用中のライブラリを確認する。",
		createdAt: project.updatedAt,
	};
	return {
		jobId: crypto.randomUUID(),
		project,
		request,
		workspace: {
			root,
			workspaceRef: "fixture",
			...(directory && { directory: true }),
		},
		choice: {
			goal: "plan",
			assignee: "codex-cli",
			externalResearch: "local_only",
		},
		messages: [original],
		original,
		previous: null,
		evaluation: null,
		current: () => true,
		steps: {
			async run(role, _basis, work) {
				expect(status.some(([recorded]) => recorded === role)).toBe(false);
				try {
					const result = await work(crypto.randomUUID());
					status.push([role, "completed"]);
					return result;
				} catch (error) {
					status.push([role, "failed"]);
					throw error;
				}
			},
			async skip(role, state, reason) {
				expect(status.some(([recorded]) => recorded === role)).toBe(false);
				status.push([role, state + ":" + reason]);
			},
		},
	};
}

function scriptedRead(options: {
	focus?: boolean;
	required?: boolean;
	target?: { version: string; source: string };
	omitOutcomeOnce?: boolean;
	designFeedback?: Array<{ agent: string | undefined; prompt: string }>;
	evaluations: unknown[];
	offered: Record<string, string | null>;
}) {
	const reader: WithRead = (use, agent) =>
		use(async (messages) => {
			const data = JSON.parse(messages[1]!.content);
			if (data.publicTopics) {
				const entries = data.excerpts as Array<{
					ref: string;
					path: string;
					rows: [number, string][];
				}>;
				const first = entries.find(({ path }) => path === "limit.ts")!;
				for (const { ref, version } of data.publicTopics)
					options.offered[ref] = version;
				return {
					requirements: [
						{
							source: options.target
								? data.requirementSources.at(-1).ref
								: "Q1",
							condition: "既存の境界",
							mandatory: true,
							kind: "outcome",
						},
						...(options.omitOutcomeOnce
							? [
									{
										source: "Q1",
										condition: "拒否時に保存しない",
										mandatory: true,
										kind: "outcome",
									},
								]
							: []),
					],
					locations: options.focus
						? [{ path: "limit.ts", symbol: "accepts" }]
						: [],
					facts: options.focus
						? []
						: [
								{
									source: first.ref,
									symbol: "accepts",
									start: 1,
									end: 1,
									quote: statement,
									fact: "境界条件を定義している。",
								},
							],
					external: options.required
						? [
								{
									topic: "zod:json-schema",
									reason: "原典で条件を確認する。",
									required: true,
									...(options.target && { target: options.target }),
								},
							]
						: [],
					unknowns: [],
				};
			}
			if (data.focus) {
				const source = data.focus.find(
					({ rows }: { rows: [number, string][] }) =>
						rows.some(([line]) => line === 412),
				).ref;
				const fact = {
					source,
					symbol: "accepts",
					start: 412,
					end: 412,
					quote: statement,
					fact: "境界条件を定義している。",
				};
				return { facts: [fact, { ...fact, symbol: "phantom" }], unknowns: [] };
			}
			if (data.changed) {
				options.evaluations.push(data);
				return { rechecked: [], newFindings: [] };
			}
			options.designFeedback?.push({ agent, prompt: messages[0]!.content });
			const firstDesign = options.designFeedback?.length === 1;
			return {
				design: "境界条件を維持する。",
				outcomeIds: firstDesign
					? [options.omitOutcomeOnce ? "R1" : "missing"]
					: options.omitOutcomeOnce
						? ["R1", "R2"]
						: ["R1"],
				decisions: [
					{ text: "原典を読む。", basis: ["R1", firstDesign ? "I999" : "I1"] },
				],
				outside: [],
				unknowns: [],
				instruction: "既存の条件を確認して計画を作成する。",
			};
		});
	return reader;
}

test("a malformed design is repaired by the same role using the original evidence", async () => {
	await temporary(async (root) => {
		writeFileSync(join(root, "limit.ts"), statement);
		const designFeedback: Array<{ agent: string | undefined; prompt: string }> =
			[];
		const status: Array<[PreparationRole, string]> = [];
		const result = await prepareDevelopment(
			scriptedRead({ offered: {}, evaluations: [], designFeedback }),
		)(preparedInput(root, status), new AbortController().signal);
		expect(designFeedback).toHaveLength(2);
		expect(designFeedback[0]!.agent).toBeString();
		expect(designFeedback[1]!.agent).toBe(designFeedback[0]!.agent);
		expect(designFeedback[1]!.prompt).toContain("outcomeIds.0: invalid_value");
		expect(designFeedback[1]!.prompt).toContain(
			"decisions.0.basis.1: invalid_value",
		);
		expect(status.filter(([role]) => role === "design")).toEqual([
			["design", "completed"],
		]);
		expect(result.body.requirements[0]).toMatchObject({
			id: "R1",
			kind: "outcome",
		});
		expect(result.body.decisions[0]?.basis).toEqual(["R1", "I1"]);
	});
});

test("preliminary design must retain each mandatory outcome", async () => {
	await temporary(async (root) => {
		writeFileSync(join(root, "limit.ts"), statement);
		const designFeedback: Array<{ agent: string | undefined; prompt: string }> =
			[];
		const result = await prepareDevelopment(
			scriptedRead({
				offered: {},
				evaluations: [],
				omitOutcomeOnce: true,
				designFeedback,
			}),
		)(preparedInput(root, []), new AbortController().signal);
		expect(designFeedback).toHaveLength(2);
		expect(designFeedback[1]?.prompt).toContain("outcomeIds: custom");
		expect(result.body.requirements).toMatchObject([
			{ id: "R1", kind: "outcome", mandatory: true },
			{ id: "R2", kind: "outcome", mandatory: true },
		]);
	});
});

test("the investigator gets a late symbol's lines and holds required web evidence while search is closed", async () => {
	await temporary(async (root) => {
		writeFileSync(join(root, "limit.ts"), "// line\n".repeat(411) + statement);
		writeFileSync(
			join(root, "package.json"),
			JSON.stringify({ dependencies: { zod: "^4.0.0" } }),
		);
		writeFileSync(join(root, "bun.lock"), lock("4.1.2"));
		const calls: Array<[PreparationRole, string]> = [];
		const offered: Record<string, string | null> = {};
		const result = await prepareDevelopment(
			scriptedRead({ focus: true, required: true, evaluations: [], offered }),
			async () => {
				throw new Error("Unexpected external call under local-only scope");
			},
		)(preparedInput(root, calls), new AbortController().signal);
		expect(result.ready).toBe(false);
		expect(result.body.external).toEqual([]);
		expect(result.body.externalStatus).toContain("禁止");
		expect(result.body.unknowns).toContain("原典で条件を確認する。");
		expect(calls).toContainEqual(["external", "skipped:local_only"]);
		expect(result.body.internal).toEqual([
			expect.objectContaining({
				start: 412,
				end: 412,
				quote: statement,
				symbol: "accepts",
			}),
		]);
		expect(
			result.body.unknowns.some((line) => line.includes("原典と照合")),
		).toBe(true);
		expect(offered["zod:json-schema"]).toBe("4.1.2");
	});
});

test("an edited or committed lockfile triggers evaluation, and clean repeats reuse it", async () => {
	await temporary(async (root) => {
		writeFileSync(join(root, "limit.ts"), statement);
		writeFileSync(
			join(root, "package.json"),
			JSON.stringify({ dependencies: { zod: "^4.0.0" } }),
		);
		writeFileSync(join(root, "bun.lock"), lock("4.1.2"));
		const git = initGit(root);
		const evaluations: Array<unknown> = [];
		const offered: Record<string, string | null> = {};
		const calls: Array<[PreparationRole, string]> = [];
		const input = preparedInput(root, calls, false);
		const prepare = prepareDevelopment(scriptedRead({ evaluations, offered }));
		const run = async () => {
			calls.length = 0;
			const result = await prepare(input, new AbortController().signal);
			input.evaluation = result.evaluation.snapshot;
			return result;
		};
		await run();
		writeFileSync(join(root, "bun.lock"), lock("4.1.3"));
		await run();
		expect(evaluations[1]).toMatchObject({
			changed: ["bun.lock"],
			sharedContractsChanged: true,
		});
		expect(JSON.stringify(evaluations[1])).not.toContain("zod@4.1.3");
		expect(offered["zod:json-schema"]).toBe("4.1.3");
		await run();
		expect(evaluations).toHaveLength(2);
		expect(calls).toContainEqual(["evaluation", "reused:unchanged"]);
		writeFileSync(join(root, "bun.lock"), lock("4.1.4"));
		git("add", "bun.lock");
		git("commit", "-qm", "Change only the locked version");
		await run();
		expect(evaluations[2]).toMatchObject({
			changed: ["bun.lock"],
			sharedContractsChanged: true,
		});
		expect(offered["zod:json-schema"]).toBe("4.1.4");
	});
});

test("unsupported lockfiles are recognised as shared changes without reading their format", async () => {
	await temporary(async (root) => {
		writeFileSync(join(root, "limit.ts"), statement);
		writeFileSync(
			join(root, "package.json"),
			JSON.stringify({ dependencies: { zod: "^4.0.0" } }),
		);
		writeFileSync(join(root, "bun.lockb"), new Uint8Array([0, 1, 2]));
		initGit(root);
		const evaluations: unknown[] = [];
		const input = preparedInput(root, [], false);
		const prepare = prepareDevelopment(
			scriptedRead({ evaluations, offered: {} }),
		);
		const run = async () => {
			input.steps = preparedInput(root, [], false).steps;
			const result = await prepare(input, new AbortController().signal);
			input.evaluation = result.evaluation.snapshot;
			return result;
		};
		await run();
		writeFileSync(join(root, "bun.lockb"), new Uint8Array([0, 1, 3]));
		const afterLockChange = await run();
		expect(evaluations[1]).toMatchObject({
			changed: ["bun.lockb"],
			sharedContractsChanged: true,
			versions: {},
		});
		expect(afterLockChange.evaluation.snapshot.pending).toContain("bun.lockb");
		writeFileSync(
			join(root, "limit.ts"),
			statement + "\n// Document the boundary.",
		);
		await run();
		expect(evaluations[2]).toMatchObject({
			changed: ["limit.ts"],
			sharedContractsChanged: false,
		});
	});
});

test("a Bun lockfile over the read limit keeps the version unconfirmed with the concrete reason", async () => {
	await temporary(async (root) => {
		writeFileSync(join(root, "limit.ts"), statement);
		writeFileSync(
			join(root, "package.json"),
			JSON.stringify({ dependencies: { zod: "4.1.2" } }),
		);
		writeFileSync(join(root, "bun.lock"), Buffer.alloc(512 * 1024 + 1, 0x20));
		const offered: Record<string, string | null> = {};
		const result = await prepareDevelopment(
			scriptedRead({ required: true, offered, evaluations: [] }),
		)(preparedInput(root, []), new AbortController().signal);
		expect(offered["zod:json-schema"]).toBeNull();
		expect(result.ready).toBe(false);
		expect(result.body.unknowns).toContain(
			"bun.lock が読取り上限の 512 KiB を超えているため、解決版を確認できませんでした。",
		);
	});
});

test("public questions stay distinct and primary evidence must match its own version and section", () => {
	const json = publicTopic({
		stack: "zod",
		version: "4.1.2",
		topic: "json-schema",
	});
	const strict = publicTopic({
		stack: "zod",
		version: "4.1.2",
		topic: "strict-object",
	});
	expect(json?.question).toContain("z.toJSONSchema");
	expect(strict?.question).toContain("z.strictObject");
	expect(
		publicTopic({
			stack: "zod",
			version: "4.1.2",
			topic: "/private/project.ts",
		}),
	).toBeNull();
	const quote = "Use --save-text-lockfile to migrate the binary lockfile.";
	const original = `<title>Bun 1.2 | Bun blog</title><nav><h2>Bun 1.5</h2></nav><h1>Bun 1.2</h1><h2>Migration</h2><p>${quote}</p>`;
	const verify = (html: string, heading = "Migration") =>
		verifyPublicExcerpt({
			html,
			version: "1.2.0",
			terms: ["--save-text-lockfile"],
			heading,
			quote,
		});
	expect(verify(original)).toMatchObject({
		heading: "Migration",
		fact: quote,
		versionEvidence: "Bun 1.2",
	});
	expect(
		candidatePublicExcerpts({
			html: original,
			version: "1.2.0",
			terms: ["--save-text-lockfile"],
		})[0]?.fact,
	).toBe(quote);
	expect(
		candidatePublicExcerpts({
			html: original,
			version: "1.3.0",
			terms: ["--save-text-lockfile"],
		}),
	).toEqual([]);
	expect(
		verify(
			original.replace("Migration", "Migrating bun.lock"),
			"Migrating `bun.lock`",
		)?.fact,
	).toBe(quote);
	expect(verify(original.replaceAll("Bun 1.2", "Bun 1.3"))).toBeNull();
	const scoped = original.replace("<p>", "<p>For Bun 1.3.0 only.</p><p>");
	expect(verify(scoped)).toBeNull();
	expect(
		candidatePublicExcerpts({
			html: scoped,
			version: "1.2.0",
			terms: ["--save-text-lockfile"],
		}),
	).toEqual([]);
	expect(
		verify(
			original
				.replace("<p>", "<p>Bun 1.3.0 and newer only. ")
				.replace(quote, "Starting with Bun 1.3.0: " + quote),
		),
	).toBeNull();
	expect(verify(original.replace("<p>", "<h2>Other</h2><p>"))).toBeNull();
	expect(
		verify(
			original.replace("Use --save-text-lockfile", "Use --different-flag"),
		),
	).toBeNull();
});

test("a recent request can name an exact migration target and the published query uses that version", async () => {
	await temporary(async (root) => {
		writeFileSync(join(root, "limit.ts"), statement);
		writeFileSync(
			join(root, "package.json"),
			JSON.stringify({ dependencies: { zod: "4.1.2" } }),
		);
		const recent = "Zod 4.2.0 への移行を調べてください。";
		const seen: string[] = [];
		for (const version of ["4.2.0", "4.3.0"]) {
			const input = preparedInput(root, []);
			input.choice.externalResearch = "when_needed";
			input.messages[0]!.text = "以前の要望。".repeat(120) + recent;
			const offered: Record<string, string | null> = {};
			const result = await prepareDevelopment(
				scriptedRead({
					required: true,
					offered,
					target: { version, source: "Q96" },
					evaluations: [],
				}),
				async (choice) => {
					seen.push(choice.version);
					return [];
				},
			)(input, new AbortController().signal);
			expect(offered["zod:json-schema"]).toBe("4.1.2");
			expect(result.body.requirements[0]?.excerpt).toBe(recent);
			expect(result.ready).toBe(false);
		}
		expect(seen).toEqual(["4.2.0"]);
	});
});

test("one confirmed public topic does not unblock a different mandatory topic", async () => {
	await temporary(async (root) => {
		const status: Array<[PreparationRole, string]> = [];
		const input = preparedInput(root, status);
		input.choice.externalResearch = "when_needed";
		const seen: unknown[] = [];
		const checked = await collectExternal(
			input,
			[
				{
					topic: "zod:json-schema",
					reason: "Private project context",
					required: true,
				},
				{
					topic: "zod:strict-object",
					reason: "Unknown key handling",
					required: true,
				},
			],
			{ zod: "4.1.2" },
			async (choice) => {
				seen.push(choice);
				return [
					{
						id: "W1",
						url: "https://zod.dev/",
						heading: "Release",
						fact: "Source text",
						version: choice.topic === "json-schema" ? "4.1.2" : "4.2.0",
						versionEvidence: "Release",
						observedOn: "2026-12-23",
					},
				];
			},
			new AbortController().signal,
		);
		expect(seen).toEqual([
			{ stack: "zod", version: "4.1.2", topic: "json-schema" },
			{ stack: "zod", version: "4.1.2", topic: "strict-object" },
		]);
		expect(checked.ready).toBe(false);
		expect(status).toEqual([["external", "failed"]]);
		expect(checked.external).toEqual([
			expect.objectContaining({
				id: "W1",
				topic: "zod:json-schema",
				required: true,
			}),
		]);
		expect(checked.unknowns).toEqual(["Unknown key handling"]);
	});
});

test("evidence for the installed version leaves a required target version pending", async () => {
	await temporary(async (root) => {
		const input = preparedInput(root, []);
		input.choice.externalResearch = "when_needed";
		const need: ExternalNeed = {
			topic: "zod:json-schema",
			required: true,
			reason: "installed",
		};
		const checked = await collectExternal(
			input,
			[need, { ...need, version: "4.2.0", reason: "target" }],
			{ zod: "4.1.2" },
			async ({ version }) =>
				[
					{
						id: "W1",
						url: "https://zod.dev/",
						heading: "Release",
						version: "4.1.2",
						fact: "Source text",
						versionEvidence: "Zod 4.1.2",
						observedOn: "2026-12-23",
					},
				].filter((item) => item.version === version),
			new AbortController().signal,
		);
		expect(checked.ready).toBe(false);
		expect(checked.external).toHaveLength(1);
		expect(checked.unknowns).toEqual(["target"]);
	});
});

test("workspace overrides and conflicts do not adopt a different package's version", () => {
	const files = new Map<string, SourceFile>();
	const add = (path: string, contents: unknown) => {
		const data = JSON.stringify(contents);
		files.set(path, { path, lines: [data], digest: sha256Hex(data) });
	};
	const root = { name: "root", dependencies: { zod: "^4.0.0" } };
	const work = { name: "@fixture/work", dependencies: { zod: "^3.0.0" } };
	add("package.json", root);
	add("packages/work/package.json", work);
	add("bun.lock", {
		workspaces: { "": root, "packages/work": work },
		packages: {
			zod: ["zod@4.1.2"],
			"@fixture/work/zod": ["zod@3.25.0"],
		},
	});
	expect(publicVersions(files, ["packages/work/package.json"])).toMatchObject({
		zod: "3.25.0",
	});
	expect(
		publicVersions(files, ["package.json", "packages/work/package.json"]).zod,
	).toBeUndefined();
});
