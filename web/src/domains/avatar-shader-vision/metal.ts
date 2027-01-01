import { metalLight } from "@eumenes/backdrops/parts/vision/metal";
import {
	Color,
	MeshBasicMaterial,
	Vector3,
	type WebGLProgramParametersWithUniforms,
} from "three";
import {
	avatarPartDefine,
	classifyAvatarMaterial,
	FACE_BLUSH_GLSL,
	injectShadowAndMood,
	replacePbrFragment,
	type AvatarShaderPlugin,
} from "../avatar-shader-core";
import { isMouth } from "./surfaces";

// Basic materials (including eyes and lips) do not normally send these to the fragment.
// project_vertex runs after the shape keys and bones, also for a mesh with no normals.
const unlit = /* glsl */ `
varying vec3 vMetalPoint;
varying vec3 vMetalNormal;
`;
const vertex = /* glsl */ `
#include <project_vertex>
	vMetalPoint = mvPosition.xyz;
	#if defined(USE_ENVMAP) || defined(USE_SKINNING)
		vMetalNormal = transformedNormal;
	#else
		vMetalNormal = normalMatrix * normal;
	#endif
`;
const lighting = /* glsl */ `
${metalLight}
uniform vec3 uMetalKey;
uniform vec3 uMetalSky;
uniform vec3 uMetalFloor;
`;

const body = /* glsl */ `
	vec3 base = diffuseColor.rgb;
	vec3 glow = vec3(0.0);
	float shade = 1.0;
	vec3 lamp = uMetalSky * 0.36;
	vec3 direction = alloyUnit(mat3(viewMatrix) * uMetalKey);
	#ifdef VISION_UNLIT
		vec3 point = vMetalPoint;
		vec3 facet = cross(dFdx(point),dFdy(point));
		vec3 facing = alloyUnit(dot(vMetalNormal,vMetalNormal) > 0.00001 ? vMetalNormal : facet);
	#else
		vec3 point = -vViewPosition;
		vec3 facing = normal;
		shade = getShadowMask();
		#if NUM_DIR_LIGHTS > 0
			direction = directionalLights[0].direction;
			lamp = directionalLights[0].color * 0.22;
		#endif
		${FACE_BLUSH_GLSL}
		#if !defined(AVATAR_PART_SKIN) && !defined(AVATAR_PART_MAID_SKIN)
			glow = totalEmissiveRadiance;
		#endif
	#endif
	vec3 eye = isOrthographic ? vec3(0.0,0.0,1.0) : alloyUnit(-point);
	if (dot(facing,eye)<0.0) facing = -facing;
	vec3 reflected = reflect(-eye,facing);
	// The face has a broader, less glaring finish. Black inlays keep the mouth,
	// lashes and pupil legible as a bright strip travels across the face.
	float y = alloyLuma(base);
	vec3 f0 = clamp(alloyTint(base) + 0.29*(sqrt(max(base,vec3(0.0))) - sqrt(y)),0.1,0.95);
	float rough = 0.225;
	float dark = 1.0;
	#if defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN)
		rough = 0.35;
	#elif defined(AVATAR_PART_SKIN_ACCENT) || defined(VISION_MOUTH)
		rough = 0.31;
		dark = 0.085 + 0.68*smoothstep(0.02,0.65,y);
	#elif defined(AVATAR_PART_EYE)
		rough = 0.18;
		dark = 0.06 + 0.94*smoothstep(0.01,0.62,y);
	#elif defined(AVATAR_PART_DETAIL)
		rough = 0.18;
		dark = 0.52 + 0.48*smoothstep(0.0,0.3,y);
	#elif defined(VISION_UNLIT)
		// Inset instrument screens and the lights they carry.
		dark = 0.24 + 0.76*smoothstep(0.0,0.38,y);
		glow = base * smoothstep(0.12,0.6,y);
	#endif
	rough = alloyFinish(facing, rough);
	vec3 panelPoint = vec3(clamp(point.xy * 0.45, -0.72, 0.72),0.0);
	vec3 room = alloyRoom(panelPoint, reflected, rough, uMetalSky, uMetalFloor);
	#if defined(AVATAR_PART_MAID_SKIN) || defined(AVATAR_PART_SKIN)
		// A broad low reflector lights the lower half of a face inclined toward the floor.
		float fill = alloyPanel(panelPoint,reflected,vec2(-0.19,-0.58),vec2(0.62,0.46),0.29);
		room += uMetalSky * (0.10 + 0.54*fill);
	#endif
	vec3 polished = alloyLit(f0,facing,eye,rough,room*(0.6+0.4*shade),direction,lamp*shade);
	vec3 result = dark * (polished + glow);
	float peak = max(result.r,max(result.g,result.b));
	if (peak > 0.68) result *= (0.68 + 0.32*(peak-0.68)/(peak-0.36))/peak;
	#ifdef OPAQUE
		diffuseColor.a = 1.0;
	#endif
	gl_FragColor = vec4(result, diffuseColor.a);
`;

export const createMetalSession: AvatarShaderPlugin["createSession"] = ({
	everything,
	moodUniforms,
	readLighting,
}) => {
	const key = new Vector3(-1.35, 1.85, 3.6).normalize();
	const sky = new Color(0.65, 0.72, 0.86);
	const floor = new Color(0.46, 0.51, 0.58);
	const cool = new Color(0.88, 1.0, 1.16);
	const uniforms = {
		uMetalKey: { value: key },
		uMetalSky: { value: sky },
		uMetalFloor: { value: floor },
	};
	const compile = (shader: WebGLProgramParametersWithUniforms) => {
		Object.assign(shader.uniforms, uniforms);
		if (shader.defines?.VISION_UNLIT) {
			shader.vertexShader =
				unlit +
				shader.vertexShader.replace("#include <project_vertex>", vertex);
			shader.fragmentShader = unlit + shader.fragmentShader;
		} else shader.fragmentShader = injectShadowAndMood(shader, moodUniforms);
		shader.fragmentShader =
			lighting + replacePbrFragment(shader.fragmentShader, body);
	};
	let active = false;
	function restore() {
		if (!active) return;
		active = false;
		for (const [material, original] of everything) {
			material.defines = original.defines;
			material.onBeforeCompile = original.onBeforeCompile;
			material.needsUpdate = true;
		}
	}
	return {
		activate() {
			active = true;
			for (const [material, original] of everything) {
				const part = classifyAvatarMaterial(material.name);
				material.defines = {
					...original.defines,
					AVATAR_VISION_METAL: 1,
					...(part && { [avatarPartDefine(part)]: 1 }),
					...(material instanceof MeshBasicMaterial && { VISION_UNLIT: 1 }),
					...(isMouth(material.name) && { VISION_MOUTH: 1 }),
				};
				material.onBeforeCompile = compile;
				material.needsUpdate = true;
			}
		},
		deactivate: restore,
		dispose: restore,
		render({ renderer, scene, camera }) {
			const light = readLighting?.();
			if (light) {
				key.copy(light.keyDirection);
				sky.copy(light.ambientSky).multiplyScalar(0.63).addScalar(0.235);
				floor.copy(light.ambientGround).multiplyScalar(0.75).addScalar(0.33);
				sky.multiply(cool);
				floor.multiply(cool);
			}
			renderer.render(scene, camera);
		},
	};
};
