import type {
	AvatarShaderOption,
	AvatarShaderPlugin,
} from "../../../domains/avatar-shader-core";
import { animeAvatarShader } from "../../../domains/avatar-shader-anime";
import { clayAvatarShader } from "../../../domains/avatar-shader-clay";
import { hologramAvatarShader } from "../../../domains/avatar-shader-hologram";
import {
	mangaAvatarShader,
	mangaVisionShader,
} from "../../../domains/avatar-shader-manga";
import { plushAvatarShader } from "../../../domains/avatar-shader-plush";
import { standardAvatarShader } from "../../../domains/avatar-shader-standard";
import { visionAvatarShaders } from "../../../domains/avatar-shader-vision";

/**
 * The shadings to choose from.
 * Removing a shader domain only requires deleting its entry here and in scripts/domains.ts.
 */
const shadings: readonly AvatarShaderPlugin[] = [
	standardAvatarShader,
	animeAvatarShader,
	plushAvatarShader,
	mangaAvatarShader,
	hologramAvatarShader,
	clayAvatarShader,
];

/** Single registry for GLB avatar shaders: the visions are chosen with the backdrop's theme. */
export const avatarShaders: readonly AvatarShaderPlugin[] = [
	...shadings,
	...visionAvatarShaders,
	mangaVisionShader,
];

export const avatarShaderOptions: readonly AvatarShaderOption[] = shadings.map(
	({ id, label }) => ({ id, label }),
);
