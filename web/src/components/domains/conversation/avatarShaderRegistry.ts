import type {
	AvatarShaderOption,
	AvatarShaderPlugin,
} from "../../../domains/avatar-shader-core";
import { animeAvatarShader } from "../../../domains/avatar-shader-anime";
import { impressionistAvatarShader } from "../../../domains/avatar-shader-impressionist";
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
];

export const avatarShaderOptions: readonly AvatarShaderOption[] =
	avatarShaders.map(({ id, label }) => ({ id, label }));
