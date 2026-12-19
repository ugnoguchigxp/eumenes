import { realpathSync } from "node:fs";
import { readBounded } from "../../../infrastructure/bounded-read";
import { waitForShared } from "../../../infrastructure/wait-for-shared";
import {
	appendBacklog,
	bunSpawnPty,
	outputStream,
	type Listener,
	type Pty,
	type SpawnPty,
} from "../../../infrastructure/pty";
import {
	boundedTerminalReport,
	claudeArguments,
	editedPath,
	HOOK_PATH,
	HOOK_TOKEN_HEADER,
	hookPayloadSchema,
	newHookToken,
	removeHookSettings,
	sameToken,
	writeHookSettings,
} from "./hooks";
import {
	TERMINAL_HOST_PATH,
	type SessionSnapshot,
	type TerminalHostEvent,
	type TerminalHostInput,
} from "./host-protocol";
import { relayHostedSteers } from "./host-steering";

type Run = {
	snapshot: SessionSnapshot;
	pty: Pty;
	status: "running" | "exited";
	backlog: Uint8Array[];
	backlogSize: number;
	listeners: Set<Listener>;
	token: string;
	settingsPath: string;
	lastPaste?: string;
};

const noContent = () => new Response(null, { status: 204 });
const unavailable = (reason: string, status = 409) =>
	new Response(reason, { status });
const backlogBytes = 512 * 1024;
const eventLimit = 1024;
const uuid = /^[0-9a-f-]{36}$/i;

function authenticatedRun(request: Request, run: Run | undefined) {
	const token = request.headers.get(HOOK_TOKEN_HEADER);
	return run?.status === "running" && token && sameToken(token, run.token)
		? run
		: undefined;
}

function input(run: Run, message: TerminalHostInput) {
	if (run.status !== "running") throw new Error("terminal_not_running");
	switch (message.kind) {
		case "write":
			run.pty.write(message.data);
			run.snapshot.manualInputSeen = true;
			run.snapshot.lastInputAtMs = Date.now();
			run.snapshot.lastUsedAtMs = run.snapshot.lastInputAtMs;
			break;
		case "resize":
			run.pty.resize(message.size);
			break;
		case "stop":
			run.pty.kill(message.signal);
			break;
		case "paste": {
			if (run.lastPaste === message.attempt.id) return;
			run.pty.write(message.data);
			run.lastPaste = message.attempt.id;
			run.snapshot.inflight = { ...message.attempt, phase: "delivered" };
			const submit = setTimeout(() => {
				if (run.status === "running") run.pty.write("\r");
			}, message.delayMs);
			submit.unref();
			break;
		}
	}
}

/** Owned by the development launcher. The API can disconnect without touching these PTYs. */
export function createTerminalHost({
	cwd,
	spawn = bunSpawnPty(cwd),
	command,
}: {
	cwd: string;
	spawn?: SpawnPty;
	command?: readonly string[];
}) {
	const physicalCwd = realpathSync(cwd);
	const runs = new Map<string, Run>();
	const events: TerminalHostEvent[] = [];
	let sequence = 0;
	let sent = 0;
	let checkpointed = false;
	let preserving = false;
	let closing = false;
	let changed = Promise.withResolvers<void>();

	function publish(event: TerminalHostEvent) {
		events.push(event);
		changed.resolve();
		changed = Promise.withResolvers<void>();
	}
	const steering = relayHostedSteers(events, eventLimit, (id, run, message) => {
		const seq = ++sequence;
		publish({ seq, kind: "steer", id, run, message });
		return seq;
	});

	function prune() {
		const exited = [...runs.values()].filter(
			(run) => run.status === "exited" && run.snapshot.status === "exited",
		);
		for (const run of exited.slice(0, Math.max(0, exited.length - 8)))
			runs.delete(run.snapshot.id);
	}

	function start(snapshot: SessionSnapshot, socket: string, prompt?: string) {
		if (closing) throw new Error("terminal_unavailable");
		if (
			!uuid.test(snapshot.id) ||
			!uuid.test(snapshot.claudeSessionId) ||
			realpathSync(snapshot.cwd ?? cwd) !== physicalCwd
		)
			throw new Error("terminal_project_unknown");
		const previous = runs.get(snapshot.id);
		if (previous?.snapshot.run === snapshot.run)
			return { steerSupported: previous.snapshot.steerSupported === true };
		if (
			previous?.status === "running" ||
			(previous && previous.snapshot.run >= snapshot.run)
		)
			throw new Error("terminal_running");
		const claude = command ? undefined : Bun.which("claude");
		const program = command ?? (claude ? [claude] : null);
		if (!program) throw new Error("terminal_unavailable");
		const token = newHookToken();
		const steerSupported =
			snapshot.owner === "direct" && snapshot.mode === "work";
		snapshot.steerSupported = steerSupported;
		const settingsPath = writeHookSettings(
			"http://localhost",
			snapshot.id,
			token,
			snapshot.owner.startsWith("kanban:") && snapshot.mode === "work",
			socket,
			steerSupported,
		);
		let run: Run;
		try {
			const pty = spawn({
				command: claudeArguments(
					program,
					{ id: snapshot.claudeSessionId, resume: snapshot.resumed },
					settingsPath,
					prompt,
				),
				cwd: physicalCwd,
				size: snapshot.size,
				onData(bytes) {
					if (!run) return;
					const copy = appendBacklog(run, bytes, backlogBytes);
					for (const listener of run.listeners) listener.data(copy);
				},
			});
			run = {
				snapshot,
				pty,
				status: "running",
				token,
				settingsPath,
				backlog: [],
				backlogSize: 0,
				listeners: new Set(),
			};
			runs.set(snapshot.id, run);
			void pty.exited.then((code) => {
				run.status = "exited";
				pty.close();
				removeHookSettings(settingsPath);
				for (const listener of run.listeners) listener.end();
				run.listeners.clear();
				publish({
					seq: ++sequence,
					kind: "exit",
					id: snapshot.id,
					run: snapshot.run,
					code,
				});
			});
		} catch (error) {
			removeHookSettings(settingsPath);
			throw error;
		}
		return { steerSupported };
	}

	async function receiveHook(request: Request, id: string) {
		const run = authenticatedRun(request, runs.get(id));
		if (!run) return unavailable("terminal_hook_forbidden", 403);
		const bytes = await readBounded(request.body, {
			limit: 4 * 1024 * 1024,
			signal: request.signal,
			missing: "terminal_invalid_input",
			tooLarge: "terminal_hook_too_large",
		});
		const parsed = hookPayloadSchema.safeParse(
			JSON.parse(new TextDecoder().decode(bytes)),
		);
		if (!parsed.success) return noContent();
		if (run !== runs.get(id) || run.status !== "running")
			return unavailable("terminal_hook_forbidden", 403);
		if (events.length >= eventLimit)
			return unavailable("terminal_unavailable", 503);
		const payload = parsed.data;
		const path = editedPath(payload);
		payload.tool_input = path === undefined ? undefined : { file_path: path };
		if (payload.last_assistant_message)
			payload.last_assistant_message = boundedTerminalReport(
				payload.last_assistant_message,
			);
		publish({
			seq: ++sequence,
			kind: "hook",
			id,
			run: run.snapshot.run,
			payload,
		});
		return noContent();
	}

	function save(snapshot: SessionSnapshot) {
		const run = runs.get(snapshot.id);
		if (run?.snapshot.run === snapshot.run) run.snapshot = snapshot;
	}

	return {
		preserve(value: boolean) {
			preserving = value;
		},
		checkpointRestored() {
			checkpointed = false;
		},
		async fetch(request: Request, socket: string): Promise<Response | null> {
			const url = new URL(request.url);
			const path = url.pathname;
			if (
				!path.startsWith(`${TERMINAL_HOST_PATH}/`) &&
				!path.startsWith(`${HOOK_PATH}/`)
			)
				return null;
			try {
				if (request.method === "POST" && path.startsWith(`${HOOK_PATH}/`)) {
					const id = path.slice(HOOK_PATH.length + 1);
					if (!id.endsWith("/steer")) return await receiveHook(request, id);
					const terminalId = id.slice(0, -"/steer".length);
					const run = authenticatedRun(request, runs.get(terminalId));
					if (!run?.snapshot.steerSupported)
						return unavailable("terminal_hook_forbidden", 403);
					return await steering.forward(
						request,
						terminalId,
						run.snapshot.run,
						() => run === runs.get(terminalId) && run.status === "running",
					);
				}
				const route = path.slice(TERMINAL_HOST_PATH.length);
				if (request.method === "GET") {
					if (route === "/state")
						return Response.json({
							sessions: [...runs.values()].map((run) => run.snapshot),
							sent,
							checkpointed,
						});
					if (route === "/preserving") return Response.json(preserving);
					if (route === "/events") {
						if (events.length === 0 && url.searchParams.has("wait")) {
							const signal = AbortSignal.any([
								request.signal,
								AbortSignal.timeout(1000),
							]);
							await waitForShared(changed.promise, signal).catch(() => {});
						}
						return Response.json(events.slice(0, 32));
					}
					const match = /^\/output\/([^/]+)\/(\d+)$/.exec(route);
					const run = match?.[1] ? runs.get(match[1]) : undefined;
					if (run && run.snapshot.run === Number(match?.[2])) {
						if (run.listeners.size >= 4)
							return unavailable("terminal_stream_capacity", 429);
						return outputStream(run, request.signal, 15_000);
					}
					return unavailable("terminal_not_found", 404);
				}
				if (request.method !== "POST")
					return unavailable("terminal_not_found", 404);
				const bytes = await readBounded(request.body, {
					limit: 1024 * 1024,
					signal: request.signal,
					missing: "terminal_invalid_input",
					tooLarge: "terminal_invalid_input",
				});
				const body = JSON.parse(new TextDecoder().decode(bytes));
				switch (route) {
					case "/start":
						return Response.json(start(body.session, socket, body.prompt));
					case "/checkpoint":
						for (const snapshot of body.sessions) save(snapshot);
						sent = body.sent;
						checkpointed = true;
						prune();
						break;
					case "/ack":
						if (events[0]?.seq === body.seq) {
							if (body.session) save(body.session);
							events.shift();
							steering.received(body.seq, body.steer);
							prune();
						}
						break;
					case "/input": {
						const run = runs.get(body.id);
						if (!run || body.run !== run.snapshot.run)
							return unavailable("terminal_not_found", 404);
						input(run, body.input);
						break;
					}
					default:
						return unavailable("terminal_not_found", 404);
				}
				return noContent();
			} catch (error) {
				const reason =
					error instanceof Error && /^terminal_[a-z_]+$/.test(error.message)
						? error.message
						: "terminal_unavailable";
				return unavailable(reason);
			}
		},
		async close() {
			closing = true;
			const live = [...runs.values()].filter((run) => run.status === "running");
			for (const run of live) run.pty.kill("SIGTERM");
			const exited = Promise.all(live.map((run) => run.pty.exited));
			try {
				await waitForShared(exited, AbortSignal.timeout(5000));
			} catch {
				for (const run of live)
					if (run.status === "running") run.pty.kill("SIGKILL");
				await waitForShared(exited, AbortSignal.timeout(5000));
			}
		},
	};
}
