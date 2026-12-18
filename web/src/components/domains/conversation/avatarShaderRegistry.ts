import type {
	AvatarShaderOption,
	AvatarShaderPlugin,
} from "../../../domains/avatar-shader-core";
import { animeAvatarShader } from "../../../domains/avatar-shader-anime";
import { clayAvatarShader } from "../../../domains/avatar-shader-clay";
import { hologramAvatarShader } from "../../../domains/avatar-shader-hologram";
import { mangaAvatarShader } from "../../../domains/avatar-shader-manga";
import { plushAvatarShader } from "../../../domains/avatar-shader-plush";
import { standardAvatarShader } from "../../../domains/avatar-shader-standard";

/**
 * Single registry for GLB avatar shaders.
 * Removing a shader domain only requires deleting its entry here and in scripts/domains.ts.
 */
export const avatarShaders: readonly AvatarShaderPlugin[] = [
	standardAvatarShader,
	animeAvatarShader,
	plushAvatarShader,
	mangaAvatarShader,
	hologramAvatarShader,
	clayAvatarShader,
];

export const avatarShaderOptions: readonly AvatarShaderOption[] =
	avatarShaders.map(({ id, label }) => ({ id, label }));
