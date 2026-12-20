import {
	DepthFormat,
	DepthTexture,
	InstancedMesh,
	Matrix4,
	NearestFilter,
	PerspectiveCamera,
	Scene,
	ShaderMaterial,
	UnsignedIntType,
	Vector3,
	WebGLRenderTarget,
	type WebGLRenderer,
} from "three";

const SHADOW_W = 512;
const SHADOW_H = 256;
const HALF_W = 256;

const spotDepthVertex = /* glsl */ `
void main() {
	vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
	gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const spotDepthFragment = /* glsl */ `
void main() {
	gl_FragColor = vec4(1.0);
}
`;

/**
 * Lightweight split deep-sea searchlight shadow map: a single 512x256 depth texture
 * where the left 256x256 half captures lampL and the right 256x256 half captures lampR.
 * Skipped entirely in shallow/mid water, on the surface, or when far from the seafloor.
 */
export function createSubmarineShadows(
	renderer: WebGLRenderer,
	shared: Record<string, { value: unknown }>,
) {
	let supported = renderer.capabilities.isWebGL2;
	let target: WebGLRenderTarget | null = null;
	let depthTexture: DepthTexture | null = null;

	if (supported) {
		depthTexture = new DepthTexture(SHADOW_W, SHADOW_H);
		depthTexture.format = DepthFormat;
		depthTexture.type = UnsignedIntType;
		depthTexture.minFilter = NearestFilter;
		depthTexture.magFilter = NearestFilter;
		depthTexture.generateMipmaps = false;
		target = new WebGLRenderTarget(SHADOW_W, SHADOW_H, {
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
	const depthMat = new ShaderMaterial({
		vertexShader: spotDepthVertex,
		fragmentShader: spotDepthFragment,
	});
	const spotCam = new PerspectiveCamera(36, 1, 1.0, 75.0);
	const wrappers = new Map<InstancedMesh, InstancedMesh>();
	const lampPos = new Vector3();
	const aimAt = new Vector3();
	const matL = new Matrix4();
	const matR = new Matrix4();

	shared.uSpotShadowMap!.value = depthTexture;

	function syncCasters(casters: readonly InstancedMesh[]) {
		const active = new Set(casters);
		for (const [src, dst] of wrappers) {
			if (!active.has(src)) {
				shadowScene.remove(dst);
				wrappers.delete(src);
			}
		}
		for (const src of casters) {
			let dst = wrappers.get(src);
			if (!dst) {
				dst = new InstancedMesh(src.geometry, depthMat, src.count);
				dst.frustumCulled = false;
				shadowScene.add(dst);
				wrappers.set(src, dst);
			}
			dst.count = src.count;
			dst.instanceMatrix = src.instanceMatrix;
			dst.visible = src.visible;
		}
	}

	function renderHalf(
		origin: Vector3,
		dir: Vector3,
		offsetX: number,
		outMatrix: Matrix4,
	) {
		spotCam.position.copy(origin);
		aimAt.copy(origin).add(dir);
		spotCam.lookAt(aimAt);
		spotCam.updateMatrixWorld();
		// Configure the target's own viewport/scissor before setRenderTarget so Three.js
		// never mutates the default framebuffer's _viewport/_scissor state.
		target!.viewport.set(offsetX, 0, HALF_W, SHADOW_H);
		target!.scissor.set(offsetX, 0, HALF_W, SHADOW_H);
		target!.scissorTest = true;
		renderer.setRenderTarget(target);
		renderer.clear(false, true, false);
		renderer.render(shadowScene, spotCam);
		outMatrix.multiplyMatrices(
			spotCam.projectionMatrix,
			spotCam.matrixWorldInverse,
		);
	}

	return {
		update(
			eye: Vector3,
			right: Vector3,
			spots: readonly [Vector3, Vector3],
			lamps: number,
			active: boolean,
			casters: readonly InstancedMesh[],
		) {
			if (
				!supported ||
				!target ||
				!depthTexture ||
				!active ||
				lamps <= 0.08 ||
				casters.length === 0
			) {
				shared.uSpotShadowStrength!.value = 0;
				return;
			}
			syncCasters(casters);
			const prevTarget = renderer.getRenderTarget();
			const prevClear = renderer.autoClear;
			renderer.autoClear = false;

			lampPos.copy(eye).addScaledVector(right, -0.9);
			lampPos.y -= 0.35;
			renderHalf(lampPos, spots[0], 0, matL);

			lampPos.copy(eye).addScaledVector(right, 0.9);
			lampPos.y -= 0.35;
			renderHalf(lampPos, spots[1], HALF_W, matR);

			target.scissorTest = false;
			target.viewport.set(0, 0, SHADOW_W, SHADOW_H);
			renderer.setRenderTarget(prevTarget);
			renderer.autoClear = prevClear;

			(shared.uSpotShadowL!.value as Matrix4).copy(matL);
			(shared.uSpotShadowR!.value as Matrix4).copy(matR);
			shared.uSpotShadowMap!.value = depthTexture;
			shared.uSpotShadowStrength!.value = Math.min(1, (lamps - 0.08) / 0.25);
		},
		dispose() {
			for (const dst of wrappers.values()) shadowScene.remove(dst);
			wrappers.clear();
			depthMat.dispose();
			target?.dispose();
			depthTexture?.dispose();
		},
	};
}
