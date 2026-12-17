import type {
	AvatarShaderOption,
	AvatarShaderPlugin,
} from "../../../domains/avatar-shader-core";
import { animeAvatarShader } from "../../../domains/avatar-shader-anime";
import { hologramAvatarShader } from "../../../domains/avatar-shader-hologram";
import { impressionistAvatarShader } from "../../../domains/avatar-shader-impressionist";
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
	impressionistAvatarShader,
	mangaAvatarShader,
	hologramAvatarShader,
];

export const avatarShaderOptions: readonly AvatarShaderOption[] =
	avatarShaders.map(({ id, label }) => ({ id, label }));
