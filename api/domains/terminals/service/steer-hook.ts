import { z } from "zod";

export const STEER_HOOK_BODY_LIMIT = 4096;
export const STEER_HOOK_WINDOW_MS = 1500;
const commonFields = {
	sessionId: z.string().min(1).max(128),
	promptId: z.string().min(1).max(128),
	batchId: z.string().regex(/^[a-f0-9]{64}$/),
	expiresAt: z.number().int().positive(),
};
export const steerHookMessageSchema = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("claim"), ...commonFields }),
	z.strictObject({
		kind: z.literal("received"),
		requestId: z.uuid(),
		...commonFields,
	}),
]);
export type SteerHookMessage = z.infer<typeof steerHookMessageSchema>;
export type SteerHookReply = { requestId: string; text: string };

// Runs inside the hook process. Only correlation fields leave the callback. The reply is
// written to Claude Code's hook stdout before the callback acknowledges receipt.
const hookScript = `
try {
	const config = JSON.parse(process.argv.at(-1));
	const input = await Bun.stdin.json();
	if (input.hook_event_name !== "PostToolBatch" || input.agent_id ||
		typeof input.session_id !== "string" || typeof input.prompt_id !== "string" ||
		!Array.isArray(input.tool_calls) || input.tool_calls.length === 0) process.exit(0);
	const toolIds = input.tool_calls.map(call => call.tool_use_id);
	if (!toolIds.every(id => typeof id === "string" && id.length > 0)) process.exit(0);
	const batchId = new Bun.CryptoHasher("sha256").update(JSON.stringify(toolIds.sort())).digest("hex");
	const token = (await Bun.file(config.headerPath).text()).split(":", 2)[1].trim();
	const send = (message, timeout) => fetch(config.url, {
		method: "POST",
		unix: config.socket,
		redirect: "error",
		headers: { "content-type": "application/json", [config.headerName]: token },
		body: JSON.stringify({
			...message,
			sessionId: input.session_id,
			promptId: input.prompt_id,
			batchId,
			expiresAt: Date.now() + timeout,
		}),
		signal: AbortSignal.timeout(timeout),
	});
	const response = await send({ kind: "claim" }, config.windowMs);
	if (response.status !== 200) process.exit(0);
	const reply = await response.json();
	if (typeof reply.requestId !== "string" || typeof reply.text !== "string") process.exit(0);
	process.stdout.write(JSON.stringify({ hookSpecificOutput: {
		hookEventName: "PostToolBatch",
		additionalContext: "The Eumenes user added this request to the current work ("
			+ reply.requestId + ").\\n" + reply.text,
	}}));
	await send({ kind: "received", requestId: reply.requestId }, config.windowMs);
} catch {
	// Treat unavailable routing as no hook output. The request ledger records uncertain delivery.
}
`;

export function steerHookArguments(config: {
	url: string;
	socket?: string;
	headerPath: string;
	headerName: string;
}) {
	return [
		process.execPath,
		"--no-env-file",
		"-e",
		hookScript,
		"--",
		JSON.stringify({ ...config, windowMs: STEER_HOOK_WINDOW_MS }),
	];
}
