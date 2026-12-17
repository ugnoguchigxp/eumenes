import {
	BufferGeometry,
	Color,
	MeshStandardMaterial,
	Points,
	ShaderMaterial,
	SkinnedMesh,
	Vector3,
	type Object3D,
} from "three";
import type { AvatarShaderLighting } from "../avatar-shader-core";

// One small, transparent tuft per surface vertex near a silhouette. Keep the
// seed in bind space so neither camera movement nor animation reshuffles it.
const vertexShader = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
uniform vec3 tint;
uniform float viewportHeight;
uniform vec3 uKeyDir;
uniform vec3 uAmbientSky;
uniform vec3 uAmbientGround;
uniform float uPulse;
#ifdef PILE_MAP
	uniform sampler2D pileMap;
#endif
varying vec4 vTint;
varying vec2 vAxis;
varying float vBend;

void main() {
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	vec3 n = normalize(normalMatrix * objectNormal);
	// Fade the whole tuft together when its strands merge at full-body scale.
	float pixelsPerMm = 0.0005 * projectionMatrix[1][1] * viewportHeight;
	float edge = (1.0 - smoothstep(0.04, 0.53, abs(n.z))) * smoothstep(0.43, 1.38, pixelsPerMm);
	if (edge <= 0.0) {
		gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
		gl_PointSize = 1.0;
		return;
	}
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>

	vec3 seed = fract(position * vec3(277.1, 313.7, 239.3));
	seed += dot(seed, seed.yzx + 19.19);
	seed = fract((seed.xxy + seed.yzz) * seed.zyx);
	vec2 side = vec2(-n.y, n.x);
	vAxis = normalize(n.xy + (seed.y - 0.5) * 1.32 * side);
	vBend = (seed.z - 0.5) * 0.82;
	float reach = 2.4 + 3.9 * seed.x * seed.x;
	gl_PointSize = clamp(reach * pixelsPerMm * 1.75, 2.0, 28.0);
	// Scatter roots along the tangent so the mesh edges don't form a dotted line.
	vec2 offset = vAxis * reach * 0.30 + side * 4.0 * (seed.z - 0.5);
	gl_Position.xy += 0.001 * offset * vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
	// Set the roots a millimetre behind the surface to hide them in folds.
	gl_Position.z -= 0.001 * projectionMatrix[2][2];

	vec3 base = tint;
	#ifdef PILE_MAP
		base *= textureLod(pileMap, uv, 1.0).rgb;
	#endif
	#if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
		base *= color.rgb;
	#endif
	float wrap = smoothstep(-0.35, 1.0, dot(n, uKeyDir));
	vec3 hemi = mix(uAmbientGround, uAmbientSky, 0.5 * n.y + 0.5);
	float pale = smoothstep(0.35, 0.95, max(base.r, max(base.g, base.b)));
	vec3 sheen = sqrt(base) * vec3(0.54, 0.55, 0.60) + mix(vec3(0.05, 0.05, 0.07), hemi * 0.10, 0.45);
	vec3 lit = base * mix(0.34, 0.62, wrap)
		+ sheen * mix(0.24, 0.68, wrap) * mix(1.0, 0.55, pale) * (0.62 + 0.38 * seed.z) * (1.0 + 0.20 * uPulse);
	lit *= mix(vec3(1.0), hemi, 0.22);
	float peak = max(lit.r, max(lit.g, lit.b));
	if (peak > 0.82) {
		float over = peak - 0.82;
		lit *= (0.82 + (over * 0.18) / (over + 0.18)) / peak;
	}
	vTint = vec4(lit, edge * 0.56);
}
`;

const fragmentShader = /* glsl */ `
varying vec4 vTint;
varying vec2 vAxis;
varying float vBend;

void main() {
	vec2 p = (gl_PointCoord - 0.5) * vec2(1.75, -1.75);
	float t = dot(p, vAxis) + 0.30;
	float x = dot(p, vec2(-vAxis.y, vAxis.x)) + vBend * t * (1.0 - t);
	// Three soft fibres fan out from a common root and taper independently.
	float spread = 0.24 + 0.14 * t;
	float width = max(0.06, 0.69 * fwidth(x));
	vec3 distanceToStrand = abs(vec3(x, x + spread, x - spread));
	vec3 strand = 1.0 - smoothstep(vec3(0.0), vec3(width), distanceToStrand);
	strand *= 1.0 - smoothstep(vec3(0.04), vec3(1.0, 0.68, 0.82), vec3(t));
	float alpha = max(strand.x, max(strand.y, strand.z)) * smoothstep(-0.22, 0.04, t);
	gl_FragColor = vec4(vTint.rgb, vTint.a * alpha);
	#include <colorspace_fragment>
}
`;

type ClothMesh = SkinnedMesh<BufferGeometry, MeshStandardMaterial>;

const defaultKeyDir = new Vector3(-1.35, 1.85, 3.6).normalize();

function tuftLayer(mesh: ClothMesh, readLighting?: () => AvatarShaderLighting) {
	// Draw each vertex once instead of once per triangle corner. Only the
	// non-indexed view and the shader belong to this layer.
	const { geometry: source, material: cloth, skeleton } = mesh;
	const geometry = new BufferGeometry();
	geometry.attributes = source.attributes;
	geometry.morphAttributes = source.morphAttributes;
	geometry.morphTargetsRelative = source.morphTargetsRelative;
	// Points use the same skeleton and morph weights as their parent. A
	// saved plush view may be drawn before Three has allocated the texture.
	if (!skeleton.boneTexture) skeleton.computeBoneTexture();
	const viewportHeight = { value: 0 };
	const uKeyDir = { value: defaultKeyDir.clone() };
	const uAmbientSky = { value: new Color(0xfff7f4).multiplyScalar(1.2) };
	const uAmbientGround = { value: new Color(0xffdbcd).multiplyScalar(1.2) };
	const uPulse = { value: 0 };
	const material = new ShaderMaterial({
		defines: { USE_SKINNING: 1, ...(cloth.map && { PILE_MAP: 1 }) },
		uniforms: {
			bindMatrix: { value: mesh.bindMatrix },
			bindMatrixInverse: { value: mesh.bindMatrixInverse },
			boneTexture: { value: skeleton.boneTexture },
			tint: { value: cloth.color },
			pileMap: { value: cloth.map },
			viewportHeight,
			uKeyDir,
			uAmbientSky,
			uAmbientGround,
			uPulse,
		},
		vertexColors: cloth.vertexColors,
		transparent: true,
		depthWrite: false,
		vertexShader,
		fragmentShader,
	});
	const layer = new Points(geometry, material);
	layer.frustumCulled = false;
	layer.morphTargetInfluences = mesh.morphTargetInfluences;
	layer.onBeforeRender = (renderer, _scene, camera) => {
		viewportHeight.value = renderer.domElement.height;
		const state = readLighting?.();
		if (state) {
			uKeyDir.value
				.copy(state.keyDirection)
				.transformDirection(camera.matrixWorldInverse);
			uAmbientSky.value.copy(state.ambientSky);
			uAmbientGround.value.copy(state.ambientGround);
			uPulse.value = state.pulse;
		} else {
			uKeyDir.value
				.copy(defaultKeyDir)
				.transformDirection(camera.matrixWorldInverse);
		}
	};
	mesh.add(layer);
	source.addEventListener("dispose", function release() {
		source.removeEventListener("dispose", release);
		layer.removeFromParent();
		geometry.dispose();
		material.dispose();
	});
	return layer;
}

// Only textiles on the two bundled GLBs. Leave the hair's existing felt
// shading, facial features, trim and jewellery untouched.
export const plushFabric =
	/^(navy|cream|pearl|Ruffle • |Bow • peacock|Sash • (ecru|warm underside)|milk_Cotton$|marine$|shade$|tights$|紺のウール|linen|cotton$|青緑のシルク|Ink blue  \|  collar)/;

export function addPlushPile(
	model: Object3D,
	readLighting?: () => AvatarShaderLighting,
) {
	const cloth: ClothMesh[] = [];
	model.traverse((mesh) => {
		if (
			mesh instanceof SkinnedMesh &&
			mesh.material instanceof MeshStandardMaterial &&
			plushFabric.test(mesh.material.name)
		)
			cloth.push(mesh);
	});
	return cloth.map((mesh) => tuftLayer(mesh, readLighting));
}
