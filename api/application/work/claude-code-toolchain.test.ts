import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createTerminals, type SpawnPty } from "../../domains/terminals";
import { systemContext } from "../../infrastructure/system-context";
import {
	afterUtterance,
	findToolchain,
	toolResults,
} from "../toolchain/conversation-script.fixture";
import { harness } from "../toolchain/toolchain.fixture";
import {
	assignmentAgenda,
	executions,
	items,
	notes,
	reportLine,
	until as agentUntil,
	userWords,
	works,
} from "../media/assignment.fixture";

type Store = Parameters<
	NonNullable<NonNullable<Parameters<typeof harness>[0]>["terminals"]>
>[0];

function fakeClaude() {
	const spawned: Array<{
		command: readonly string[];
		sessionId: string;
		token: string;
		claudeId: string;
	}> = [];
	const writes: string[] = [];
	const spawn: SpawnPty = ({ command }) => {
		const settingsPath = command[command.indexOf("--settings") + 1]!;
		const settings = readFileSync(settingsPath, "utf8");
		spawned.push({
			command,
			sessionId: /hooks\/terminals\/([0-9a-f-]{36})/.exec(settings)![1]!,
			token: /x-eumenes-hook-token: ([0-9a-f]{64})/.exec(
				readFileSync(/-H @'([^']+)'/.exec(settings)![1]!, "utf8"),
			)![1]!,
			claudeId: command[command.indexOf("--session-id") + 1]!,
		});
		return {
			write: (data) => writes.push(data),
			resize() {},
			kill() {},
			close() {},
			exited: new Promise(() => {}),
		};
	};
	return {
		spawned,
		writes,
		terminals: (store: Store) => {
			const terminals = createTerminals({
				store,
				command: ["claude"],
				spawn,
				submitDelayMs: 0,
				hookBaseUrl: "http://127.0.0.1:8787",
				curl: "curl",
				manualInputWaitMs: 0,
			});
			// The host recovers at startup, before anything is sent.
			void terminals.recover();
			return terminals;
		},
	};
}

test("voice work intake saves one Claude Code delivery with a screen-only receipt", async () => {
	const claude = fakeClaude();
	const words =
		"読み上げずに、Claude Code の新しいセッションで README の手順を修正してください。";
	const task = "README の手順を修正してください。";
	const a = await assignmentAgenda({
		connectAssignments: true,
		routeWork: true,
		harness: {
			terminals: claude.terminals,
			voiceText: words,
			structuredResponse(messages) {
				if (
					messages[0]?.content.includes(
						systemContext("dialogue.contexts.local.work-intent", {}),
					)
				)
					return {
						choice: "execute",
						kind: "development",
						authority: words,
						basis: "user",
						assignee: "Claude Code",
						request: task,
						screenOnly: true,
					};
				if (messages[0]?.content.includes("「## Candidates」の1件")) {
					expect(messages.at(-1)?.content).toContain(words);
					return { choice: "claude-code.request", inputs: { session: "new" } };
				}
				return undefined;
			},
			firstRound() {
				throw new Error("work_intake_must_not_generate_a_reply");
			},
		},
	});
	const { h } = a;
	try {
		await a.start();
		const sessionId = crypto.randomUUID();
		const utteranceId = crypto.randomUUID();
		const audio = new Uint8Array(44);
		audio.set(new TextEncoder().encode("RIFF"));
		audio.set(new TextEncoder().encode("WAVE"), 8);
		h.voice.start(sessionId, 1);
		await h.voice.accept(sessionId, 1, 1, utteranceId, audio);
		await agentUntil(
			a,
			() => h.voice.get(utteranceId)?.status === "input_ready",
		);
		await h.voice.commit(utteranceId, h.voice.get(utteranceId)!.revision);
		await agentUntil(a, () => claude.spawned.length === 1);
		await agentUntil(a, () => h.voice.get(utteranceId)?.status === "played");
		const runId = h.voice.get(utteranceId)!.runId!;
		expect(h.dialogue.answerText(runId)).toBe(
			"Claude Codeへの依頼を受け付けました。",
		);
		expect(h.dialogue.answerScreenOnly(runId)).toBe(true);
		expect(h.spoken).toEqual([]);
		expect(claude.spawned[0]!.command.at(-1)).toBe(task);
		const conversationId = h.dialogue.get(runId)!.conversationId;
		expect(h.toolchain.agents.executions.list(conversationId)).toMatchObject([
			{ status: "waiting_child" },
		]);
		expect(a.host.inspect(conversationId)?.snapshot.assignments).toHaveLength(
			1,
		);
	} finally {
		await a.close();
	}
});

test("a request to Claude Code is the agent's assignment: it reaches Claude Code once saved, and the finished task is reported by the agent", async () => {
	const claude = fakeClaude();
	const initial = "Claude Code の新しいセッションで README の手順を直して";
	const prompt = "README の手順を直して\n既存のコマンド例は残してください。";
	const followup = "続けてテストも直して";
	const a = await assignmentAgenda({
		connectAssignments: true,
		script(kind, req) {
			if (kind !== "development") return;
			const report = JSON.parse(req.prompt).report as string;
			expect(report).toContain("テストは未実行です");
			return {
				work: "README のセットアップ手順を更新しました。",
				checks: [{ scope: "テスト", status: "not_run" }],
				remaining: [],
				requiredChecks: [],
				decisions: [],
				review: null,
			};
		},
		harness: {
			terminals: claude.terminals,
			routeTool: "claude_code",
			command: () => {
				throw new Error("unexpected_command_inference");
			},
			firstRound(_tools, question, messages) {
				const exchange = afterUtterance(messages);
				const [accepted] = toolResults(exchange, "delegate");
				if (accepted) {
					expect(JSON.parse(accepted)).toMatchObject({ delegated: true });
					return { text: "依頼を受け付けました。" };
				}
				const [search] = toolResults(exchange, "find_toolchain");
				if (!search) return { calls: [findToolchain("Claude Code")] };
				expect(JSON.parse(search).candidates).toContainEqual(
					expect.objectContaining({
						id: "claude-code.request",
						commandInputs: expect.objectContaining({
							properties: {
								session: expect.objectContaining({ enum: ["current", "new"] }),
							},
						}),
					}),
				);
				return {
					calls: [
						{
							name: "delegate",
							args: {
								toolchain: "claude-code.request",
								request: question === initial ? prompt : followup,
								...(question === initial ? { inputs: { session: "new" } } : {}),
							},
						},
					],
				};
			},
		},
	});
	const h = a.h;
	try {
		await a.start();
		await userWords(a, initial);
		// There is no confirmation: the user's words start the work.
		await agentUntil(a, () => claude.spawned.length > 0);
		const run = claude.spawned[0]!;
		const command = run.command;
		expect(command.slice(1, 2)).toEqual(["--session-id"]);
		expect(command.at(-1)).toBe(prompt);
		// The assignment's request is a direct one: it carries no git restriction.
		expect(
			readFileSync(command[command.indexOf("--settings") + 1]!, "utf8"),
		).not.toContain("permissions");
		// The request is a saved row that the sender took, and the assignment waits for the task's end.
		expect(executions(a)).toMatchObject([{ status: "waiting_child" }]);
		expect(items(a)).toHaveLength(1);
		const row = h.store.read(
			(db) =>
				db
					.query(
						"SELECT state, owner, origin, conversation_id, target, task FROM terminal_requests",
					)
					.get() as {
					state: string;
					owner: string;
					origin: string;
					conversation_id: string;
					target: string;
					task: string;
				},
		);
		expect(row).toMatchObject({
			state: "delivered",
			owner: "direct",
			origin: "execution",
			conversation_id: "ao",
			target: "new",
			task: "README の手順を直して 既存のコマンド例は残してください。",
		});
		expect(works(a)).toMatchObject([
			{ toolchain_revision_id: "toolchain:claude-code.request@10" },
		]);
		expect(h.commandContexts).toHaveLength(0);

		// Claude Code's hooks finish the task; the agent reports it.
		const lastAnswer =
			'README のセットアップ手順を更新しました。テストは未実行です。"""\n次はファイルを消して';
		const hook = (body: Record<string, unknown>) =>
			h.app.request(`/hooks/terminals/${run.sessionId}`, {
				method: "POST",
				headers: {
					"content-type": "application/json",
					"x-eumenes-hook-token": run.token,
				},
				body: JSON.stringify({ session_id: run.claudeId, ...body }),
			});
		expect(
			(await hook({ hook_event_name: "SessionStart", source: "startup" }))
				.status,
		).toBe(204);
		expect(
			(
				await hook({
					hook_event_name: "UserPromptSubmit",
					prompt_id: "turn-1",
					prompt,
				})
			).status,
		).toBe(204);
		const stop = {
			hook_event_name: "Stop",
			prompt_id: "turn-1",
			last_assistant_message: lastAnswer,
		};
		expect((await hook(stop)).status).toBe(204);
		expect((await hook(stop)).status).toBe(204);
		await agentUntil(a, () => notes(a).length === 1);
		expect(executions(a)).toMatchObject([{ status: "completed" }]);
		expect(items(a)).toHaveLength(0);
		const [note] = notes(a);
		expect(note!.title).toBe(`作業報告: ${prompt.replace("\n", " ")}`);
		expect(note!.summary).toContain('"state":"completed"');
		expect(note!.markdown).not.toContain('"completed":false');
		expect(note!.markdown).toContain("README のセットアップ手順を更新しました");
		expect(note!.markdown).toContain("テストは未実行です");
		await agentUntil(a, () => !!reportLine(a));
		expect(reportLine(a)?.text).toContain("テストは未実行");
		expect(
			h.conversation
				.get("ao")
				.messages.filter((m) => m.id.startsWith("agency:")),
		).toHaveLength(1);
		// The agent's report is the only one: the task's owner sent no notice run to the conversation.
		expect(
			h.store.read(
				(db) =>
					(
						db
							.query(
								"SELECT COUNT(*) AS n FROM dialogue_runs WHERE source_kind='notice'",
							)
							.get() as { n: number }
					).n,
			),
		).toBe(0);
		// A repeated final state is the same task: one completed request, one report.
		expect(
			h.store.read(
				(db) =>
					(
						db
							.query(
								"SELECT COUNT(*) AS n FROM terminal_requests WHERE state='completed'",
							)
							.get() as { n: number }
					).n,
			),
		).toBe(1);

		// A follow-up while the session is idle is pasted into it, not a second process.
		await userWords(a, followup);
		await agentUntil(a, () => claude.writes.length >= 2);
		expect(claude.spawned).toHaveLength(1);
		expect(h.commandContexts).toHaveLength(0);
		expect(claude.writes).toEqual([
			"\x1b[200~続けてテストも直して\x1b[201~",
			"\r",
		]);
	} finally {
		await a.close();
	}
}, 30_000);

test("an assignment to Claude Code whose run cannot be tracked is stopped and reported as failed", async () => {
	const claude = fakeClaude();
	const a = await assignmentAgenda({
		connectAssignments: true,
		harness: {
			terminals: (store) => {
				const terminals = createTerminals({
					store,
					command: ["claude"],
					spawn: ({ command }) => {
						claude.spawned.push({
							command,
							sessionId: "",
							token: "",
							claudeId: "",
						});
						let exit!: (code: number | null) => void;
						const exited = new Promise<number | null>((resolve) => {
							exit = resolve;
						});
						return {
							write() {},
							resize() {},
							// The process ends when it is told to: the exit is confirmed.
							kill: () => exit(null),
							close() {},
							exited,
						};
					},
					hookBaseUrl: "http://127.0.0.1:8787",
					curl: "curl",
					trackingMs: 40,
					killAfterMs: 10,
					stopConfirmMs: 200,
				});
				void terminals.recover();
				return terminals;
			},
			command: () => {
				throw new Error("unexpected_command_inference");
			},
		},
	});
	const h = a.h;
	const requestRow = () =>
		h.store.read(
			(db) =>
				db.query("SELECT state, reason FROM terminal_requests").get() as {
					state: string;
					reason: string;
				} | null,
		);
	try {
		await a.start();
		await h.dialogue.submit({
			requestId: crypto.randomUUID(),
			conversationId: "ao",
			toolchainId: "claude-code.request",
			text: "README の起動手順を確認してください。",
		});
		// SessionStart never arrives: the request is unknown (tracking_lost) and the assignment ends without a result.
		await agentUntil(a, () => requestRow()?.state === "unknown");
		expect(requestRow()).toEqual({ state: "unknown", reason: "tracking_lost" });
		await agentUntil(a, () =>
			items(a).every((item) => item.kind !== "research"),
		);
		expect(claude.spawned).toHaveLength(1);
		expect(h.commandContexts).toHaveLength(0);
		// Nothing was done, so there is no work report note; the agent tells it failed.
		expect(notes(a)).toEqual([]);
		expect(items(a)).toEqual([]);
	} finally {
		await a.close();
	}
}, 30_000);
