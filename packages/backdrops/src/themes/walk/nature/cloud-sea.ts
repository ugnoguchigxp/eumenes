import {
	HalfFloatType,
	Matrix4,
	Mesh,
	NearestFilter,
	PlaneGeometry,
	ShaderMaterial,
	Vector2,
	Vector3,
	WebGLRenderTarget,
	type IUniform,
	type PerspectiveCamera,
	type Scene,
	type WebGLRenderer,
} from "three";
import { common } from "../../../parts/climate/glsl";
import { cloudsDrawnOver, type SkyView } from "../../../parts/clouds/sky";
import type { createHalfSky } from "../../../parts/sky/half";

/** The layer of three.js that the ground is in besides the usual one: a sea of clouds lies on that alone. */
const GROUND_LAYER = 5;
/** Puts the ground's `mesh` among what a sea of clouds lies on. */
export function lieUnderClouds(mesh: Mesh, hole: IUniform) {
	mesh.layers.enable(GROUND_LAYER);
	// (The coarser ground has its hole there too, where the finer lies.)
	mesh.onBeforeRender = (_renderer, _scene, _camera, _geometry, used) => {
		if (!(used instanceof ShaderMaterial) || used === mesh.material) return;
		used.uniforms.uHole!.value = hole.value;
		used.uniformsNeedUpdate = true;
	};
}
/** Metres off the scene that the clouds begin to thin in, and that they are whole. */
const CLEAR = [70, 210] as const;
/** What stands on the ground nearer than this many metres stands before the clouds. */
const BEFORE = 120;
/** Metres from the underside to the highest top, and how many times smaller its billows are than those one flies over. */
const DEEP = 96;
const SMALL = 5;

/** Where a sea of clouds lies: the highest that it reaches, round which place, and how much of it has come, 0 to 1. */
export type Clouded = { top: number; x: number; z: number; much: number };

const nearnessVertex = /* glsl */ `
varying vec3 vWorld;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;
const nearnessFragment = /* glsl */ `
uniform vec4 uHole;
varying vec3 vWorld;
void main() {
	if (vWorld.x > uHole.x && vWorld.x < uHole.z && vWorld.z > uHole.y && vWorld.z < uHole.w) discard;
	gl_FragColor = vec4(1.0 / (${SMALL}.0 * distance(cameraPosition, vWorld)), 0.0, 0.0, 1.0);
}
`;
const seaVertex = /* glsl */ `
uniform mat4 uUnproject;
varying vec3 vRay;
varying vec2 vAt;
void main() {
	vAt = position.xy * 0.5 + 0.5;
	vec4 far = uUnproject * vec4(position.xy, 1.0, 1.0);
	vRay = far.xyz / far.w;
	gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;
const seaFragment = /* glsl */ `
${common}
${cloudsDrawnOver}
uniform sampler2D uCloudSea;
uniform sampler2D uNearness;
/** How much of it has come, and metres that most of its tops lie under the eye. */
uniform vec2 uCloudy;
uniform vec3 uAhead;
uniform mat4 uProjection;
varying vec3 vRay;
varying vec2 vAt;
void main() {
	vec4 clouds = cloudsDrawnOver(uCloudSea, uNearness, vAt);
	if (clouds.a * uCloudy.x < 0.004) discard;
	vec3 d = normalize(vRay);
	float land = 1.0 / max(${SMALL}.0 * texture2D(uNearness, vAt).r, 1e-4);
	// They hide the ground wherever they lie on it, and of what stands on it all but the near.
	vec4 before = uProjection * vec4(0.0, 0.0, -min(land * 0.985, ${BEFORE}.0) * dot(d, uAhead), 1.0);
	gl_FragDepth = 0.5 + 0.5 * before.z / before.w;
	float dist = min(land, max(uCloudy.y, 4.0) / max(-d.y, 0.004));
	gl_FragColor = vec4(fogged(clouds.rgb, dist, -d), clouds.a * uCloudy.x);
}
`;

/**
 * A sea of clouds in the valleys, seen from the ridge: the flight's clouds (parts/clouds), that lie on the ground as
 * far as it reaches up into them. `mesh` goes into the scene; `render` comes before each picture.
 */
export function createCloudSea(
	renderer: WebGLRenderer,
	shared: Record<string, IUniform>,
	unproject: IUniform,
	sky: ReturnType<typeof createHalfSky>,
) {
	const land = new WebGLRenderTarget(1, 1, {
		type: HalfFloatType,
		minFilter: NearestFilter,
		magFilter: NearestFilter,
	});
	const nearness = new ShaderMaterial({
		uniforms: { uHole: { value: null } },
		vertexShader: nearnessVertex,
		fragmentShader: nearnessFragment,
	});
	const cloudy = new Vector2();
	const ahead = new Vector3();
	const projection = new Matrix4();
	const material = new ShaderMaterial({
		uniforms: {
			...shared,
			uUnproject: unproject,
			uCloudSea: { value: sky.cloudSea },
			uNearness: { value: land.texture },
			uCloudy: { value: cloudy },
			uAhead: { value: ahead },
			uProjection: { value: projection },
		},
		vertexShader: seaVertex,
		fragmentShader: seaFragment,
		transparent: true,
		depthWrite: false,
	});
	const mesh = new Mesh(new PlaneGeometry(2, 2), material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 22;
	mesh.visible = false;
	const size = new Vector2();

	/** How far off the ground is all over the picture. */
	function measure(scene: Scene, camera: PerspectiveCamera) {
		renderer.getDrawingBufferSize(size);
		if (land.width !== size.x || land.height !== size.y)
			land.setSize(size.x, size.y);
		const [target, mask, own] = [
			renderer.getRenderTarget(),
			camera.layers.mask,
			renderer.getClearAlpha(),
		];
		camera.layers.set(GROUND_LAYER);
		scene.overrideMaterial = nearness;
		renderer.setClearAlpha(0);
		renderer.setRenderTarget(land);
		renderer.clear();
		renderer.render(scene, camera);
		renderer.setRenderTarget(target);
		renderer.setClearAlpha(own);
		scene.overrideMaterial = null;
		camera.layers.mask = mask;
	}
	return {
		mesh,
		render(
			scene: Scene,
			camera: PerspectiveCamera,
			view: SkyView,
			{ top, x, z, much }: Clouded,
		) {
			mesh.visible = much > 0;
			if (!mesh.visible) return;
			measure(scene, camera);
			camera.getWorldDirection(ahead);
			projection.copy(camera.projectionMatrix);
			const { __webglTexture: texture } = renderer.properties.get(
				land.texture,
			) as { __webglTexture: WebGLTexture };
			cloudy.set(much, view.eye[1] - top + 0.4 * DEEP);
			sky.renderSea(view, {
				top,
				deep: DEEP,
				small: SMALL,
				clear: [x - view.eye[0], z - view.eye[2], ...CLEAR],
				land: texture,
			});
		},
		dispose() {
			land.dispose();
			nearness.dispose();
			material.dispose();
			mesh.geometry.dispose();
		},
	};
}
