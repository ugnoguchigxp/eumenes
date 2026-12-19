import {
	Mesh,
	MeshStandardMaterial,
	type Camera,
	type Color,
	type Material,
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

export type AvatarShaderContext = {
	model: Object3D;
	materials: ReadonlyMap<MeshStandardMaterial, OriginalMaterialState>;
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
	render?(args: AvatarShaderRenderArgs): void;
	resize?(width: number, height: number): void;
	dispose?(): void;
};

export type AvatarShaderPlugin = AvatarShaderOption & {
	footShadow?(params: FootShadowParams): string;
	createSession(context: AvatarShaderContext): AvatarShaderSession;
};

export type AvatarShadingController = ((shading?: AvatarShaderId) => void) & {
	setMood(pulse: number, warmth: number): void;
	resolve(shading?: AvatarShaderId): AvatarShaderPlugin;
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

/** Orchestrates runtime switching across registered GLB avatar shader plugins. */
export function createAvatarShading(
	model: Object3D,
	plugins: readonly AvatarShaderPlugin[],
	readLighting?: () => AvatarShaderLighting,
): AvatarShadingController {
	const moodUniforms: AvatarShaderMoodUniforms = {
		uAvatarPulse: { value: 0 },
		uAvatarWarmth: { value: 0 },
	};
	const materials = new Map<MeshStandardMaterial, OriginalMaterialState>();
	model.traverse((mesh) => {
		if (!(mesh instanceof Mesh)) return;
		for (const material of [mesh.material].flat())
			if (material instanceof MeshStandardMaterial)
				materials.set(material, {
					defines: material.defines,
					onBeforeCompile: material.onBeforeCompile,
				});
	});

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
	const cacheUniforms = preserveProgramUniforms();
	const cacheFaceUniforms = preserveProgramUniforms(injectMaidCheekBias);
	const surfaces = [...materials.keys()].map((material) => ({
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
		const full: FootShadowParams = {
			...params,
			strength: footShadowStrength(params.bgColor),
		};
		return plugin.footShadow
			? plugin.footShadow(full)
			: buildDefaultFootShadow(full);
	};
	return setShading;
}
