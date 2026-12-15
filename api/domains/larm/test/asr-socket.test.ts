import { expect, test } from "bun:test";
import { transcribePcm } from "../service/asr-socket";
import type { Provider } from "../service/profiles";

function fixture(
	blocks: Uint8Array[],
	more?: (s: AbortSignal) => Promise<Uint8Array | null>,
) {
	const provider: Provider = {
		name: "asr",
		protocol: "fixture",
		baseUrl: "https://service.example/path/v1",
		endpoint: "https://service.example/path/v1/audio/transcriptions",
		model: crypto.randomUUID(),
		token: crypto.randomUUID(),
	};
	const sent: Array<{ type: string; id: string }> = [],
		frames: Uint8Array[] = [],
		updates: string[] = [];
	const abort = new AbortController();
	let socket: WebSocket,
		active = 0,
		high = 0;
	const open = (url: string, headers: Record<string, string>) => {
		expect(url).toBe(
			"wss://service.example/path/v1/audio/transcriptions/stream",
		);
		expect(headers.Authorization === `Bearer ${provider.token}`).toBe(true);
		high = Math.max(high, ++active);
		socket = {
			readyState: 1,
			send(data: string | Uint8Array) {
				if (typeof data === "string") sent.push(JSON.parse(data));
				else frames.push(data.slice());
			},
			close() {
				active--;
			},
		} as unknown as WebSocket;
		return socket;
	};
	const start = () =>
		transcribePcm(
			provider,
			{
				read: async (signal) => blocks.shift() ?? more?.(signal) ?? null,
				update(text) {
					updates.push(text);
				},
			},
			abort.signal,
			{ asrLanguage: "ja", asrAcceptedLanguages: ["japanese", "ja"] },
			open,
		);
	function receive(type: string, fields: object = {}) {
		socket.onmessage?.({
			data: JSON.stringify({ id: sent.at(-1)!.id, type, ...fields }),
		} as MessageEvent);
	}
	return {
		provider,
		start,
		receive,
		sent,
		frames,
		updates,
		abort,
		high: () => high,
	};
}

test("ready gates binary 20ms PCM, full revisions replace, correction does not end a pause, latest uncorrected done wins", async () => {
	let end!: (b: Uint8Array | null) => void;
	const f = fixture(
		[new Uint8Array(200), new Uint8Array(512)],
		() =>
			new Promise((r) => {
				end = r;
			}),
	);
	const result = f.start();
	expect(f.sent[0]?.id).toBeString();
	expect(f.sent[0]).toMatchObject({
		type: "start",
		model: f.provider.model,
		language: "ja",
		sample_rate: 16000,
		channels: 1,
		format: "s16le",
	});
	expect(f.frames).toHaveLength(0);
	f.receive("ready");
	await Bun.sleep(0);
	f.receive("partial", { revision: 1, text: "前" });
	f.receive("correction", { revision: 3, text: "前半" });
	f.receive("partial", { revision: 2, text: "旧" });
	f.receive("correction", { revision: 3, text: "再送" });
	expect(f.sent).toHaveLength(1);
	end(new Uint8Array(640));
	await Bun.sleep(0);
	f.receive("partial", { revision: 4, text: "前半と後半" });
	expect(f.updates).toEqual(["前", "前半", "前半と後半"]);
	end(null);
	await Bun.sleep(0);
	expect(f.frames.map((b) => b.length)).toEqual([640, 640, 72]);
	expect(f.sent.at(-1)?.type).toBe("commit");
	f.receive("done", {
		revision: 4,
		corrected: false,
		text: "前半と後半",
		language: "Japanese",
	});
	expect(await result).toBe("前半と後半");
});

test("60s with unaligned blocks uses two consecutive ids, signed sample bytes are preserved exactly once", async () => {
	const pcm = Uint8Array.from({ length: 1_920_000 }, (_, i) => i % 251);
	const f = fixture([
		pcm.slice(0, 959998),
		pcm.slice(959998, 960004),
		pcm.slice(960004),
	]);
	const result = f.start();
	f.receive("ready");
	await Bun.sleep(0);
	expect(f.frames).toHaveLength(1500);
	expect(f.sent.at(-1)?.type).toBe("finish");
	f.receive("done", { text: "一", revision: 2 });
	await Bun.sleep(0);
	expect(f.sent[0]?.id).not.toBe(f.sent.at(-1)?.id);
	f.receive("ready");
	await Bun.sleep(0);
	f.receive("partial", { text: "二", revision: 1 });
	f.receive("done", { text: "二", revision: 1 });
	expect(await result).toBe("一二");
	expect(f.updates).toEqual(["一", "一二"]);
	expect(f.sent.map((v) => v.type)).toEqual([
		"start",
		"finish",
		"start",
		"commit",
	]);
	expect(f.high()).toBe(1);
	expect(f.frames).toHaveLength(3000);
	expect(Buffer.concat(f.frames).equals(pcm)).toBe(true);
});
test("cancel while reading fences a late done, stale id or revision and a bad ready fail closed", async () => {
	for (const fault of ["cancel", "id", "revision", "ready"]) {
		const f = fixture([new Uint8Array(640)]);
		const task = f.start();
		f.receive("ready", fault === "ready" ? { sample_rate: 8000 } : {});
		await Bun.sleep(0);
		if (fault === "cancel") f.abort.abort();
		if (fault === "id")
			f.receive("partial", {
				revision: 1,
				text: "遅延",
				id: crypto.randomUUID(),
			});
		if (fault === "revision") {
			f.receive("partial", { revision: 3, text: "途中" });
			f.receive("done", { revision: 2, text: "旧" });
		}
		expect(f.sent.at(-1)?.type).toBe("cancel");
		f.receive("done", { revision: 4, text: "遅延" });
		await expect(task).rejects.toThrow();
		expect(f.updates).not.toContain("遅延");
	}
});
test("disallowed language remains noise and wrong origin reaches no socket", async () => {
	const f = fixture([new Uint8Array(640)]);
	const task = f.start();
	f.receive("ready");
	await Bun.sleep(0);
	f.receive("done", { revision: 0, text: "noise", language: "English" });
	expect(await task).toBe("");
	f.provider.endpoint = "https://other.example/v1/audio/transcriptions";
	await expect(f.start()).rejects.toThrow("larm_endpoint_mismatch");
});

test("exactly 30 seconds ends in commit, a 60-second overflow never produces a result", async () => {
	const exact = fixture([new Uint8Array(960000)]);
	const task = exact.start();
	exact.receive("ready");
	await Bun.sleep(0);
	expect(exact.sent.map((s) => s.type)).toEqual(["start", "commit"]);
	exact.receive("done", { revision: 0, text: "" });
	expect(await task).toBe("");
	const overflow = fixture([new Uint8Array(1920002)]);
	const refused = overflow.start();
	overflow.receive("ready");
	await Bun.sleep(0);
	expect(overflow.frames).toHaveLength(0);
	expect(overflow.sent.at(-1)?.type).toBe("cancel");
	overflow.receive("cancelled");
	await expect(refused).rejects.toThrow("audio_size_invalid");
});
