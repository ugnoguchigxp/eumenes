import type { Hono } from "hono";
import { ignoreError } from "../../../infrastructure/ignore-error";
import { getLogger } from "../../../infrastructure/logger";
import type { LarmPort } from "../contracts";

const log = getLogger("larm");
export function registerLarmStatus(
	app: Hono,
	service: Pick<LarmPort, "status" | "connect">,
) {
	app.get("/api/status", (c) =>
		c.json({ service: "eumenes", phase: "ready", larm: service.status() }),
	);
	app.post("/api/larm/connect", async (c) => {
		// Return the resulting status whether the check succeeds or fails.
		await service
			.connect()
			.catch(ignoreError(log, "larm.connect_ignored", "connect_failed"));
		return c.json({
			service: "eumenes",
			phase: "ready",
			larm: service.status(),
		});
	});
}
