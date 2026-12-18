import {
	loadCubismSdk,
	loadHiyoriFiles,
	preloadCubismShaders,
} from "./live2d/load";

export { deliveryAvatarCue, type AvatarCue } from "./controller";
export {
	defaultAvatarView,
	readAvatarView,
	saveAvatarView,
	type AvatarView,
} from "./view";
export {
	GLB_CHEST_UP_ZOOM,
	GLB_ZOOM_MAX,
	LIVE2D_ZOOM_MAX,
	frameGlbFigure,
	type GlbFigure,
} from "./framing";
export {
	createRibbons,
	ribbonStrengths,
	type RibbonStrength,
	type Ribbons,
} from "./ribbons";
export { cubismCoreUrl, hiyoriModelUrl } from "./live2d/load";
/** Keep Three.js and its motion mixer off the Live2D startup path. */
export const loadGlbMotions = () => import("./glb/motion");

/** The avatar drawing area's `#rrggbb` colour (kept in the settings); null keeps the built-in gradient. */
export type AvatarBackground = string | null;

/** Start the selected avatar's downloads before its host element is available. */
export async function prepareHiyori(signal: AbortSignal) {
	// A discarded StrictMode mount must not consume the model's preloaded response.
	await Promise.resolve();
	signal.throwIfAborted();
	void preloadCubismShaders(signal).catch(() => {});
	const [{ createHiyoriModel }, sdk, files] = await Promise.all([
		import("./live2d/model"),
		loadCubismSdk(signal),
		loadHiyoriFiles(signal),
	]);
	return (host: HTMLElement, signal: AbortSignal) =>
		createHiyoriModel(host, signal, sdk, files);
}

export async function createHiyori(host: HTMLElement, signal: AbortSignal) {
	const create = await prepareHiyori(signal);
	return create(host, signal);
}
