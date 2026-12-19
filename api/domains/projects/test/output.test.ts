import { expect, test } from "bun:test";
import { createProjectOutput } from "..";
import type { OutputFrame } from "../output";

test("the output buffer keeps only bounded, authorized execution display text", async () => {
	const output = createProjectOutput(230, 10);
	const frames: OutputFrame[] = [];
	const stop = output.subscribe("first", null, (frame) => frames.push(frame));
	output.push("first", "\u001b[31mone\u001b[0m");
	output.push("second", "unrelated");
	expect(frames[1]).toMatchObject({ type: "line", text: "one" });
	expect(frames).toHaveLength(2);
	const first = frames[1]!;
	if (first.type !== "line") throw new Error("test_missing_line");
	const cursor = { epoch: first.epoch, sequence: first.sequence };
	stop();
	output.push("first", "X".repeat(400));
	output.push("first", "two");
	const reconnect: OutputFrame[] = [];
	const disconnect = output.subscribe("first", cursor, (frame) =>
		reconnect.push(frame),
	);
	expect(reconnect[0]).toMatchObject({ type: "open", gap: true });
	expect(reconnect[1]).toMatchObject({ type: "line", text: "two" });
	output.drop("first");
	expect(reconnect[2]).toEqual({ type: "ended" });
	disconnect();
	const after: OutputFrame[] = [];
	const close = output.subscribe("first", cursor, (frame) => after.push(frame));
	expect(after).toEqual([
		{ type: "open", epoch: expect.any(String), sequence: 0, gap: true },
	]);
	close();
	await Bun.sleep(25);
	output.drop("second");
});

test("sensitive assignments and credentials are removed before an output frame is buffered", () => {
	const output = createProjectOutput();
	const frames: OutputFrame[] = [];
	output.push(
		"run",
		"token listed\nAPI_KEY=fixture-secret\nAuthorization: Bearer fixture-session",
	);
	const close = output.subscribe("run", null, (frame) => frames.push(frame));
	expect(frames[1]).toMatchObject({
		type: "line",
		text: "token listed\nAPI_KEY=[非表示]\nAuthorization: Bearer [非表示]",
	});
	close();
	output.drop("run");
});

test("the first viewer is told when earlier output expired before viewing", async () => {
	const output = createProjectOutput(512, 10);
	output.push("run", "expired history");
	await Bun.sleep(25);
	output.push("run", "current output");
	const frames: OutputFrame[] = [];
	const close = output.subscribe("run", null, (frame) => frames.push(frame));
	expect(frames).toMatchObject([
		{ type: "open", gap: true },
		{ type: "line", text: "current output" },
	]);
	close();
	output.drop("run");
});
