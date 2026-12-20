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
import type { Atmosphere } from "../train/sky";
import { treeShadowFragment, treeShadowVertex } from "../train/tree-shaders";

const SHADOW_SIZE = 1024;
const FRUSTUM_HALF = 44;
const FRUSTUM_WIDTH = FRUSTUM_HALF * 2;
const TEXEL_SIZE = FRUSTUM_WIDTH / SHADOW_SIZE;
const LIGHT_DISTANCE = 110;
const NEAR = 1;
const FAR = 220;

const fixtureShadowVertex = /* glsl */ `
void main() {
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const fixtureShadowFragment = /* glsl */ `
void main() {
	gl_FragColor = vec4(1.0);
}
`;

function smoothstep(a: number, b: number, x: number) {
	const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
}

/**
 * Single-cascade directional shadow map covering the road ahead of the walker.
 * Renders near instanced trees (with foliage alpha cutout) and nearby roadside fixtures
 * into a 1024x1024 depth texture snapped to light-space texels to prevent shimmering.
 * Skipped entirely at night or under thick overcast.
 */
export function createWalkShadows(
	renderer: WebGLRenderer,
	shared: Record<string, { value: unknown }>,
	treeMeshes: Mesh[],
) {
	const isWebGL2 = renderer.capabilities.isWebGL2;
	let supported = isWebGL2;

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
	const treeShadowMat = new ShaderMaterial({
		uniforms: shared,
		vertexShader: treeShadowVertex,
		fragmentShader: treeShadowFragment,
		side: DoubleSide,
	});
	const fixtureShadowMat = new ShaderMaterial({
		vertexShader: fixtureShadowVertex,
		fragmentShader: fixtureShadowFragment,
		side: DoubleSide,
	});
	const groundShadowMat = new ShaderMaterial({
		vertexShader: fixtureShadowVertex,
		fragmentShader: fixtureShadowFragment,
	});

	const treeWrappers = treeMeshes.map((src) => {
		const m = new Mesh(src.geometry, treeShadowMat);
		m.frustumCulled = false;
		m.visible = src.visible;
		shadowScene.add(m);
		return { src, dst: m };
	});
	const fixtureWrappers = new Map<Mesh, Mesh>();
	const groundWrappers = new Map<Mesh, Mesh>();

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
		update(
			eyeLocal: Vector3,
			forward: Vector3,
			light: Atmosphere,
			nearbyFixtures: Mesh[],
			nearbyGround: Mesh[] = [],
		) {
			const strength =
				light.sunStrength *
				(1 - light.cloud * 0.72) *
				(1 - light.night) *
				smoothstep(0.06, 0.24, light.sun[1]);
			if (!supported || !target || !depthTexture || strength < 0.02) {
				shared.uShadowStrength!.value = 0;
				return;
			}

			sunDir.set(light.sun[0], light.sun[1], light.sun[2]).normalize();
			focus
				.copy(eyeLocal)
				.addScaledVector(forward, 26);

			lightCam.up.set(0, Math.abs(sunDir.y) > 0.96 ? 0 : 1, Math.abs(sunDir.y) > 0.96 ? 1 : 0);
			lightPos.copy(focus).addScaledVector(sunDir, LIGHT_DISTANCE);
			lightCam.position.copy(lightPos);
			lightCam.lookAt(focus);
			lightCam.updateMatrixWorld();

			// Snap focus to the shadow texel grid in light space to eliminate shimmering.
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

			const activeSet = new Set(nearbyFixtures);
			for (const [src, dst] of fixtureWrappers) {
				if (!activeSet.has(src)) {
					shadowScene.remove(dst);
					fixtureWrappers.delete(src);
				}
			}
			for (const src of nearbyFixtures) {
				let dst = fixtureWrappers.get(src);
				if (!dst) {
					dst = new Mesh(src.geometry, fixtureShadowMat);
					dst.frustumCulled = false;
					shadowScene.add(dst);
					fixtureWrappers.set(src, dst);
				}
				dst.geometry = src.geometry;
				dst.position.copy(src.position);
				dst.visible = src.visible;
			}
			const groundSet = new Set(nearbyGround);
			for (const [src, dst] of groundWrappers) {
				if (!groundSet.has(src)) {
					shadowScene.remove(dst);
					groundWrappers.delete(src);
				}
			}
			for (const src of nearbyGround) {
				let dst = groundWrappers.get(src);
				if (!dst) {
					dst = new Mesh(src.geometry, groundShadowMat);
					dst.frustumCulled = false;
					shadowScene.add(dst);
					groundWrappers.set(src, dst);
				}
				dst.geometry = src.geometry;
				dst.position.copy(src.position);
				dst.visible = src.visible;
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
			for (const dst of fixtureWrappers.values()) shadowScene.remove(dst);
			for (const dst of groundWrappers.values()) shadowScene.remove(dst);
			fixtureWrappers.clear();
			groundWrappers.clear();
			treeShadowMat.dispose();
			fixtureShadowMat.dispose();
			groundShadowMat.dispose();
			target?.dispose();
			depthTexture?.dispose();
		},
	};
}
