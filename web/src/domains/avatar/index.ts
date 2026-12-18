export { deliveryAvatarCue, type AvatarCue } from "./contracts";
export {
	defaultAvatarView,
	readAvatarView,
	saveAvatarView,
	type AvatarView,
} from "./view";
export {
	GLB_CHEST_UP_ZOOM,
	GLB_ZOOM_MAX,
	frameGlbFigure,
	type GlbFigure,
} from "./framing";
export {
	createRibbons,
	ribbonStrengths,
	type RibbonStrength,
	type Ribbons,
} from "./ribbons";
export { createSpace, type Space } from "./space";
/** What moves behind the figure: nothing, the ribbons of light, or the voyage through space. One at a time. */
export const avatarThemes = ["none", "ribbons", "space"] as const;
export type AvatarThemeKind = (typeof avatarThemes)[number];
export const loadGlbMotions = () => import("./glb/motion");

/** The avatar drawing area's `#rrggbb` colour (kept in the settings); null keeps the built-in gradient. */
export type AvatarBackground = string | null;
