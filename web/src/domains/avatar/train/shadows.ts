import {
	DepthFormat,
	DepthTexture,
	DoubleSide,
	Matrix4,
	Mesh,
	NearestFilter,
	OrthographicCamera,
	Scene,
	ShaderMaterial,
	UnsignedIntType,
	Vector3,
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";
import type { Atmosphere } from "./sky";
import { treeShadowFragment, treeShadowVertex } from "./tree-shaders";

const SHADOW_SIZE = 768;
const FRUSTUM_HALF = 78;
const FRUSTUM_WIDTH = FRUSTUM_HALF * 2;
const TEXEL_SIZE = FRUSTUM_WIDTH / SHADOW_SIZE;
const LIGHT_DISTANCE = 140;
const NEAR = 1;
const FAR = 300;
const CHUNK_REACH = 160;

const solidShadowVertex = /* glsl */ `
attribute vec4 aAt;
attribute vec4 aSize;
attribute vec4 aGrid;
void main() {
	float kind = floor(aSize.w + 0.5);
	float flags = floor(aGrid.w + 0.5);
	float isClear = mod(floor(flags / 32.0), 2.0);
	if (kind == 3.0 || kind == 7.0 || (kind == 5.0 && isClear > 0.5)) {
		gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
		return;
	}
	vec3 p = position;
#ifdef PRISM
	if (aAt.w > 0.5) p = vec3(p.z, p.y, -p.x);
	float turn = 0.0;
#else
	float turn = aAt.w;
#endif
	vec3 local = p * aSize.xyz;
	float c = cos(turn);
	float s = sin(turn);
	local.xy = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
	vec4 world = modelMatrix * vec4(local + aAt.xyz, 1.0);
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const solidShadowFragment = /* glsl */ `
void main() {
	gl_FragColor = vec4(1.0);
}
`;

function smoothstep(a: number, b: number, x: number) {
	const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
}

export type ShadowSource = {
	mesh: Mesh;
	prism?: boolean;
};

/**
 * Single-cascade directional shadow map covering the near town and woods outside the window.
 * Snaps to light-space texels to prevent shimmering, and skips the depth pass entirely at night
 * or under thick overcast.
 */
export function createTrainShadows(
	renderer: WebGLRenderer,
	shared: Record<string, { value: unknown }>,
	treeMeshes: Mesh[],
) {
	let supported = renderer.capabilities.isWebGL2;
	let target: WebGLRenderTarget | null = null;
	let depthTexture: DepthTexture | null = null;

	if (supported) {
		depthTexture = new DepthTexture(SHADOW_SIZE, SHADOW_SIZE);
		depthTexture.format = DepthFormat;
		depthTexture.type = UnsignedIntType;
		depthTexture.minFilter = NearestFilter;
		depthTexture.magFilter = NearestFilter;
		depthTexture.generateMipmaps = false;
		target = new WebGLRenderTarget(SHADOW_SIZE, SHADOW_SIZE, {
			depthTexture,
			depthBuffer: true,
			stencilBuffer: false,
			minFilter: NearestFilter,
			magFilter: NearestFilter,
		});
		try {
			const gl = renderer.getContext();
			const prev = renderer.getRenderTarget();
			renderer.setRenderTarget(target);
			const complete =
				gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
			renderer.setRenderTarget(prev);
			if (!complete) {
				supported = false;
				target.dispose();
				depthTexture.dispose();
				target = null;
				depthTexture = null;
			}
		} catch {
			supported = false;
			target?.dispose();
			depthTexture?.dispose();
			target = null;
			depthTexture = null;
		}
	}

	const shadowScene = new Scene();
	const lightCam = new OrthographicCamera(
		-FRUSTUM_HALF,
		FRUSTUM_HALF,
		FRUSTUM_HALF,
		-FRUSTUM_HALF,
		NEAR,
		FAR,
	);
	const boxMat = new ShaderMaterial({
		vertexShader: solidShadowVertex,
		fragmentShader: solidShadowFragment,
		side: DoubleSide,
	});
	const prismMat = new ShaderMaterial({
		defines: { PRISM: "1" },
		vertexShader: solidShadowVertex,
		fragmentShader: solidShadowFragment,
		side: DoubleSide,
	});
	const treeMat = new ShaderMaterial({
		uniforms: shared,
		vertexShader: treeShadowVertex,
		fragmentShader: treeShadowFragment,
		side: DoubleSide,
	});

	const treeWrappers = treeMeshes.map((src) => {
		const dst = new Mesh(src.geometry, treeMat);
		dst.frustumCulled = false;
		dst.visible = src.visible;
		shadowScene.add(dst);
		return { src, dst };
	});
	const solidWrappers = new Map<Mesh, Mesh>();

	const sunDir = new Vector3();
	const focus = new Vector3();
	const lightPos = new Vector3();
	const snapped = new Vector3();
	const delta = new Vector3();
	const right = new Vector3();
	const up = new Vector3();
	const shadowMatrix = new Matrix4();

	shared.uShadowMap!.value = depthTexture;

	return {
		update(light: Atmosphere, nearbySolids: ShadowSource[]) {
			const clarity = Math.max(0, 1 - light.cloud * 0.82);
			const strength =
				clarity * (1 - light.night) * smoothstep(0.03, 0.11, light.sun[1]);
			if (!supported || !target || !depthTexture || strength < 0.03) {
				shared.uShadowStrength!.value = 0;
				return;
			}

			sunDir.set(light.sun[0], light.sun[1], light.sun[2]).normalize();
			focus.set(0, 0, -68);

			lightCam.up.set(
				0,
				Math.abs(sunDir.y) > 0.96 ? 0 : 1,
				Math.abs(sunDir.y) > 0.96 ? 1 : 0,
			);
			lightPos.copy(focus).addScaledVector(sunDir, LIGHT_DISTANCE);
			lightCam.position.copy(lightPos);
			lightCam.lookAt(focus);
			lightCam.updateMatrixWorld();

			snapped.copy(focus).applyMatrix4(lightCam.matrixWorldInverse);
			const dx = Math.round(snapped.x / TEXEL_SIZE) * TEXEL_SIZE - snapped.x;
			const dy = Math.round(snapped.y / TEXEL_SIZE) * TEXEL_SIZE - snapped.y;
			right.setFromMatrixColumn(lightCam.matrixWorld, 0);
			up.setFromMatrixColumn(lightCam.matrixWorld, 1);
			delta.set(0, 0, 0).addScaledVector(right, dx).addScaledVector(up, dy);
			focus.add(delta);
			lightPos.add(delta);
			lightCam.position.copy(lightPos);
			lightCam.lookAt(focus);
			lightCam.updateMatrixWorld();

			for (const entry of treeWrappers) {
				entry.dst.geometry = entry.src.geometry;
				entry.dst.visible = entry.src.visible;
				entry.dst.position.copy(entry.src.position);
			}

			const active = new Set<Mesh>();
			for (const source of nearbySolids) {
				if (Math.abs(source.mesh.position.x + 40) > CHUNK_REACH) continue;
				active.add(source.mesh);
				let dst = solidWrappers.get(source.mesh);
				if (!dst) {
					dst = new Mesh(source.mesh.geometry, source.prism ? prismMat : boxMat);
					dst.frustumCulled = false;
					shadowScene.add(dst);
					solidWrappers.set(source.mesh, dst);
				}
				dst.geometry = source.mesh.geometry;
				dst.position.copy(source.mesh.position);
				dst.visible = source.mesh.visible;
			}
			for (const [src, dst] of solidWrappers) {
				if (!active.has(src)) {
					shadowScene.remove(dst);
					solidWrappers.delete(src);
				}
			}

			const prevTarget = renderer.getRenderTarget();
			const prevClear = renderer.autoClear;
			renderer.autoClear = true;
			renderer.setRenderTarget(target);
			renderer.clear(false, true, false);
			renderer.render(shadowScene, lightCam);
			renderer.setRenderTarget(prevTarget);
			renderer.autoClear = prevClear;

			shadowMatrix.multiplyMatrices(
				lightCam.projectionMatrix,
				lightCam.matrixWorldInverse,
			);
			(shared.uShadowMatrix!.value as Matrix4).copy(shadowMatrix);
			shared.uShadowMap!.value = depthTexture;
			shared.uShadowStrength!.value = strength;
		},
		dispose() {
			for (const entry of treeWrappers) shadowScene.remove(entry.dst);
			for (const dst of solidWrappers.values()) shadowScene.remove(dst);
			solidWrappers.clear();
			boxMat.dispose();
			prismMat.dispose();
			treeMat.dispose();
			target?.dispose();
			depthTexture?.dispose();
		},
	};
}
export type TrainShadows = ReturnType<typeof createTrainShadows>;
