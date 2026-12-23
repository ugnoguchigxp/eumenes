import {
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
	type Camera,
	type Color,
	type Material,
	type Matrix4,
	type Object3D,
	type Scene,
	type Vector3,
	type WebGLProgramParametersWithUniforms,
	type WebGLRenderer,
} from "three";
import {
	DEFAULT_AVATAR_SHADER_ID,
	buildDefaultFootShadow,
	classifyAvatarMaterial,
	footShadowStrength,
	type AvatarShaderId,
	type AvatarShaderOption,
	type FootShadowParams,
} from "./contracts";
import { injectMaidCheekBias, type AvatarShaderMoodUniforms } from "./glsl";

export type AvatarShaderLighting = {
	keyDirection: Vector3;
	ambientSky: Color;
	ambientGround: Color;
	pulse: number;
};

export type OriginalMaterialState = Pick<
	Material,
	"defines" | "onBeforeCompile"
>;

type DressedMaterial = MeshStandardMaterial | MeshBasicMaterial;

/** Where everything of a figure stands, bones too, and how much each mesh has of each of its shapes. */
export type AvatarPose = ReadonlyMap<
	Object3D,
	{ matrix: Matrix4; shapes: readonly number[] }
>;

export type AvatarShaderContext = {
	model: Object3D;
	materials: ReadonlyMap<MeshStandardMaterial, OriginalMaterialState>;
	/** The model and its props, and all their materials, lit or not: for a shader that dresses the whole. */
	roots: readonly Object3D[];
	everything: ReadonlyMap<DressedMaterial, OriginalMaterialState>;
	/** As they stood when the shading was made: at rest. */
	pose: AvatarPose;
	moodUniforms: AvatarShaderMoodUniforms;
	readLighting?: () => AvatarShaderLighting;
};

export type AvatarShaderRenderArgs = {
	renderer: WebGLRenderer;
	scene: Scene;
	camera: Camera;
	time: number;
	pulse: number;
	warmth: number;
	zoom: number;
};

export type AvatarShaderSession = {
	activate(): void;
	deactivate(): void;
	/** What takes long to make, a little at a time; to be waited for before it is first shown. */
	prepare?(): Promise<unknown>;
	render?(args: AvatarShaderRenderArgs): void;
	resize?(width: number, height: number): void;
	dispose?(): void;
};

export type AvatarShaderPlugin = AvatarShaderOption & {
	/** Dresses the model's props as well, which then belong in the scene it draws. */
	whole?: true;
	footShadow?(params: FootShadowParams): string;
	createSession(context: AvatarShaderContext): AvatarShaderSession;
};

export type AvatarShadingController = ((shading?: AvatarShaderId) => void) & {
	setMood(pulse: number, warmth: number): void;
	resolve(shading?: AvatarShaderId): AvatarShaderPlugin;
	/** Has made what the shader needs, without showing it. */
	prepare(shading: AvatarShaderId): Promise<void>;
	render(args: AvatarShaderRenderArgs): void;
	resize(width: number, height: number): void;
	dispose(): void;
	footShadow(
		params: Omit<FootShadowParams, "strength">,
		shading?: AvatarShaderId,
	): string;
};

type CompileHook = Material["onBeforeCompile"];

function preserveProgramUniforms(
	adjust?: (shader: WebGLProgramParametersWithUniforms) => void,
) {
	const uniformsByMaterial = new WeakMap<
		Material,
		WebGLProgramParametersWithUniforms["uniforms"]
	>();
	const hooks = new WeakMap<CompileHook, CompileHook>();
	return (compile: CompileHook) => {
		const existing = hooks.get(compile);
		if (existing) return existing;

		const wrapped: CompileHook = function (this: Material, shader, renderer) {
			compile.call(this, shader, renderer);
			adjust?.(shader);
			// Three caches programs by variant but stores one uniforms table per
			// material. Keep uniforms needed when an older variant renders again.
			const uniforms = uniformsByMaterial.get(this);
			if (uniforms) {
				Object.assign(uniforms, shader.uniforms);
				shader.uniforms = uniforms;
			} else {
				uniformsByMaterial.set(this, shader.uniforms);
			}
		};
		// Three's default customProgramCacheKey uses onBeforeCompile.toString().
		wrapped.toString = () => compile.toString() + (adjust?.toString() ?? "");
		hooks.set(compile, wrapped);
		return wrapped;
	};
}

/**
 * The palest colour of each painted face material (base colour times its vertex colours), as
 * the `AVATAR_FACE_PALE` define. The stylized passes use it with the material's emissive to keep
 * the blush as faint against the skin as the GLB's own material shows it (`SHARED_LIGHTING_GLSL`).
 */
function markFacePale(model: Object3D) {
	const pale = new Map<MeshStandardMaterial, [number, number, number]>();
	model.traverse((mesh) => {
		if (!(mesh instanceof Mesh) || Array.isArray(mesh.material)) return;
		const material = mesh.material;
		const colors = mesh.geometry.getAttribute("color");
		if (
			!(material instanceof MeshStandardMaterial) ||
			!material.vertexColors ||
			!colors ||
			classifyAvatarMaterial(material.name) !== "maid-skin"
		)
			return;
		const top = pale.get(material) ?? [0, 0, 0];
		for (let i = 0; i < colors.count; i++) {
			top[0] = Math.max(top[0], colors.getX(i));
			top[1] = Math.max(top[1], colors.getY(i));
			top[2] = Math.max(top[2], colors.getZ(i));
		}
		pale.set(material, top);
	});
	for (const [material, [r, g, b]] of pale) {
		const { color } = material;
		const channel = (v: number) => Math.max(v, 1e-3).toFixed(4);
		material.defines = {
			...material.defines,
			AVATAR_FACE_PALE: `vec3(${channel(r * color.r)}, ${channel(g * color.g)}, ${channel(b * color.b)})`,
		};
	}
}

/** Orchestrates runtime switching across registered GLB avatar shader plugins. */
export function createAvatarShading(
	model: Object3D,
	plugins: readonly AvatarShaderPlugin[],
	readLighting?: () => AvatarShaderLighting,
	/** What stands with the model in its scene and belongs to it. */
	props: readonly Object3D[] = [],
): AvatarShadingController {
	const moodUniforms: AvatarShaderMoodUniforms = {
		uAvatarPulse: { value: 0 },
		uAvatarWarmth: { value: 0 },
	};
	const materials = new Map<MeshStandardMaterial, OriginalMaterialState>();
	const everything = new Map<DressedMaterial, OriginalMaterialState>();
	const roots = [model, ...props];
	const pose = new Map<Object3D, { matrix: Matrix4; shapes: number[] }>();
	markFacePale(model);
	for (const root of roots) {
		root.updateWorldMatrix(true, true);
		root.traverse((mesh) => {
			pose.set(mesh, {
				matrix: mesh.matrixWorld.clone(),
				shapes:
					mesh instanceof Mesh ? [...(mesh.morphTargetInfluences ?? [])] : [],
			});
			if (!(mesh instanceof Mesh)) return;
			for (const material of [mesh.material].flat()) {
				const lit = material instanceof MeshStandardMaterial;
				if (!lit && !(material instanceof MeshBasicMaterial)) continue;
				const original = {
					defines: material.defines,
					onBeforeCompile: material.onBeforeCompile,
				};
				everything.set(material, original);
				if (lit && root === model) materials.set(material, original);
			}
		});
	}

	const byId = new Map(plugins.map((plugin) => [plugin.id, plugin]));
	const fallback = byId.get(DEFAULT_AVATAR_SHADER_ID) ?? plugins[0];
	if (!fallback) {
		throw new Error("At least one avatar shader plugin must be registered");
	}
	const resolve = (shading?: AvatarShaderId): AvatarShaderPlugin =>
		(shading ? byId.get(shading) : undefined) ?? fallback;

	const context: AvatarShaderContext = {
		model,
		materials,
		roots,
		everything,
		pose,
		moodUniforms,
		readLighting,
	};
	const sessions = new Map<AvatarShaderId, AvatarShaderSession>();
	const sessionOf = (plugin: AvatarShaderPlugin): AvatarShaderSession => {
		let session = sessions.get(plugin.id);
		if (!session) {
			session = plugin.createSession(context);
			sessions.set(plugin.id, session);
		}
		return session;
	};

	let currentId: AvatarShaderId = fallback.id;
	const setShading = ((shading?: AvatarShaderId) => {
		const target = resolve(shading);
		if (currentId === target.id) return;
		sessions.get(currentId)?.deactivate();
		currentId = target.id;
		sessionOf(target).activate();
	}) as AvatarShadingController;

	setShading.setMood = (pulse: number, warmth: number) => {
		moodUniforms.uAvatarPulse.value = pulse;
		moodUniforms.uAvatarWarmth.value = warmth;
	};
	setShading.resolve = resolve;
	setShading.prepare = async (shading) => {
		await sessionOf(resolve(shading)).prepare?.();
	};
	const cacheUniforms = preserveProgramUniforms();
	const cacheFaceUniforms = preserveProgramUniforms(injectMaidCheekBias);
	const surfaces = [...everything.keys()].map((material) => ({
		material,
		wrap:
			classifyAvatarMaterial(material.name) === "maid-skin"
				? cacheFaceUniforms
				: cacheUniforms,
	}));
	const compileHooks = new Map<Material, CompileHook>();
	setShading.render = (args: AvatarShaderRenderArgs) => {
		for (const { material, wrap } of surfaces) {
			const compile = material.onBeforeCompile;
			compileHooks.set(material, compile);
			material.onBeforeCompile = wrap(compile);
		}
		try {
			const active = sessions.get(currentId);
			if (active?.render) active.render(args);
			else args.renderer.render(args.scene, args.camera);
		} finally {
			for (const [material, compile] of compileHooks) {
				material.onBeforeCompile = compile;
			}
			compileHooks.clear();
		}
	};
	setShading.resize = (width: number, height: number) => {
		for (const session of sessions.values()) session.resize?.(width, height);
	};
	setShading.dispose = () => {
		for (const session of sessions.values()) session.dispose?.();
		sessions.clear();
	};
	setShading.footShadow = (params, shading) => {
		const plugin = resolve(shading);
		const backdropScale = params.backdropScale ?? 1;
		if (backdropScale <= 0.02 && plugin.id !== "hologram") return "none";
		const full: FootShadowParams = {
			...params,
			strength: footShadowStrength(params.bgColor) * backdropScale,
		};
		return plugin.footShadow
			? plugin.footShadow(full)
			: buildDefaultFootShadow(full);
	};
	return setShading;
}
