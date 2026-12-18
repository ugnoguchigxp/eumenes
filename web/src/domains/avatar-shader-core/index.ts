export {
	DEFAULT_AVATAR_SHADER_ID,
	avatarPartDefine,
	classifyAvatarMaterial,
	rgbaHex,
	type AvatarShaderOption,
} from "./contracts";
export { smoothVertexNormals } from "./geometry";
export {
	AMBIENT_AND_SOFT_CLIP_GLSL,
	SHARED_LIGHTING_GLSL,
	injectBindPosition,
	injectMaidNose,
	injectShadowAndMood,
	replacePbrFragment,
} from "./glsl";
export {
	createAvatarShading,
	type AvatarShaderLighting,
	type AvatarShaderPlugin,
	type AvatarShaderRenderArgs,
} from "./runner";
