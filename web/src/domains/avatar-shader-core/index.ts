export {
	DEFAULT_AVATAR_SHADER_ID,
	avatarPartDefine,
	classifyAvatarMaterial,
	isBlushStroke,
	rgbaHex,
	type AvatarShaderOption,
} from "./contracts";
export { smoothVertexNormals } from "./geometry";
export {
	AMBIENT_AND_SOFT_CLIP_GLSL,
	FACE_BLUSH_GLSL,
	FACE_BLUSH_LINES_GLSL,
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
	type AvatarShadingController,
} from "./runner";
