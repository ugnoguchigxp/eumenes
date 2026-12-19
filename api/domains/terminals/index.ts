export { registerTerminals } from "./controller";
export {
	latestDirectTerminalActivityInTransaction,
	observeDirectReservation,
	eraseDirectReservation,
	migrations,
} from "./repository";
export { createTerminals, type TerminalsService } from "./service";
export { createTerminalHost } from "./service/host";
export {
	terminalHostClient,
	TERMINAL_HOST_SOCKET,
} from "./service/host-protocol";
export type {
	/** @public */ SpawnPty,
	/** @public */ TerminalsOptions,
} from "./service/types";
export type {
	TerminalWorkspaceIdentity,
	TerminalWorkspacePort,
} from "./service/types";
export type { /** @public */ HookPayload } from "./service/hooks";
export type {
	/** @public */ EnqueueRequest,
	TerminalRequestFinished,
} from "./contracts";
export type {
	TerminalEvent,
	TerminalEventKind,
	TerminalEventSource,
	TerminalStateSnapshot,
} from "./contracts";
