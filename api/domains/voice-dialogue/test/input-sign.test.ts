import { expect, test } from "bun:test";
import {
	createSettingsVoiceFixture,
	until,
	wav,
} from "./settings-voice.fixture";

const { setup } = createSettingsVoiceFixture();

test("each recording that reaches the server for recognition is told to the listeners (the user's voice is there)", async () => {
	const h = await setup(undefined, {
		transcribe: async () => "ただいま",
		answer: async () => "おかえりなさい。",
		speak: async () => wav(),
	});
	const owner = {
		screenId: crypto.randomUUID(),
		sessionId: crypto.randomUUID(),
	};
	let heard = 0;
	const stop = h.voice.onInput(() => {
		heard++;
	});
	h.inference.screenPresence(owner.screenId, 1, true, Date.now(), {
		voiceSession: true,
	});
	h.voice.start(owner.sessionId, 1, owner.screenId);
	const id = crypto.randomUUID();
	await h.voice.accept(owner.sessionId, 1, 1, id, wav());
	await until(() => h.voice.get(id)?.status === "input_ready");
	expect(heard).toBe(1);
	stop();
	const next = crypto.randomUUID();
	await h.voice.accept(owner.sessionId, 1, 2, next, wav());
	await until(() => h.voice.get(next)?.status === "input_ready");
	expect(heard).toBe(1);
});
