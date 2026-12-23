import { assignmentAgenda } from "../api/application/media/assignment.fixture";
import { imageFixture } from "../api/application/media/image.fixture";

// The studio pins image.create. Let the agenda accept and report the work in the Web conversation.
const agenda = await assignmentAgenda({
	media: imageFixture(),
	connectAssignments: true,
	harness: { timers: true },
});
const { h } = agenda;
const settings = h.settings.get();
const result = await h.request("/api/settings/apply", {
	requestId: crypto.randomUUID(),
	expectedRevision: settings.revision,
	settings: { ...settings, voice: { ...settings.voice, autoSpeak: false } },
	keys: [],
});
if (!result.ok) throw new Error("image_fixture_settings_failed");
await agenda.start();
await agenda.host.attend("main");
const s = Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.EUMENES_PORT),
	fetch: h.app.fetch,
	idleTimeout: 60,
});
const stop = async () => {
	await agenda.close();
	s.stop(true);
	process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
