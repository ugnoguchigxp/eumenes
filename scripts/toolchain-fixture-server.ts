import { assignmentAgenda } from "../api/application/media/assignment.fixture";
import { harness } from "../api/application/toolchain/toolchain.fixture";

/** With timers, the agent that takes the conversation's requests on and starts them is there too. */
async function withTimers() {
	const agenda = await assignmentAgenda({
		connectAssignments: true,
		harness: { timers: true, readsImages: true },
	});
	agenda.h.scheduler.start();
	await agenda.start();
	await agenda.host.attend("main");
	const tick = setInterval(() => void agenda.advance(1000), 100);
	return {
		app: agenda.h.app,
		close: () => {
			clearInterval(tick);
			return agenda.close();
		},
	};
}

const { app, close } = await (process.env.EUMENES_FIXTURE_TIMERS === "1"
	? withTimers()
	: harness({ readsImages: true }));
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.EUMENES_PORT ?? 0),
	fetch: app.fetch,
	// SSE heartbeats are 15 s apart; Bun's default 10 s idle timeout would drop the stream.
	idleTimeout: 60,
});
console.log(JSON.stringify({ port: server.port }));
process.on("SIGTERM", () => {
	void (async () => {
		server.stop(true);
		await close();
		process.exit(0);
	})();
});
