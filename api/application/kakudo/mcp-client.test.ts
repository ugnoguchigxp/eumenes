import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	fermiTool,
	kakudoOptionalToolVersions,
	kakudoToolVersions,
	sloScenariosTool,
} from "../../domains/kakudo";
import { waitFor } from "../../infrastructure/wait-for";
import { KakudoToolError, openKakudoClient } from "./mcp-client";

async function localMcp(versionMatches: boolean) {
	const root = mkdtempSync(join(tmpdir(), "eumenes-kakudo-stdio-"));
	const bin = join(root, ".venv", "bin");
	mkdirSync(bin, { recursive: true });
	const executable = join(bin, "kakudo");
	const bun = "'" + process.execPath.replaceAll("'", "'\\''") + "'";
	await Bun.write(executable, `#!/bin/sh\nexec ${bun} ./server.mjs\n`);
	chmodSync(executable, 0o700);
	const resolveSdk = (path: string) =>
		JSON.stringify(
			Bun.resolveSync(`@modelcontextprotocol/sdk/${path}`, import.meta.dir),
		);
	const config = join(root, "host.json");
	await Bun.write(
		config,
		JSON.stringify({ kakudoRoot: root, nodePath: process.execPath }),
	);
	const versions = join(root, "versions.json");
	await Bun.write(
		versions,
		JSON.stringify(versionMatches ? kakudoToolVersions : {}),
	);
	await Bun.write(
		join(root, "server.mjs"),
		`
import { Server } from ${resolveSdk("server/index.js")};
import { StdioServerTransport } from ${resolveSdk("server/stdio.js")};
import { CallToolRequestSchema, ListToolsRequestSchema } from ${resolveSdk("types.js")};
const server = new Server({ name: "kakudo-fixture", version: "1" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => {
  const versions = await Bun.file("./versions.json").json();
  await Bun.write("./listed", "1");
  return { tools: Object.entries(versions).map(([name, version]) => ({
    name,
    inputSchema: { type: "object" },
    outputSchema: { type: "object", properties: { schemaVersion: { const: version } } },
  })) };
});
server.setRequestHandler(CallToolRequestSchema, async () => {
  await Bun.sleep(61_000);
  return {
    content: [],
    structuredContent: {
      schemaVersion: "kakudo.mcp.test-plan.v1", status: "needs_input",
      data: null, assumptions: [], missingInputs: [{ field: "projectId", reason: "project_not_configured", choices: [] }],
      provenance: { kakudoVersion: "fixture", inputs: {} },
    },
  };
});
await server.connect(new StdioServerTransport());
`,
	);
	const connection = await openKakudoClient(config);
	connection.start();
	return {
		connection,
		listed: () => Bun.file(join(root, "listed")).exists(),
		repairContract: () =>
			Bun.write(versions, JSON.stringify(kakudoToolVersions)),
		async close() {
			await connection.close();
			rmSync(root, { recursive: true, force: true });
		},
	};
}

test("stdio rejects an incompatible contract and reconnects when the tool list is fixed", async () => {
	const h = await localMcp(false);
	try {
		await waitFor(h.listed);
		expect(h.connection.port.ready()).toBe(false);
		await h.repairContract();
		await waitFor(h.connection.port.ready);
		expect(h.connection.port.ready()).toBe(true);
	} finally {
		await h.close();
	}
}, 8_000);

test.skipIf(process.env.EUMENES_KAKUDO_TEST_LONG_MCP !== "1")(
	"stdio accepts a plan response sent after the SDK default of 60 seconds",
	async () => {
		const h = await localMcp(true);
		try {
			await waitFor(h.connection.port.ready);
			const started = performance.now();
			const result = await h.connection.port.testPlan(
				{ baseline: "HEAD", mode: "standard", scanSeconds: 585 },
				{ signal: new AbortController().signal, timeout: 65_000 },
			);
			expect(performance.now() - started).toBeGreaterThan(60_000);
			expect(result.status).toBe("needs_input");
		} finally {
			await h.close();
		}
	},
	70_000,
);

async function customMcp(script: string) {
	const root = mkdtempSync(join(tmpdir(), "eumenes-kakudo-custom-"));
	const bin = join(root, ".venv", "bin");
	mkdirSync(bin, { recursive: true });
	const executable = join(bin, "kakudo");
	const bun = "'" + process.execPath.replaceAll("'", "'\\''") + "'";
	await Bun.write(executable, `#!/bin/sh\nexec ${bun} ./server.mjs\n`);
	chmodSync(executable, 0o700);
	const config = join(root, "host.json");
	await Bun.write(
		config,
		JSON.stringify({ kakudoRoot: root, nodePath: process.execPath }),
	);
	await Bun.write(join(root, "server.mjs"), script);
	const connection = await openKakudoClient(config);
	connection.start();
	return {
		connection,
		async close() {
			await connection.close();
			rmSync(root, { recursive: true, force: true });
		},
	};
}

function sdkHeader() {
	const resolveSdk = (path: string) =>
		JSON.stringify(
			Bun.resolveSync(`@modelcontextprotocol/sdk/${path}`, import.meta.dir),
		);
	return `
import { Server } from ${resolveSdk("server/index.js")};
import { StdioServerTransport } from ${resolveSdk("server/stdio.js")};
import { CallToolRequestSchema, ListToolsRequestSchema } from ${resolveSdk("types.js")};
`;
}

test("stdio accepts extra tools beyond the required three across paginated listTools and parses artifactId plus unknown fields", async () => {
	const entries = Object.entries(kakudoToolVersions);
	const extra = Array.from({ length: 15 }, (_, index) => [
		`kakudo_extra_${index + 1}`,
		`kakudo.mcp.extra.${index + 1}.v1`,
	]);
	const h = await customMcp(`
${sdkHeader()}
const page1 = ${JSON.stringify(
		[entries[0]!, ...extra.slice(0, 8)].map(([name, version]) => ({
			name,
			inputSchema: { type: "object" },
			outputSchema: {
				type: "object",
				properties: { schemaVersion: { const: version } },
			},
		})),
	)};
const page2 = ${JSON.stringify(
		[...entries.slice(1), ...extra.slice(8)].map(([name, version]) => ({
			name,
			inputSchema: { type: "object" },
			outputSchema: {
				type: "object",
				properties: { schemaVersion: { const: version } },
			},
		})),
	)};
const server = new Server({ name: "kakudo-fixture", version: "1" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async (req) =>
	req.params?.cursor === "page-2"
		? { tools: page2 }
		: { tools: page1, nextCursor: "page-2" },
);
server.setRequestHandler(CallToolRequestSchema, async (req) => {
	if (req.params.arguments?.mode === "quick") {
		return {
			content: [],
			structuredContent: {
				schemaVersion: "kakudo.mcp.test-plan.v1",
				status: "complete",
				extraEnvelopeField: "ignored",
				assumptions: [],
				missingInputs: [],
				provenance: { kakudoVersion: "fixture", inputs: {} },
				data: {
					projectId: "kakudo",
					projectName: "Kakudo",
					artifactId: "11111111-2222-3333-4444-555555555555",
					extraDataField: 42,
					plannedTime: null,
					plan: {
						git: { baseline: "abc", head: "def", status: "ok" },
						scan: { status: "complete", unanalysed: [] },
						selection: { ordered_tests: [] },
						impact: { expanded_for: [] },
						full_runner_scope: false,
						execution: { commands: [], missing_javascript_parser: false },
						unverified_files: [],
						pytestArgs: null,
					},
				},
			},
		};
	}
	return {
		isError: true,
		content: [{
			type: "text",
			text: JSON.stringify({
				reason: "invalid_input",
				fields: [{ path: "items.0.count", type: "int_type", message: "bad" }],
			}),
		}],
	};
});
await server.connect(new StdioServerTransport());
`);
	try {
		await waitFor(h.connection.port.ready);
		expect(h.connection.port.ready()).toBe(true);
		const plan = await h.connection.port.testPlan(
			{ baseline: "HEAD", mode: "quick", scanSeconds: 30 },
			{ signal: new AbortController().signal, timeout: 5_000 },
		);
		expect(plan.status).toBe("complete");
		expect(plan.data?.artifactId).toBe("11111111-2222-3333-4444-555555555555");
		let caught: unknown;
		try {
			await h.connection.port.testPlan(
				{ baseline: "HEAD", mode: "standard", scanSeconds: 30 },
				{ signal: new AbortController().signal, timeout: 5_000 },
			);
		} catch (error) {
			caught = error;
		}
		expect(caught).toBeInstanceOf(KakudoToolError);
		expect((caught as KakudoToolError).message).toBe("kakudo_invalid_input");
		expect((caught as KakudoToolError).issues).toEqual([
			{ path: "items.0.count", reason: "int_type" },
		]);
	} finally {
		await h.close();
	}
}, 8_000);

test("stdio rejects duplicate tool names and sanitizes unsafe invalid_input issue tokens", async () => {
	const entries = Object.entries(kakudoToolVersions);
	const dup = await customMcp(`
${sdkHeader()}
const server = new Server({ name: "kakudo-fixture", version: "1" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({
	tools: ${JSON.stringify(
		[entries[0]!, ...entries].map(([name, version]) => ({
			name,
			inputSchema: { type: "object" },
			outputSchema: {
				type: "object",
				properties: { schemaVersion: { const: version } },
			},
		})),
	)},
}));
await server.connect(new StdioServerTransport());
`);
	try {
		await Bun.sleep(400);
		expect(dup.connection.port.ready()).toBe(false);
	} finally {
		await dup.close();
	}

	const badIssues = await customMcp(`
${sdkHeader()}
const server = new Server({ name: "kakudo-fixture", version: "1" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({
	tools: ${JSON.stringify(
		entries.map(([name, version]) => ({
			name,
			inputSchema: { type: "object" },
			outputSchema: {
				type: "object",
				properties: { schemaVersion: { const: version } },
			},
		})),
	)},
}));
server.setRequestHandler(CallToolRequestSchema, async () => ({
	isError: true,
	content: [{
		type: "text",
		text: JSON.stringify({
			reason: "invalid_input",
			fields: [{ path: "bad path\\nsecret", type: "bad:reason!", message: "x" }],
		}),
	}],
}));
await server.connect(new StdioServerTransport());
`);
	try {
		await waitFor(badIssues.connection.port.ready);
		let caught: unknown;
		try {
			await badIssues.connection.port.testPlan(
				{ baseline: "HEAD", mode: "quick", scanSeconds: 30 },
				{ signal: new AbortController().signal, timeout: 5_000 },
			);
		} catch (error) {
			caught = error;
		}
		expect(caught).toBeInstanceOf(KakudoToolError);
		expect((caught as KakudoToolError).issues).toEqual([
			{ path: "inputs", reason: "invalid_input" },
		]);
	} finally {
		await badIssues.close();
	}
}, 8_000);

test("stdio enables matching optional tools, disables mismatched optional tools, and parses structured code errors", async () => {
	const required = Object.entries(kakudoToolVersions);
	const optional = Object.entries(kakudoOptionalToolVersions);
	const tools = [
		...required.map(([name, version]) => ({
			name,
			inputSchema: { type: "object" },
			outputSchema: {
				type: "object",
				properties: { schemaVersion: { const: version } },
			},
		})),
		...optional.map(([name, version]) => ({
			name,
			inputSchema: { type: "object" },
			outputSchema: {
				type: "object",
				properties: {
					schemaVersion: {
						const: name === sloScenariosTool ? "mismatched.v99" : version,
					},
				},
			},
		})),
	];
	const h = await customMcp(`
${sdkHeader()}
const server = new Server({ name: "kakudo-fixture", version: "1" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: ${JSON.stringify(tools)} }));
server.setRequestHandler(CallToolRequestSchema, async () => ({
	isError: true,
	content: [{
		type: "text",
		text: JSON.stringify({
			reason: "invalid_input",
			message: "unit mismatch",
			fields: [{
				path: "methods.0.steps.1.unit",
				code: "unit_mismatch",
				message: "円/月 expected",
			}],
		}),
	}],
}));
await server.connect(new StdioServerTransport());
`);
	try {
		await waitFor(h.connection.port.ready);
		expect(h.connection.port.hasTool?.(fermiTool)).toBe(true);
		expect(h.connection.port.hasTool?.(sloScenariosTool)).toBe(false);
		let caught: unknown;
		try {
			await h.connection.port.fermi!(
				{},
				{ signal: new AbortController().signal, timeout: 5_000 },
			);
		} catch (error) {
			caught = error;
		}
		expect(caught).toBeInstanceOf(KakudoToolError);
		expect((caught as KakudoToolError).message).toBe("kakudo_invalid_input");
		expect((caught as KakudoToolError).issues).toEqual([
			{ path: "methods.0.steps.1.unit", reason: "unit_mismatch" },
		]);
		await expect(
			h.connection.port.sloScenarios!(
				{},
				{ signal: new AbortController().signal, timeout: 5_000 },
			),
		).rejects.toThrow("kakudo_operation_unavailable");
	} finally {
		await h.close();
	}
}, 8_000);

test("stdio rejects missing required tools even when extra tools exist", async () => {
	const entries = Object.entries(kakudoToolVersions).slice(0, 2);
	const h = await customMcp(`
${sdkHeader()}
const server = new Server({ name: "kakudo-fixture", version: "1" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => {
	await Bun.write("./listed", "1");
	return {
		tools: ${JSON.stringify(
			entries.map(([name, version]) => ({
				name,
				inputSchema: { type: "object" },
				outputSchema: {
					type: "object",
					properties: { schemaVersion: { const: version } },
				},
			})),
		)},
	};
});
await server.connect(new StdioServerTransport());
`);
	try {
		await Bun.sleep(400);
		expect(h.connection.port.ready()).toBe(false);
	} finally {
		await h.close();
	}
}, 8_000);
