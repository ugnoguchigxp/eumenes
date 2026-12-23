import {
	chmodSync,
	closeSync,
	constants,
	lstatSync,
	mkdirSync,
	openSync,
	realpathSync,
	unlinkSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { flock, LOCK_EX_NB } from "../api/infrastructure/flock";

const applyUrl = "http://localhost/apply";
export type ApplyScope = "all" | "web";
const unavailable =
	"No managed development launcher is running for this checkout.";

function controlDirectory(root: string) {
	const key = createHash("sha256")
		.update(realpathSync(root))
		.digest("hex")
		.slice(0, 24);
	// A fixed, short base keeps discovery independent of the caller's shell and TMPDIR.
	return join(
		process.env.EUMENES_TEST_DEV_CONTROL_ROOT || "/tmp",
		`eumenes-dev-${process.getuid!()}-${key}`,
	);
}

function ownerDirectory(path: string) {
	const entry = lstatSync(path, { throwIfNoEntry: false });
	if (
		entry &&
		(!entry.isDirectory() ||
			entry.uid !== process.getuid!() ||
			(entry.mode & 0o077) !== 0)
	)
		throw new Error("The development control directory is not owner-only.");
	return entry;
}

function ownerSocket(path: string) {
	const entry = lstatSync(path, { throwIfNoEntry: false });
	if (entry && (!entry.isSocket() || entry.uid !== process.getuid!()))
		throw new Error(
			"The development control socket is not owned by this user.",
		);
	return entry;
}

export async function openDevControl(
	root: string,
	apply: (scope: ApplyScope) => Response | Promise<Response>,
	terminals: (request: Request, socket: string) => Promise<Response | null>,
) {
	const directory = controlDirectory(root);
	mkdirSync(directory, { mode: 0o700, recursive: true });
	ownerDirectory(directory);
	const lock = openSync(
		join(directory, "owner.lock"),
		constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW,
		0o600,
	);
	const socket = join(directory, "apply.sock");
	let server: ReturnType<typeof Bun.serve> | undefined;
	try {
		if (flock(lock, LOCK_EX_NB) !== 0)
			throw new Error("A development launcher already owns this checkout.");
		if (ownerSocket(socket)) unlinkSync(socket);
		server = Bun.serve({
			unix: socket,
			idleTimeout: 60,
			async fetch(request, listener) {
				const url = new URL(request.url);
				if (
					request.method !== "POST" ||
					(url.pathname !== "/apply" && url.pathname !== "/apply/web") ||
					url.search
				)
					return (
						(await terminals(request, socket)) ??
						new Response("Unknown development control operation.\n", {
							status: 404,
						})
					);
				const length = request.headers.get("content-length") ?? "0";
				if (length !== "0" || request.headers.has("transfer-encoding"))
					return new Response("Development apply takes no input.\n", {
						status: 400,
					});
				listener.timeout(request, 0);
				return apply(url.pathname === "/apply/web" ? "web" : "all");
			},
		});
		chmodSync(socket, 0o600);
	} catch (error) {
		try {
			await server?.stop(true);
		} finally {
			closeSync(lock);
		}
		throw error;
	}
	const listening = server;
	return {
		socket,
		async close() {
			try {
				await listening.stop(true);
				if (ownerSocket(socket)) unlinkSync(socket);
			} finally {
				closeSync(lock);
			}
		},
	};
}

export async function requestDevApply(root: string, scope: ApplyScope = "all") {
	const directory = controlDirectory(root);
	const socket = join(directory, "apply.sock");
	if (!ownerDirectory(directory) || !ownerSocket(socket))
		throw new Error(unavailable);
	// Allow for API shutdown, up to a minute each for API startup and Web
	// preparation, and the local publication acknowledgement.
	const signal = AbortSignal.timeout(180_000);
	try {
		const response = await fetch(
			scope === "web" ? `${applyUrl}/web` : applyUrl,
			{
				unix: socket,
				method: "POST",
				redirect: "error",
				signal,
			},
		);
		return { ok: response.ok, message: (await response.text()).trim() };
	} catch (error) {
		if (
			error &&
			typeof error === "object" &&
			"code" in error &&
			(error.code === "ENOENT" || error.code === "ECONNREFUSED")
		)
			throw new Error(unavailable);
		throw new Error(
			"Could not read the apply result. Check the development launcher's terminal.",
		);
	}
}
