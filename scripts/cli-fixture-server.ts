import {
	composeSay,
	type CallKind,
} from "../api/application/agency/always-on.fixture";
import { assignmentAgenda } from "../api/application/media/assignment.fixture";
import { createShell } from "../api/domains/shell";

// Isolated browser fixture: real PTYs, fixed model, disposable database. Run only with server permission.
// The agent takes the request on, the person starts the command on the screen, and the agent reports it.
const agenda = await assignmentAgenda({
	connectAssignments: true,
	script: (kind: CallKind) =>
		kind === "compose"
			? composeSay(
					"端末の動作確認が終わりました。CLI fixture output と表示されました。",
				)
			: undefined,
	harness: {
		timers: true,
		readsImages: true,
		shell: (store) => createShell({ store, shell: "/bin/sh", sweepMs: 20 }),
		routeTool: "cli_command",
		command: () =>
			JSON.stringify({
				action: "invoke",
				tool: "cli.run",
				arguments: {
					command: "printf 'CLI fixture output\\n'",
					task: "端末の動作確認",
				},
			}),
	},
});
await agenda.start();
await agenda.host.attend("main");
const tick = setInterval(() => void agenda.advance(1000), 100);
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.EUMENES_PORT),
	idleTimeout: 60,
	fetch: agenda.h.app.fetch,
});
const stop = async () => {
	clearInterval(tick);
	await agenda.close();
	server.stop(true);
	process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
