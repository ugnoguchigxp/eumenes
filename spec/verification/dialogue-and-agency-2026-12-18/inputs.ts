/** Offline projection of the existing two-stage dialogue fixture. No provider, RPC or production DB. */
import assert from "node:assert/strict";
import { setup, type Call } from "../../../api/domains/dialogue/test/generation.fixture";
import { testConversationAgent } from "../../../api/domains/dialogue/test/conversation-agent.fixture";
import { agencyReplyParts } from "../../../api/application/agency/system-context";
import { defaults } from "../../../api/domains/settings";
import { runCodex } from "../../../api/domains/inference/adapters/cloud-agent-codex";
import { frameCodexMessages } from "../../../api/domains/inference/adapters/codex-message-frames";
import type { CloudAgentCall } from "../../../api/domains/inference/adapters/cloud-agent-shared";
import { estimateTextTokens } from "../../../api/infrastructure/context-budget";
import { configureLogging } from "../../../api/infrastructure/logger";

type Wire = { instructions: string; format: string; frames: string; prompt: string };
type Launcher = { id: string; title: string; label?: string; toolchainId?: string };
type Note = { id: string; title: string; summary: string; madeMinutesAgo: number };
const columns = ["id", "title", "summary", "madeMinutesAgo"] as const;
const arms = ["J", "labels", "notes"] as const;
type Arm = typeof arms[number];

// Stop at the already constructed SDK arguments. The host does not start an app server.
async function wire(call: Call): Promise<Wire> {
	const session = call.session;
	assert(session?.codexFrame && session.codexFrame === session.codexStage);
	const stop = new Error("captured");
	let result: Wire | undefined;
	await assert.rejects(runCodex({
		async run(_, turn) {
			const input = turn.input(0);
			assert.equal(input.images.length, 0);
			const { prompt, additionalContext } = frameCodexMessages(input.prompt, session.codexFrame!);
			result = {
				instructions: turn.instructions,
				format: JSON.stringify(turn.outputSchema ?? null),
				frames: JSON.stringify(additionalContext),
				prompt,
			};
			throw stop;
		},
		async models() { throw new Error("no catalog request"); },
		forget() {},
		async close() {},
	}, {
		kind: "codex-sdk", credential: null, baseUrl: "", model: "",
		messages: call.messages, signal: new AbortController().signal,
		tools: call.toolDefinitions as CloudAgentCall["tools"],
		outputSchema: session.cloudOutputSchema, codexLog: session.codexLog,
		codexDialogue: { frame: session.codexFrame, stage: session.codexStage },
	}), (err) => err === stop);
	assert(result);
	return result;
}

// Candidates are applied to local copies only. Include the explanatory sentence in each trial.
function change(input: Wire, arm: Arm): Wire {
	if (arm === "J") return input;
	const source = JSON.parse(input.prompt);
	const copy = structuredClone(source);
	let hint: string;
	if (arm === "labels") {
		hint = "\nlaunchers で label がないときの表示名は title と同じです。";
		for (const row of copy.launchers as Launcher[]) {
			if (row.label === row.title) delete row.label;
		}
	} else {
		hint = "\nnotes が表のとき、rows の各行は columns の順に各欄の値を持ちます。";
		const notes: Note[] = copy.conversationOperations.notes;
		if (notes.length > 0) copy.conversationOperations.notes = {
			columns,
			rows: notes.map(note => columns.map(key => note[key])),
		};
	}
	const prompt = JSON.stringify(copy);
	const restored = JSON.parse(prompt);
	if (arm === "labels") {
		for (const row of restored.launchers as Launcher[]) row.label ??= row.title;
	} else {
		const table = restored.conversationOperations.notes;
		if (!Array.isArray(table)) {
			assert.deepEqual(table.columns, columns);
			restored.conversationOperations.notes = table.rows.map((row: unknown[]) =>
				Object.fromEntries(columns.map((k, i) => [k, row[i]])));
		}
	}
	assert.deepStrictEqual(restored, source);
	return { ...input, prompt, instructions: input.instructions + hint };
}

const parts = ["instructions", "format", "frames", "prompt"] as const;
const size = (x: Wire) => parts.reduce((n, k) => n + Buffer.byteLength(x[k]), 0);
const estimate = (x: Wire) => parts.reduce((n, k) => n + estimateTextTokens(x[k]), 0);

// Stop on first mismatch, including the end of a shorter section. Never count later matching text.
function common(a: Wire, b: Wire) {
	let n = 0;
	for (const key of parts) {
		if (a[key] !== b[key]) {
			const v = Buffer.from(a[key]);
			const w = Buffer.from(b[key]);
			let i = 0;
			while (i < Math.min(v.length, w.length) && v[i] === w[i]) i++;
			return { bytes: n + i, part: key };
		}
		n += Buffer.byteLength(a[key]);
	}
	return { bytes: n, part: "none" };
}

const cases = [
	{ name: "empty", launchers: 0, notes: 0 },
	{ name: "small", launchers: 2, notes: 1 },
	{ name: "catalog", launchers: 12, notes: 0 },
	{ name: "many", launchers: 12, notes: 8 },
	{ name: "long", launchers: 12, notes: 8 },
	{ name: "changes", launchers: 12, notes: 8 },
];

async function replay(sample: typeof cases[number]) {
	let n = 0;
	const settings = defaults({});
	const changes = sample.name === "changes";
	const notes = () => Array.from({ length: changes && n >= 4 ? 0 : sample.notes }, (_, i) => ({
		id: "fixture-" + i,
		title: i < 2 ? "同名の資料" : "調査メモ" + i,
		summary: i === 0 && changes && n >= 3 ? "訂正後の値" : "表の値「" + i + "」\n</例>🙂",
		madeMinutesAgo: i === 0 ? 57 + n : i,
	}));
	const h = await setup({
		settings, window: 258400, codexThread: () => "fixture",
		agency: {
			servesRepliesInTransaction: () => true,
			assignWorkInTransaction() { throw new Error("unexpected work"); },
		},
		artifactCatalog: {
			artifactsInTransaction: () => Array.from({ length: changes && n >= 3 ? 2 : sample.launchers }, (_, i) => ({
				title: "確認画面" + i, artifactRevisionId: "artifact:fixture." + i + "@1",
				toolchainId: null, toolchainRevisionId: null,
				launcher: { label: i % 3 ? "確認画面" + i : "別の表示名" },
			})),
		},
		conversationAgent: {
			...testConversationAgent,
			system: () => agencyReplyParts(settings.agency, true),
			operationContext: () => ({ quietSpeech: true, goalRegistration: true, notes: notes() }),
		},
	});
	const previous = new Map<Arm, Wire>();
	let lastReply: Wire | undefined;
	const long = sample.name === "long";
	const text = long ? "春の予定\n".repeat(480) + "中央の合言葉は八重桜" + "🌸\n".repeat(840) : "春の予定";
	const utterances = [text, "予定は何でしたか", "七と五の和は", "その二倍は", "さっきの数字を教えて"];
	const answers = ["はい。", "春の予定です。", "十二です。", "二十四です。", "二十四です。"];
	try {
		for (const utterance of utterances) {
			n++;
			h.state.steps.push({ text: '{"decision":{"reply":true}}' }, { text: answers[n - 1]! });
			await h.say(utterance);
			assert.equal(h.state.calls.length, 2 * n);
			const [i, r] = h.state.calls.slice(-2);
			assert.equal(i?.session?.codexStage, "intake");
			assert.equal(r?.session?.codexStage, "reply");
			const baseline = await wire(i!);
			const reply = await wire(r!);
			const sent = JSON.parse(baseline.prompt);
			assert.equal(sent.user, utterance);
			assert.equal(sent.launchers.length, changes && n >= 3 ? 2 : sample.launchers);
			const prior = previous.get("J");
			if (prior) {
				const before = Object.entries(JSON.parse(prior.frames));
				const after = Object.entries(JSON.parse(baseline.frames));
				assert(after.length > before.length);
				assert.deepEqual(after.slice(0, before.length), before);
				const part = common(prior, baseline).part;
				assert.equal(part, changes && n === 4 ? "format" : "frames");
			}
			assert.equal(sent.conversationOperations.notes.length, notes().length);
			for (const [idx, note] of notes().entries())
				assert.deepEqual(sent.conversationOperations.notes[idx], { ...note, id: "n" + (idx + 1) });
			if (long && n === 2) {
				for (const input of [baseline, reply]) {
					const pieces = Object.entries<{ value: string }>(JSON.parse(input.frames))
						.filter(([key]) => key.startsWith("m000000p"));
					assert(pieces.length > 1);
					assert.equal(pieces.map(([, piece]) => JSON.parse(piece.value)).join(""), text);
				}
			}
			for (const arm of arms) {
				const projected = change(baseline, arm);
				const prev = previous.get(arm);
				const prefix = prev && common(prev, projected);
				const extra = Buffer.byteLength(projected.instructions) - Buffer.byteLength(baseline.instructions);
				const adjusted = prefix && prefix.bytes - (prefix.part === "instructions" ? 0 : extra);
				const replyPrefix = lastReply && common(lastReply, reply);
				console.log([sample.name, n, arm, sent.launchers.length, sent.conversationOperations.notes.length, extra,
					size(projected), size(reply), estimate(projected), estimate(reply),
					prefix?.bytes, adjusted, prefix?.part, replyPrefix?.bytes].join(","));
				previous.set(arm, projected);
			}
			lastReply = reply;
		}
	} finally {
		await h.close();
	}
}

configureLogging({ level: "warn" });
console.log("case,turn,arm,launchers,notes,hintBytes,intakeBytes,replyBytes,intakeEst,replyEst,prefixBytes,adjustedPrefixBytes,firstDiff,replyPrefixBytes");
for (const sample of cases) await replay(sample);
