export * from "./contracts";
export { createScratchStore, type ScratchStore } from "./service/store";
export {
	createScratchResourceAdapter,
	scratchUri,
} from "./service/resource-adapter";
export { registerScratch, USER_MAKER } from "./controller";
