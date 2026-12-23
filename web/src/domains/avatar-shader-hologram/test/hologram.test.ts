import {
	Group,
	Mesh,
	MeshPhysicalMaterial,
	OrthographicCamera,
	Scene,
	ShaderLib,
	Vector2,
	type WebGLRenderer,
} from "three";
import { expect, test, vi } from "bun:test";
import {
	DEFAULT_AVATAR_SHADER_ID,
	createAvatarShading,
	type AvatarShaderPlugin,
} from "../../avatar-shader-core";
import { hologramAvatarShader } from "../index";

const restoreStandard: AvatarShaderPlugin = {
	id: DEFAULT_AVATAR_SHADER_ID,
	label: "標準",
	createSession({ materials }) {
		return {
			activate() {
				for (const [material, original] of materials) {
					material.defines = original.defines;
					material.onBeforeCompile = original.onBeforeCompile;
					material.needsUpdate = true;
				}
			},
			deactivate() {},
		};
	},
};

function compile(material: MeshPhysicalMaterial) {
	const shader = {
		defines: { ...material.defines },
		vertexShader: ShaderLib.physical.vertexShader,
		fragmentShader: ShaderLib.physical.fragmentShader,
		uniforms: {},
	};
	material.onBeforeCompile(
		shader as Parameters<MeshPhysicalMaterial["onBeforeCompile"]>[0],
		{} as WebGLRenderer,
	);
	return shader;
}

test("hologram shader classifies materials, patches bind-space grid and mood uniforms, and restores standard", () => {
	const root = new Group();
	const skin = new MeshPhysicalMaterial({ name: "skin" });
	const iris = new MeshPhysicalMaterial({ name: "deep_Iris" });
	const hair = new MeshPhysicalMaterial({ name: "hair_Lustre" });
	const cloth = new MeshPhysicalMaterial({ name: "navy_GatheredSleeve" });
	const detail = new MeshPhysicalMaterial({ name: "Seam • tea" });
	const originalDefines = skin.defines;
	const originalCompile = skin.onBeforeCompile;
	root.add(new Mesh(undefined, [skin, iris, hair, cloth, detail]));

	const setShading = createAvatarShading(root, [
		restoreStandard,
		hologramAvatarShader,
	]);
	setShading("hologram");
	setShading("hologram");

	expect(skin.defines).toMatchObject({
		AVATAR_HOLOGRAM: 1,
		AVATAR_PART_MAID_SKIN: 1,
	});
	expect(iris.defines).toMatchObject({
		AVATAR_HOLOGRAM: 1,
		AVATAR_PART_EYE: 1,
	});
	expect(hair.defines).toMatchObject({
		AVATAR_HOLOGRAM: 1,
		AVATAR_PART_HAIR: 1,
	});
	expect(cloth.defines).toMatchObject({
		AVATAR_HOLOGRAM: 1,
	});
	expect(detail.defines).toMatchObject({
		AVATAR_HOLOGRAM: 1,
		AVATAR_PART_DETAIL: 1,
	});

	const skinShader = compile(skin);
	expect(skinShader.vertexShader).toMatch(
		/vBindPos = position \* 1000\.0;[\s\S]*#include <skinning_vertex>/,
	);
	expect(skinShader.vertexShader).toContain("varying vec3 vBindNormal;");
	expect(skinShader.vertexShader).toContain("vBindNormal =");
	expect(skinShader.vertexShader).toContain("vNose = smoothstep");
	expect(skinShader.fragmentShader).toContain("holoGrid(");
	expect(skinShader.fragmentShader).toContain("uniform float uHoloTime;");
	expect(skinShader.fragmentShader).toContain("uniform float uHoloPixel;");
	expect(skinShader.fragmentShader).toContain("holoRaster(gl_FragCoord.y");
	expect(skinShader.fragmentShader).toContain("holoSweep(vBindPos.y)");
	// Alpha carries coverage and light density to the composite pass.
	expect(skinShader.fragmentShader).toContain(
		"gl_FragColor = vec4(paint, holoPackDensity(density));",
	);
	expect(skinShader.fragmentShader).toContain("uniform float uAvatarPulse;");
	expect(skinShader.fragmentShader).toContain("uniform float uAvatarWarmth;");
	expect(skinShader.fragmentShader).not.toContain(
		"#include <lights_physical_fragment>",
	);

	setShading.setMood(0.6, 0.3);
	expect(
		(skinShader.uniforms as Record<string, { value: number }>).uAvatarPulse
			?.value,
	).toBe(0.6);
	expect(
		(skinShader.uniforms as Record<string, { value: number }>).uAvatarWarmth
			?.value,
	).toBe(0.3);

	setShading("standard");
	expect(skin.defines).toBe(originalDefines);
	expect(skin.onBeforeCompile).toBe(originalCompile);
});

test("hologram footShadow produces a cyan emitter pad with a ring and a light cone", () => {
	const shadow = hologramAvatarShader.footShadow!({
		rx: 10,
		ry: 2,
		x: 50,
		feet: 90,
		bgColor: null,
		strength: 1,
	});
	expect(shadow).toContain("#7ceeff");
	expect(shadow).toContain("#28b8ff");
	expect(shadow.match(/radial-gradient/g)).toHaveLength(2);
	expect(shadow).toContain("conic-gradient(from -28deg at 50% 90%");
});

test("hologram post-processing allocates offscreen passes on render and disposes cleanly", () => {
	const root = new Group();
	root.add(new Mesh(undefined, new MeshPhysicalMaterial({ name: "navy" })));
	const scene = new Scene();
	const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);

	let activeTarget: unknown = null;
	const renderer = {
		capabilities: { isWebGL2: true, maxSamples: 4 },
		extensions: { has: () => true },
		autoClear: true,
		getDrawingBufferSize: vi.fn((v: Vector2) => v.set(800, 600)),
		getPixelRatio: vi.fn(() => 1.5),
		getRenderTarget: vi.fn(() => activeTarget),
		setRenderTarget: vi.fn((t: unknown) => {
			activeTarget = t;
		}),
		getClearColor: vi.fn((c: { setHex: (h: number) => void }) => c.setHex(0)),
		getClearAlpha: vi.fn(() => 0),
		setClearColor: vi.fn(),
		clear: vi.fn(),
		render: vi.fn(),
	} as unknown as WebGLRenderer;

	const setShading = createAvatarShading(root, [
		restoreStandard,
		hologramAvatarShader,
	]);
	setShading("hologram");
	setShading.render({
		renderer,
		scene,
		camera,
		time: 2.5,
		pulse: 0.5,
		warmth: 0.1,
		zoom: 3,
	});

	// 1 scene pass + 2 halo blur passes + 2 aura blur passes + 1 composite pass.
	expect(renderer.render).toHaveBeenCalledTimes(6);
	expect(activeTarget).toBeNull();
	const sizes = vi
		.mocked(renderer.setRenderTarget)
		.mock.calls.map(([target]) => target && [target.width, target.height]);
	expect(sizes).toEqual([
		[800, 600],
		[200, 150],
		[200, 150],
		[100, 75],
		[100, 75],
		null,
	]);

	setShading.resize(1000, 800);
	setShading.dispose();
	// Re-disposing after cleanup should be a safe no-op.
	expect(() => setShading.dispose()).not.toThrow();
});
