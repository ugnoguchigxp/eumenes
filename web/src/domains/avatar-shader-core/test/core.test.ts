import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
	BoxGeometry,
	BufferAttribute,
	Group,
	Mesh,
	MeshBasicMaterial,
	MeshPhysicalMaterial,
	OrthographicCamera,
	Scene,
	ShaderLib,
	WebGLRenderer,
} from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { expect, test, vi } from "bun:test";
import { buildDefaultFootShadow } from "../contracts";
import { FACE_BLUSH_GLSL, PBR_BLOCK } from "../glsl";
import {
	DEFAULT_AVATAR_SHADER_ID,
	avatarPartDefine,
	classifyAvatarMaterial,
	createAvatarShading,
	injectBindPosition,
	injectMaidNose,
	injectShadowAndMood,
	replacePbrFragment,
	smoothVertexNormals,
	type AvatarShaderPlugin,
} from "../index";

function parseGlbJsonAndBin(file: string) {
	const buf = readFileSync(resolve(process.cwd(), file));
	const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
	const jsonSize = view.getUint32(12, true);
	const doc = JSON.parse(buf.subarray(20, 20 + jsonSize).toString("utf8")) as {
		materials: Array<{ name: string }>;
		meshes: Array<{
			name: string;
			primitives: Array<{
				material?: number;
				attributes: Record<string, number>;
			}>;
		}>;
		accessors: Array<{
			bufferView: number;
			componentType: number;
			count: number;
			type: string;
			byteOffset?: number;
		}>;
		bufferViews: Array<{
			byteOffset?: number;
			byteLength: number;
			byteStride?: number;
			extensions?: {
				EXT_meshopt_compression?: {
					byteOffset?: number;
					byteLength: number;
					byteStride: number;
					count: number;
					mode: string;
					filter?: string;
				};
			};
		}>;
	};
	const binOffset = 28 + jsonSize;
	return { doc, bin: buf.subarray(binOffset) };
}

test("classifyAvatarMaterial maps skin, accent, eye, hair, and detail materials across both avatars", () => {
	expect(classifyAvatarMaterial("skin")).toBe("maid-skin");
	expect(classifyAvatarMaterial("肌")).toBe("skin");
	expect(classifyAvatarMaterial("27  |  Skin • painted")).toBe("skin");
	expect(classifyAvatarMaterial("Auricle  |  soft cartilage")).toBe("skin");
	expect(classifyAvatarMaterial("rimskin")).toBe("skin-accent");
	expect(classifyAvatarMaterial("Dew • soft rose")).toBe("skin-accent");
	expect(classifyAvatarMaterial("Rosé • Smile")).toBe("skin-accent");
	expect(classifyAvatarMaterial("nail")).toBe("skin-accent");
	expect(classifyAvatarMaterial("brow")).toBe("skin-accent");
	expect(classifyAvatarMaterial("lashes_Velvet")).toBe("skin-accent");
	expect(classifyAvatarMaterial("Brow | feathered chestnut")).toBe(
		"skin-accent",
	);
	expect(classifyAvatarMaterial("Orbital  |  lash line.001")).toBe(
		"skin-accent",
	);

	expect(classifyAvatarMaterial("deep_Iris")).toBe("eye");
	expect(classifyAvatarMaterial("snow_Sclera")).toBe("eye");
	expect(classifyAvatarMaterial("Eyes  |  smoke blue.001")).toBe("eye");
	expect(classifyAvatarMaterial("snow")).toBe("eye");
	expect(classifyAvatarMaterial("ice")).toBe("eye");
	expect(classifyAvatarMaterial("Enamel  |  internal arch")).toBe("eye");

	expect(classifyAvatarMaterial("hair_Lustre")).toBe("hair");
	expect(classifyAvatarMaterial("tea")).toBe("hair");
	expect(classifyAvatarMaterial("brown")).toBe("hair");
	expect(classifyAvatarMaterial("Brushed hair   |   00")).toBe("hair");
	expect(classifyAvatarMaterial("Groom   |   crown and nape")).toBe("hair");
	expect(classifyAvatarMaterial("Underlayer  |  espresso")).toBe("hair");
	expect(classifyAvatarMaterial("Sienna • strand")).toBe("hair");

	expect(classifyAvatarMaterial("Seam • tea")).toBe("detail");
	expect(classifyAvatarMaterial("Pressed seam  |  charcoal")).toBe("detail");
	expect(classifyAvatarMaterial("Sash • rolled edge")).toBe("detail");
	expect(classifyAvatarMaterial("Bow • woven edge")).toBe("detail");
	expect(classifyAvatarMaterial("Patent • welt")).toBe("detail");

	expect(classifyAvatarMaterial("gold")).toBeUndefined();
	expect(classifyAvatarMaterial("navy")).toBeUndefined();
	expect(classifyAvatarMaterial("navy_Navy")).toBeUndefined();

	expect(avatarPartDefine("maid-skin")).toBe("AVATAR_PART_MAID_SKIN");
	expect(avatarPartDefine("skin")).toBe("AVATAR_PART_SKIN");
	expect(avatarPartDefine("skin-accent")).toBe("AVATAR_PART_SKIN_ACCENT");
	expect(avatarPartDefine("eye")).toBe("AVATAR_PART_EYE");
	expect(avatarPartDefine("hair")).toBe("AVATAR_PART_HAIR");
	expect(avatarPartDefine("detail")).toBe("AVATAR_PART_DETAIL");
});

test("bundled GLBs satisfy nose-threshold and material-classification invariants", async () => {
	await MeshoptDecoder.ready;
	const { doc: maid, bin: maidBin } = parseGlbJsonAndBin(
		"web/public/avatars/maid.glb",
	);
	const skinIds = new Set(
		maid.materials
			.map((m, i) => (classifyAvatarMaterial(m.name) === "maid-skin" ? i : -1))
			.filter((i) => i >= 0),
	);
	expect(skinIds.size).toBeGreaterThan(0);

	let faceNoseVerts = 0;
	for (const mesh of maid.meshes) {
		for (const prim of mesh.primitives) {
			if (prim.material === undefined || !skinIds.has(prim.material)) continue;
			const acc = maid.accessors[prim.attributes.POSITION!]!;
			expect(acc.componentType).toBe(5126);
			const bufferView = maid.bufferViews[acc.bufferView]!;
			const compressed = bufferView.extensions?.EXT_meshopt_compression;
			let bytes: Uint8Array;
			if (compressed) {
				bytes = new Uint8Array(compressed.count * compressed.byteStride);
				const start = compressed.byteOffset ?? 0;
				MeshoptDecoder.decodeGltfBuffer(
					bytes,
					compressed.count,
					compressed.byteStride,
					maidBin.subarray(start, start + compressed.byteLength),
					compressed.mode,
					compressed.filter,
				);
			} else {
				const start = bufferView.byteOffset ?? 0;
				bytes = maidBin.subarray(start, start + bufferView.byteLength);
			}
			const stride = compressed?.byteStride ?? bufferView.byteStride ?? 12;
			const view = new DataView(
				bytes.buffer,
				bytes.byteOffset + (acc.byteOffset ?? 0),
			);
			let over = 0;
			for (let i = 0; i < acc.count; i++) {
				if (view.getFloat32(i * stride + 8, true) > 0.101) over++;
			}
			if (mesh.name.startsWith("Face")) faceNoseVerts += over;
			else expect(over).toBe(0);
		}
	}
	expect(faceNoseVerts).toBeGreaterThan(0);

	const { doc: batler } = parseGlbJsonAndBin("web/public/avatars/batler.glb");
	for (const [label, part] of [
		["Skin • painted", "skin"],
		["Ear", "skin"],
		["Brows and lashes", "skin-accent"],
		["Mouth seam", "skin-accent"],
		["Sclera", "eye"],
		["Slate iris", "eye"],
		["Catchlight", "eye"],
		["Combed locks • pigment", "hair"],
		["Espresso → silver", "hair"],
		["Top stitch", "detail"],
	] as const) {
		const material = batler.materials.find((m) =>
			m.name.endsWith("  |  " + label),
		);
		expect(material, label).toBeDefined();
		expect(classifyAvatarMaterial(material!.name)).toBe(part);
	}
	for (const [label, part] of [
		["Porcelain • blush & rose", "maid-skin"],
		["Porcelain • skin", "skin"],
		["Lashes • sepia", "skin-accent"],
		["Lip edge • muted rosewood", "skin-accent"],
		["Iris • hand-coloured sapphire", "eye"],
		["Sclera • gradient", "eye"],
		["Pearl lights", "eye"],
		["Milk tea • chestnut", "hair"],
		["Bob • pink lining", "hair"],
		["Hair • rose gold", "hair"],
		["Dress • deep piping", "detail"],
	] as const) {
		expect(
			maid.materials.some((m) => m.name === label),
			label,
		).toBe(true);
		expect(classifyAvatarMaterial(label)).toBe(part);
	}
});

test("createAvatarShading isolates plugins, falls back on unknown ids, and delegates mood & footShadow", () => {
	const root = new Group();
	const mat = new MeshPhysicalMaterial({ name: "skin" });
	const unlit = new MeshBasicMaterial();
	root.add(new Mesh(undefined, [mat, unlit]));

	const standardActivate = vi.fn();
	const standardDeactivate = vi.fn();
	const customActivate = vi.fn();
	const customDeactivate = vi.fn();
	let capturedMood:
		| { uAvatarPulse: { value: number }; uAvatarWarmth: { value: number } }
		| undefined;

	const standardPlugin: AvatarShaderPlugin = {
		id: DEFAULT_AVATAR_SHADER_ID,
		label: "標準",
		createSession() {
			return { activate: standardActivate, deactivate: standardDeactivate };
		},
	};
	const customPlugin: AvatarShaderPlugin = {
		id: "custom",
		label: "カスタム",
		footShadow({ rx, ry, x, feet }) {
			return `custom(${rx},${ry},${x},${feet})`;
		},
		createSession({ materials, moodUniforms }) {
			expect(materials.has(mat)).toBe(true);
			expect(materials.size).toBe(1);
			capturedMood = moodUniforms;
			return { activate: customActivate, deactivate: customDeactivate };
		},
	};

	const setShading = createAvatarShading(root, [standardPlugin, customPlugin]);
	// Switching to unknown/removed shader id resolves to standard (no-op from initial standard).
	setShading("removed-shader");
	expect(standardActivate).not.toHaveBeenCalled();
	expect(customActivate).not.toHaveBeenCalled();

	setShading("custom");
	setShading("custom");
	expect(customActivate).toHaveBeenCalledTimes(1);
	expect(standardDeactivate).not.toHaveBeenCalled();

	// Fallback back to standard when unknown id is passed after custom.
	setShading("removed-shader");
	expect(customDeactivate).toHaveBeenCalledTimes(1);
	expect(standardActivate).toHaveBeenCalledTimes(1);

	setShading.setMood(0.75, 0.4);
	expect(capturedMood?.uAvatarPulse.value).toBe(0.75);
	expect(capturedMood?.uAvatarWarmth.value).toBe(0.4);

	expect(
		setShading.footShadow(
			{ rx: 10, ry: 2, x: 50, feet: 90, bgColor: null },
			"custom",
		),
	).toBe("custom(10,2,50,90)");
	expect(
		setShading.footShadow(
			{ rx: 10, ry: 2, x: 50, feet: 90, bgColor: null },
			"removed-shader",
		),
	).toBe(
		buildDefaultFootShadow({
			rx: 10,
			ry: 2,
			x: 50,
			feet: 90,
			bgColor: null,
			strength: 1,
		}),
	);
});

test("GLSL helpers inject bind position, maid nose, shadow mask, and replace PBR cleanly", () => {
	const shader = {
		defines: {},
		vertexShader: ShaderLib.physical.vertexShader,
		fragmentShader: ShaderLib.physical.fragmentShader,
		uniforms: {},
	} as Parameters<MeshPhysicalMaterial["onBeforeCompile"]>[0] & {
		defines: Record<string, unknown>;
	};
	const renderer = {} as WebGLRenderer;
	expect(renderer).toBeDefined();
	injectBindPosition(shader);
	injectMaidNose(shader);
	const withMood = injectShadowAndMood(shader, {
		uAvatarPulse: { value: 0 },
		uAvatarWarmth: { value: 0 },
	});
	expect(PBR_BLOCK).toBeInstanceOf(RegExp);
	const result = replacePbrFragment(withMood, "gl_FragColor = vec4(1.0);");
	expect(shader.vertexShader).toMatch(
		/vBindPos = position \* 1000\.0;[\s\S]*#include <skinning_vertex>/,
	);
	expect(shader.vertexShader).toContain(
		"vNose = smoothstep(0.101, 0.107, position.z);",
	);
	expect(result).toContain("#include <shadowmask_pars_fragment>");
	expect(result).toContain("uniform float uAvatarPulse;");
	expect(result).not.toContain("#include <lights_physical_fragment>");
	expect(result).toContain("#include <colorspace_fragment>");
});

test("only the maid face gets a separate shader for under-eye shadow depth", () => {
	const scene = new Scene();
	const face = new MeshPhysicalMaterial({ name: "Porcelain • blush & rose" });
	const neck = new MeshPhysicalMaterial({ name: "Porcelain • skin" });
	const batler = new MeshPhysicalMaterial({ name: "27  |  Skin • painted" });
	scene.add(new Mesh(undefined, [face, neck, batler]));
	const shading = createAvatarShading(scene, [
		{
			id: DEFAULT_AVATAR_SHADER_ID,
			label: "標準",
			createSession: () => ({ activate() {}, deactivate() {} }),
		},
	]);
	const original = face.onBeforeCompile;
	const renderer = { render: vi.fn() } as unknown as WebGLRenderer;
	vi.mocked(renderer.render).mockImplementationOnce(() => {
		expect(face.customProgramCacheKey()).not.toBe(neck.customProgramCacheKey());
		for (const material of [face, neck, batler]) {
			const shader = { ...ShaderLib.physical, uniforms: {} } as Parameters<
				typeof original
			>[0];
			material.onBeforeCompile(shader, renderer);
			if (material === face) {
				expect(shader.vertexShader).toMatch(
					/#include <shadowmap_vertex>[\s\S]*vDirectionalShadowCoord\[0\]\.z -= bias/,
				);
				expect(shader.vertexShader).toContain("abs(position.x)");
			} else {
				expect(shader.vertexShader).toBe(ShaderLib.physical.vertexShader);
			}
			expect(shader.fragmentShader).toBe(ShaderLib.physical.fragmentShader);
		}
	});
	shading.render({
		renderer,
		scene,
		camera: new OrthographicCamera(),
		time: 0,
		pulse: 0,
		warmth: 0,
		zoom: 2.6,
	});
	expect(renderer.render).toHaveBeenCalledTimes(1);
	expect(face.onBeforeCompile).toBe(original);
	shading.dispose();
});

test("the painted face carries its palest colour so stylized passes keep the blush faint", () => {
	const scene = new Scene();
	const face = new MeshPhysicalMaterial({
		name: "Porcelain • blush & rose",
		color: 0x808080,
		vertexColors: true,
	});
	const neck = new MeshPhysicalMaterial({
		name: "Porcelain • skin",
		vertexColors: true,
	});
	const geometry = () => {
		const box = new BoxGeometry();
		const colors = new Float32Array(box.attributes.position!.count * 3);
		for (let i = 0; i < colors.length; i += 3) colors.set([0.7, 0.06, 0.08], i);
		colors.set([1, 0.6, 0.5], 3);
		box.setAttribute("color", new BufferAttribute(colors, 3));
		return box;
	};
	scene.add(new Mesh(geometry(), face), new Mesh(geometry(), neck));
	const shading = createAvatarShading(scene, [
		{
			id: DEFAULT_AVATAR_SHADER_ID,
			label: "標準",
			createSession: () => ({ activate() {}, deactivate() {} }),
		},
	]);
	const pale = String(face.defines?.AVATAR_FACE_PALE)
		.match(/\(([^)]*)\)/)![1]!
		.split(",")
		.map(Number);
	expect(pale).toHaveLength(3);
	[1, 0.6, 0.5].forEach((top, i) =>
		expect(pale[i]).toBeCloseTo(top * face.color.toArray()[i]!, 3),
	);
	expect(neck.defines?.AVATAR_FACE_PALE).toBeUndefined();
	expect(FACE_BLUSH_GLSL).toContain("totalEmissiveRadiance");
	shading.dispose();
});

test("only the passes that paint the face from its vertex colours dilute the blush", () => {
	const source = (domain: string) =>
		readFileSync(
			resolve(__dirname, `../../avatar-shader-${domain}/shader.ts`),
			"utf8",
		);
	for (const domain of ["anime", "plush", "hologram"])
		expect(source(domain)).toContain("FACE_BLUSH_GLSL");
	// Clay already matched the standard blush; manga draws the face as paper.
	for (const domain of ["clay", "manga"])
		expect(source(domain)).not.toContain("FACE_BLUSH_GLSL");
});

test("compiling another avatar shader preserves live uniforms for cached programs", () => {
	const scene = new Scene();
	const material = new MeshPhysicalMaterial();
	scene.add(new Mesh(new BoxGeometry(), material));
	const setShading = createAvatarShading(scene, [
		{
			id: DEFAULT_AVATAR_SHADER_ID,
			label: "標準",
			createSession: () => ({ activate() {}, deactivate() {} }),
		},
	]);
	const renderer = { render: vi.fn() } as unknown as WebGLRenderer;
	const camera = new OrthographicCamera();
	const backdrop = { value: 0.2 };
	const zoom = { value: 0.4 };

	function compile(hook: MeshPhysicalMaterial["onBeforeCompile"]) {
		material.onBeforeCompile = hook;
		const programKey = material.customProgramCacheKey();
		const shader = { uniforms: {} } as Parameters<typeof hook>[0];
		vi.mocked(renderer.render).mockImplementationOnce(() => {
			expect(material.customProgramCacheKey()).toBe(programKey);
			material.onBeforeCompile(shader, renderer);
		});
		setShading.render({
			renderer,
			scene,
			camera,
			time: 0,
			pulse: 0,
			warmth: 0,
			zoom: 1,
		});
		expect(material.onBeforeCompile).toBe(hook);
		return shader.uniforms;
	}

	const manga = compile((shader) => {
		shader.uniforms.uMangaZoom = zoom;
	});
	const standard = compile((shader) => {
		shader.uniforms.uBackdrop = backdrop;
	});
	zoom.value = 0.9;
	expect(standard).toBe(manga);
	expect(standard.uMangaZoom?.value).toBe(0.9);
	expect(standard.uBackdrop).toBe(backdrop);
});

test("createAvatarShading delegates render, resize, and dispose hooks and falls back to renderer.render", () => {
	const root = new Group();
	const scene = new Scene();
	const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
	const renderer = { render: vi.fn() } as unknown as WebGLRenderer;
	const customRender = vi.fn();
	const customResize = vi.fn();
	const customDispose = vi.fn();
	const standardDispose = vi.fn();

	const standardPlugin: AvatarShaderPlugin = {
		id: DEFAULT_AVATAR_SHADER_ID,
		label: "標準",
		createSession() {
			return {
				activate() {},
				deactivate() {},
				dispose: standardDispose,
			};
		},
	};
	const customPlugin: AvatarShaderPlugin = {
		id: "post",
		label: "後処理",
		createSession() {
			return {
				activate() {},
				deactivate() {},
				render: customRender,
				resize: customResize,
				dispose: customDispose,
			};
		},
	};

	const setShading = createAvatarShading(root, [standardPlugin, customPlugin]);
	const args = {
		renderer,
		scene,
		camera,
		time: 1.5,
		pulse: 0.4,
		warmth: 0.2,
		zoom: 3,
	};

	// Before any custom session is active, render delegates directly to Three.js.
	setShading.render(args);
	expect(renderer.render).toHaveBeenCalledTimes(1);
	expect(renderer.render).toHaveBeenCalledWith(scene, camera);

	setShading("post");
	setShading.resize(800, 600);
	expect(customResize).toHaveBeenCalledWith(800, 600);
	setShading.render(args);
	expect(customRender).toHaveBeenCalledWith(args);
	expect(renderer.render).toHaveBeenCalledTimes(1);

	// Switching back to standard restores direct rendering.
	setShading("standard");
	setShading.render(args);
	expect(renderer.render).toHaveBeenCalledTimes(2);

	setShading.dispose();
	expect(customDispose).toHaveBeenCalledTimes(1);
	expect(standardDispose).toHaveBeenCalledTimes(1);
});

test("smoothVertexNormals gives coincident vertices one averaged unit normal", () => {
	// A box has three vertices per corner, one per adjoining face.
	const box = new BoxGeometry(2, 2, 2);
	const position = box.attributes.position!;
	const smooth = smoothVertexNormals(position, box.attributes.normal!);
	expect(smooth.count).toBe(position.count);
	const corner = 1 / Math.sqrt(3);
	for (let i = 0; i < smooth.count; i++) {
		expect(smooth.getX(i)).toBeCloseTo(Math.sign(position.getX(i)) * corner, 5);
		expect(smooth.getY(i)).toBeCloseTo(Math.sign(position.getY(i)) * corner, 5);
		expect(smooth.getZ(i)).toBeCloseTo(Math.sign(position.getZ(i)) * corner, 5);
	}
});
