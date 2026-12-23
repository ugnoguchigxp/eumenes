import { resolve } from "node:path";
import { prepareCheckoutBuildRevision } from "../api/infrastructure/build-revision";

const buildRevision = prepareCheckoutBuildRevision(
	resolve(import.meta.dir, ".."),
);
const moduleLoadStarted = performance.now();
const { startApiServer } = await import("../api/application/server");
await startApiServer({
	buildRevision,
	moduleLoadMs: Math.round(performance.now() - moduleLoadStarted),
});
