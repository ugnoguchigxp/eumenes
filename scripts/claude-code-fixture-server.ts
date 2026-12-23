import { join } from "node:path";
import { assignmentAgenda } from "../api/application/media/assignment.fixture";
import {
	afterUtterance,
	delegate,
	findToolchain,
	toolResults,
} from "../api/application/toolchain/conversation-script.fixture";
import { createTerminals } from "../api/domains/terminals";

// A fake `claude` (shell script) on a real PTY; the conversation path is the registered toolchain.
// The two completed assignments get distinct reports, as in the conversation fixture.
const reports = [
	"README の手順修正が終わりました。",
	"テストの修正も終わりました。",
];
const agenda = await assignmentAgenda({
	connectAssignments: true,
	script: (kind, input) => {
		if (kind !== "development") return;
		const report = reports.shift();
		if (!report) throw new Error("unexpected_claude_code_report");
		const source = JSON.parse(input.prompt).report;
		if (!source.includes("テストは未実行です。"))
			throw new Error("fixture_verification_missing");
		return {
			work: report,
			checks: [{ scope: "テスト", status: "not_run" }],
			requiredChecks: [],
			remaining: [],
			decisions: [],
			review: null,
		};
	},
	harness: {
		timers: true,
		readsImages: true,
		terminals: (store) =>
			createTerminals({
				store,
				command: [
					"/bin/sh",
					join(import.meta.dir, "../tests/browser/fixtures/fake-claude.sh"),
				],
				// The fake reports through the same hooks as Claude Code.
				hookBaseUrl: `http://127.0.0.1:${process.env.EUMENES_PORT}`,
			}),
		routeTool: "claude_code",
		firstRound(_tools, question, messages) {
			const exchange = afterUtterance(messages);
			if (toolResults(exchange, "delegate").length)
				return { text: "承知しました。終わったらお知らせします。" };
			if (!toolResults(exchange, "find_toolchain").length)
				return { calls: [findToolchain("Claude Code")] };
			return { calls: [delegate("claude-code.request", question)] };
		},
	},
});
const { h } = agenda;
const settings = h.settings.get();
await h.settings.apply({
	requestId: crypto.randomUUID(),
	expectedRevision: settings.revision,
	settings: { ...settings, voice: { ...settings.voice, autoSpeak: false } },
	keys: [],
});
await agenda.start();
await agenda.host.attend("main");
const tick = setInterval(() => void agenda.advance(1000), 100);

h.app.post("/api/fixture/claude-steer-requests", async (c) => {
	const prompts = ["作業 A [steer]", "通常の依頼 B", "追加する依頼 C"];
	await h.store.write((tx) => {
		for (const prompt of prompts)
			h.terminals!.enqueueInTransaction(tx, {
				attemptId: crypto.randomUUID(),
				owner: "direct",
				origin: "conversation",
				conversationId: "main",
				mode: "work",
				target: "current",
				projectId: "eumenes",
				prompt,
				task: prompt,
			});
	});
	return c.body(null, 204);
});

const server = Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.EUMENES_PORT),
	idleTimeout: 60,
	fetch: h.app.fetch,
});
const stop = async () => {
	clearInterval(tick);
	await agenda.close();
	server.stop(true);
	process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
