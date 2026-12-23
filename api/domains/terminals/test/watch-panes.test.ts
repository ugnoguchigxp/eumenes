import { expect, test } from "bun:test";
import { Hono } from "hono";
import { registerTerminals } from "../controller";
import { createTerminals } from "../service";
import { fakePty, openTestStore } from "./terminals.fixture";
import type { TerminalWatchPort } from "../service/watch-panes";

const paneId = "33333333-3333-4333-8333-333333333333";

function watchPort(log: string[]): TerminalWatchPort {
	return {
		hasInTransaction: (_db, id) => id === paneId,
		async stream(id) {
			log.push(`stream:${id}`);
			return new Response("event: exit\ndata: {}\n\n", {
				headers: { "Content-Type": "text/event-stream" },
			});
		},
	};
}

test("the terminal list contains PTYs and recorded work output is available by id", async () => {
	const { store, close } = openTestStore();
	const pty = fakePty();
	const terminals = createTerminals({
		store,
		command: ["claude"],
		spawn: pty.spawn,
	});
	try {
		const log: string[] = [];
		terminals.configureWatch(watchPort(log));
		const session = terminals.start({ cols: 80, rows: 24 });

		// A pane has no size to send; a session still gets its resize.
		terminals.resize(paneId, { cols: 100, rows: 30 });
		terminals.resize(session.id, { cols: 100, rows: 30 });
		expect(pty.spawned[0]!.sizes.at(-1)).toEqual({ cols: 100, rows: 30 });

		// Output: the pane's from the watch, the session's from its PTY.
		const app = new Hono();
		registerTerminals(app, terminals);
		const pane = await app.request(`/api/terminals/${paneId}/output`);
		expect(await pane.text()).toContain("event: exit");
		expect(log).toEqual([`stream:${paneId}`]);
		expect(
			terminals.watchStream(session.id, new AbortController().signal),
		).toBeNull();
		const listed = await (await app.request("/api/terminals")).json();
		expect(listed).toEqual(terminals.list());
		expect(listed.sessions).toEqual([session]);
		expect(listed.requests).toBe(0);
	} finally {
		terminals.closeAll();
		await close();
	}
});
