import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { kakudoToolVersions } from "../../domains/kakudo";
import { waitFor } from "../../infrastructure/wait-for";
import { openKakudoClient } from "./mcp-client";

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
