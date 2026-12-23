import { parseArgs } from "node:util";

/** What `dev`, `dev:web` and the Web server take. The server signs what comes in, so only this machine may reach it. */
export function webArguments(args: string[]) {
	const { values } = parseArgs({
		args,
		options: {
			host: { type: "string", default: "127.0.0.1" },
			port: { type: "string", default: "5173" },
			/** A page or script to build in place of the app. */
			entry: { type: "string" },
			/** A finished build to serve as it is. */
			built: { type: "string" },
		},
	});
	const port = Number(values.port);
	if (!["127.0.0.1", "localhost"].includes(values.host))
		throw new Error("loopback_host_required");
	if (!Number.isInteger(port) || port < 1 || port > 65535)
		throw new Error("The Web port must be between 1 and 65535");
	return { ...values, port };
}
