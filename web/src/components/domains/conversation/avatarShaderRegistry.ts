import type { AvatarShaderPlugin } from "../../../domains/avatar-shader-core";
import { animeAvatarShader } from "../../../domains/avatar-shader-anime";
import { clayAvatarShader } from "../../../domains/avatar-shader-clay";
import { hologramAvatarShader } from "../../../domains/avatar-shader-hologram";
import {
	mangaAvatarShader,
	mangaVisionShader,
} from "../../../domains/avatar-shader-manga";
import { plushAvatarShader } from "../../../domains/avatar-shader-plush";
import { standardAvatarShader } from "../../../domains/avatar-shader-standard";
import {
	figureVisions,
	visionAvatarShaders,
} from "../../../domains/avatar-shader-vision";
import { sceneShaders } from "./sceneShaders";
import type { FigureShaderOption } from "./themeShading";

/**
 * The shadings of the figure's own materials.
 * Removing a shader domain requires deleting its entry here, in scripts/domains.ts and in the settings'
 * `avatarShaders`.
 */
const shadings: readonly AvatarShaderPlugin[] = [
	standardAvatarShader,
	animeAvatarShader,
	plushAvatarShader,
	mangaAvatarShader,
	hologramAvatarShader,
	clayAvatarShader,
];

/** Single registry for GLB avatar shaders. */
export const avatarShaders: readonly AvatarShaderPlugin[] = [
	...shadings,
	...visionAvatarShaders,
	mangaVisionShader,
];

const optionOf = ({ id, label }: FigureShaderOption) => ({ id, label });
/** All the figure can be drawn in: the ids are those of the settings, and those only a model can have come last. */
export const avatarShaderOptions: readonly FigureShaderOption[] = [
	optionOf(standardAvatarShader),
	...sceneShaders.map(
		(one) => figureVisions.find(({ id }) => id === one.id) ?? optionOf(one),
	),
	optionOf(plushAvatarShader),
	optionOf(clayAvatarShader),
];
