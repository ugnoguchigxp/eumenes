import {
	BufferGeometry,
	Color,
	CustomBlending,
	Float32BufferAttribute,
	InstancedMesh,
	Matrix4,
	MaxEquation,
	MeshDepthMaterial,
	MeshStandardMaterial,
	NormalBlending,
	OneFactor,
	Quaternion,
	Vector3,
	ZeroFactor,
	type IUniform,
	type Material,
	type Mesh,
	type WebGLProgramParametersWithUniforms,
} from "three";
import {
	corrosionDefaults,
	corrosionFeatures,
	corrosionWith,
	type CorrosionFeatures,
	type CorrosionValue,
	type CorrosionValues,
} from "./kinds";
import { corrosionGiven, corrosionGlsl, corrosionUniform } from "./glsl";
import { settle, shellShape } from "./settle";
import {
	shellBodyGlsl,
	shellColourGlsl,
	shellFragmentGlsl,
	shellHeadGlsl,
} from "./shell-glsl";

/** Where a corner lies on the thing in metres, before bones or morphs move it, and which way is up there. */
const vertexHead = /* glsl */ `
varying vec3 vCorrodeAt;
varying vec3 vCorrodeNormal;
varying vec3 vCorrodeUp;
varying float vCorrodeHeight;
varying vec3 vCorrodeEye;
`;
const vertexBody = /* glsl */ `
	{
		mat4 stands = modelMatrix;
		#ifdef USE_INSTANCING
			stands = stands * instanceMatrix;
		#endif
		#ifdef USE_BATCHING
			stands = stands * batchingMatrix;
		#endif
		vec3 size = vec3(length(stands[0].xyz), length(stands[1].xyz), length(stands[2].xyz));
		vCorrodeAt = position * size;
		vCorrodeNormal = normal / size;
		vCorrodeUp = vec3(stands[0].y, stands[1].y, stands[2].y) / size;
		vec3 corrodeWorld = (stands * vec4(transformed, 1.0)).xyz;
		vCorrodeHeight = corrodeWorld.y;
		vCorrodeEye = ((cameraPosition - corrodeWorld) * mat3(stands)) / size;
	}
`;
const placeGlsl = /* glsl */ `
Corrodible corrodiblePlace(float hollow) {
	vec3 looks = vCorrodeNormal;
	// Of a thing without normals, which is drawn in flat faces, the face itself says it.
	if (dot(looks, looks) < 1e-8) {
		looks = cross(dFdx(vCorrodeAt), dFdy(vCorrodeAt));
		looks *= dot(looks, vCorrodeEye) < 0.0 ? -1.0 : 1.0;
		if (dot(looks, looks) == 0.0) looks = vCorrodeUp;
	}
	return Corrodible(vCorrodeAt, normalize(looks), normalize(vCorrodeUp), vCorrodeHeight, hollow, 1.0,
		corrosionPixel(dFdx(vCorrodeAt), dFdy(vCorrodeAt)), vCorrodeEye);
}
`;
const surfaceBody = (holes: boolean) => /* glsl */ `
	float corrodeHollow = 0.0;
	#ifdef USE_AOMAP
		corrodeHollow = 1.0 - texture2D(aoMap, vAoMapUv).r;
	#endif
	Corroded corroded = corrode(corrodiblePlace(corrodeHollow), diffuseColor.rgb, metalnessFactor, roughnessFactor);
	diffuseColor.rgb = corroded.colour;
	${
		holes
			? `// By how fast it really changes from pixel to pixel: a hole's notches are steeper than its metres say.
	// The test that follows reads half as none and one and a half as whole.
	#ifdef ALPHA_TO_COVERAGE
		diffuseColor.a *= clamp(1.0 + corroded.solid / max(fwidth(corroded.solid), 1e-5), 0.0, 1.5);
	#endif`
			: ""
	}
	metalnessFactor = corroded.metal;
	roughnessFactor = corroded.rough;
	// The inside of a thing, seen through a hole or its open end, gets little of the sky.
	if (!gl_FrontFacing) {
		corroded.open *= 0.32;
		diffuseColor.rgb = 0.32 * diffuseColor.rgb + vec3(0.018, 0.011, 0.008);
		corroded.slope *= 0.4;
	}
	#include <alphatest_fragment>
`;
/**
 * The slope is known along the thing's own axes; how those run over the picture turns it to the
 * eye's, whatever bones, instances or a normal map have done to the normal.
 */
const bend = (slope: string, along: string) => /* glsl */ `
	{
		vec3 sx = dFdx(-vViewPosition);
		vec3 sy = dFdy(-vViewPosition);
		vec3 r1 = cross(sy, normal);
		vec3 r2 = cross(normal, sx);
		float det = dot(sx, r1) * faceDirection;
		vec3 bent = dot(${slope}, dFdx(${along})) * r1 + dot(${slope}, dFdy(${along})) * r2;
		normal = normalize(abs(det) * normal - sign(det) * bent);
	}
`;
/** What little light reaches a place, of each kind. */
const dim = (open: string) => /* glsl */ `
	reflectedLight.indirectDiffuse *= ${open};
	reflectedLight.indirectSpecular *= ${open};
	reflectedLight.directDiffuse *= 0.4 + 0.6 * ${open};
	reflectedLight.directSpecular *= ${open};
`;
/** A shell whose root is where the plate has gone has gone with it. Its own y runs out of the plate. */
const rootBody = /* glsl */ `
	{
		vec3 size = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
		transformed *= corrosionSolid(Corrodible(
			instanceMatrix[3].xyz * size,
			normalize(instanceMatrix[1].xyz * size),
			normalize(vec3(modelMatrix[0].y, modelMatrix[1].y, modelMatrix[2].y) / size),
			(modelMatrix * instanceMatrix[3]).y, 0.0, 1.0, 1.0, vec3(0.0)));
	}
`;

/** Puts code before or after one of three.js's own pieces; a piece that is gone is an error, not a clean ship. */
function pieced(
	shader: string,
	pieces: Record<string, (piece: string) => string>,
) {
	let out = shader;
	for (const [name, put] of Object.entries(pieces)) {
		const piece = `#include <${name}>`;
		if (!out.includes(piece)) throw new Error(`three.js has no ${piece}`);
		out = out.replace(piece, () => put(piece));
	}
	return out;
}

/**
 * Corrosion on three.js's standard and physical materials: their lights, shadows, reflections, fog,
 * maps, bones and instances go on as before. `apply` puts it on a material; `depth` is for the
 * `customDepthMaterial` of a mesh with holes, so that light falls through them. `set` takes hold at
 * the next picture; `turn` changes the shader itself, which a graphics card takes some time to make
 * the first time: fade a feature out by its amount, then turn it off.
 */
export function createCorrosion(
	options: {
		features?: Partial<CorrosionFeatures>;
		values?: Partial<CorrosionValues>;
	} = {},
) {
	const values = { ...corrosionDefaults, ...options.values };
	const features = { ...corrosionWith(), ...options.features };
	const uniforms: Record<string, IUniform> = {};
	const write = (name: CorrosionValue) => {
		const given = corrosionGiven(values[name]);
		(uniforms[corrosionUniform(name)] ??= { value: null }).value =
			typeof given === "number" ? given : new Vector3(...given);
	};
	for (const name of Object.keys(values) as CorrosionValue[]) write(name);
	const key = () => corrosionFeatures.filter((name) => features[name]).join();

	/** The materials it is on, and what each was before. */
	const worn = new Map<
		Material,
		Pick<
			Material,
			| "alphaTest"
			| "alphaToCoverage"
			| "blending"
			| "onBeforeCompile"
			| "customProgramCacheKey"
		>
	>();
	function refresh(material: Material) {
		const before = worn.get(material)!;
		material.alphaTest = features.corrosionHoles
			? Math.max(before.alphaTest, 0.5)
			: before.alphaTest;
		material.alphaToCoverage =
			features.corrosionHoles || before.alphaToCoverage;
		material.blending = before.blending;
		if (
			features.corrosionHoles &&
			!material.transparent &&
			before.blending === NormalBlending
		)
			// Its share of a pixel says how many samples it takes. Written to the picture as well, it
			// would leave the page to shine through round every hole.
			Object.assign(material, {
				blending: CustomBlending,
				blendSrc: OneFactor,
				blendDst: ZeroFactor,
				blendSrcAlpha: OneFactor,
				blendDstAlpha: OneFactor,
				blendEquationAlpha: MaxEquation,
			});
		material.needsUpdate = true;
	}
	function wear(
		material: Material,
		change: (shader: WebGLProgramParametersWithUniforms) => void,
	) {
		if (worn.has(material)) return;
		const { alphaTest, alphaToCoverage, blending } = material;
		const { onBeforeCompile: before, customProgramCacheKey } = material;
		worn.set(material, {
			alphaTest,
			alphaToCoverage,
			blending,
			onBeforeCompile: before,
			customProgramCacheKey,
		});
		const keyBefore = material.customProgramCacheKey();
		material.onBeforeCompile = (shader, renderer) => {
			before.call(material, shader, renderer);
			Object.assign(shader.uniforms, uniforms);
			shader.vertexShader = pieced(shader.vertexShader, {
				common: (piece) => piece + vertexHead,
				project_vertex: (piece) => piece + vertexBody,
			});
			change(shader);
		};
		material.customProgramCacheKey = () => `${keyBefore}corrosion:${key()}`;
		refresh(material);
	}
	/** The materials of what grows on it, gone where the plate is. */
	const rooted = new Set<Material>();
	function root(material: Material) {
		rooted.add(material);
		material.addEventListener("dispose", () => rooted.delete(material));
		// Only what bears on where the holes are.
		const needed = () =>
			corrosionWith(
				...(["corrosionHoles", "waterline"] as const).filter(
					(name) => features[name],
				),
			);
		material.onBeforeCompile = (shader) => {
			const holes = features.corrosionHoles;
			// Without holes too: three.js keeps these for a shader it goes back to.
			Object.assign(shader.uniforms, uniforms);
			shader.vertexShader = pieced(shader.vertexShader, {
				common: (piece) =>
					piece + shellHeadGlsl + (holes ? corrosionGlsl(needed()) : ""),
				begin_vertex: (piece) =>
					piece + shellBodyGlsl + (holes ? rootBody : ""),
			});
			if (!(material instanceof MeshStandardMaterial)) return;
			shader.fragmentShader = pieced(shader.fragmentShader, {
				common: (piece) => piece + shellFragmentGlsl,
				color_fragment: (piece) => piece + shellColourGlsl,
				normal_fragment_maps: (piece) =>
					piece + bend("shell.slope", "(vShell * vShellWide)"),
				aomap_fragment: (piece) => piece + dim("shell.open"),
			});
		};
		material.customProgramCacheKey = () =>
			`corrosion-root:${features.corrosionHoles && `holes ${features.waterline}`}`;
	}
	const code = () => vertexHead + corrosionGlsl(features) + placeGlsl;

	const depth = new MeshDepthMaterial();
	wear(depth, (shader) => {
		shader.fragmentShader = pieced(shader.fragmentShader, {
			common: (piece) => (features.corrosionHoles ? piece + code() : piece),
			alphatest_fragment: (piece) =>
				features.corrosionHoles
					? `${piece}\n\tif (corrosionSolid(corrodiblePlace(0.0)) < 0.5) discard;`
					: piece,
		});
	});

	return {
		values: values as Readonly<CorrosionValues>,
		features: features as Readonly<CorrosionFeatures>,
		depth,
		apply(material: MeshStandardMaterial) {
			wear(material, (shader) => {
				shader.fragmentShader = pieced(shader.fragmentShader, {
					common: (piece) => piece + code(),
					// Put off until it is known what is gone.
					alphatest_fragment: () => "",
					metalnessmap_fragment: (piece) =>
						piece + surfaceBody(features.corrosionHoles),
					normal_fragment_maps: (piece) =>
						piece + bend("corroded.slope", "vCorrodeAt"),
					aomap_fragment: (piece) => piece + dim("corroded.open"),
				});
			});
		},
		root,
		set(next: Partial<CorrosionValues>) {
			Object.assign(values, next);
			for (const name of Object.keys(next) as CorrosionValue[]) write(name);
		},
		turn(next: Partial<CorrosionFeatures>) {
			Object.assign(features, next);
			for (const material of worn.keys()) refresh(material);
			for (const material of rooted) material.needsUpdate = true;
		},
		/** Every material goes back to what it was. */
		dispose() {
			for (const [material, before] of worn)
				Object.assign(material, before, { needsUpdate: true });
			depth.dispose();
			worn.clear();
			rooted.clear();
		},
	};
}
export type Corrosion = ReturnType<typeof createCorrosion>;

function shellGeometry() {
	const { points, triangles } = shellShape();
	const geometry = new BufferGeometry();
	geometry.setAttribute(
		"position",
		new Float32BufferAttribute(points.flat(), 3),
	);
	geometry.setIndex(triangles.flat());
	geometry.computeVertexNormals();
	return geometry;
}
const UP = new Vector3(0, 1, 0);
/** The two ends of what colours they are, as amounts of light. */
const CHALK = [
	[0.25, 0.21, 0.15],
	[0.48, 0.445, 0.38],
] as const;
const SLIME = [0.13, 0.145, 0.07] as const;

/**
 * The largest barnacles on a mesh, as shapes of their own that stand out against what is behind
 * them, `most` of them at the most: one draw, and none while the feature is off. Call `update` when
 * the corrosion's values or features have changed, or the mesh has moved through the water line. The
 * mesh may be turned and scaled, but not bent by bones.
 */
export function createBarnacles(
	corrosion: Corrosion,
	mesh: Mesh,
	{ most = 1500, seed = 1 } = {},
) {
	const geometry = shellGeometry();
	const material = new MeshStandardMaterial();
	const depth = new MeshDepthMaterial();
	corrosion.root(material);
	corrosion.root(depth);
	const shells = new InstancedMesh(geometry, material, most);
	shells.customDepthMaterial = depth;
	shells.castShadow = shells.receiveShadow = true;
	shells.count = 0;
	mesh.add(shells);
	const size = new Vector3();
	const at = new Vector3();
	const [turned, spun] = [new Quaternion(), new Quaternion()];
	const wide = new Vector3();
	const colour = new Color();
	const [matrix, shrink] = [new Matrix4(), new Matrix4()];

	function update() {
		const { features, values } = corrosion;
		shells.visible = features.barnacles;
		if (!features.barnacles) return;
		mesh.updateWorldMatrix(true, false);
		const world = mesh.matrixWorld;
		size.setFromMatrixScale(world);
		const e = world.elements;
		const position = mesh.geometry.getAttribute("position");
		const index = mesh.geometry.index;
		const corners = new Float32Array((index?.count ?? position.count) * 3);
		for (let i = 0; i < corners.length / 3; i++) {
			at.fromBufferAttribute(position, index ? index.getX(i) : i).multiply(
				size,
			);
			at.toArray(corners, i * 3);
		}
		const placed = settle({
			corners,
			up: [e[1]! / size.x, e[5]! / size.y, e[9]! / size.z],
			heightAt: ([x, y, z]) =>
				(e[1]! * x) / size.x +
				(e[5]! * y) / size.y +
				(e[9]! * z) / size.z +
				e[13]!,
			features,
			values,
			most,
			seed,
		});
		shrink.makeScale(1 / size.x, 1 / size.y, 1 / size.z);
		const wet = features.marineSurface ? values.wetness : 0;
		const algae = features.marineSurface ? values.algaeAmount : 0;
		placed.forEach((shell, i) => {
			const [first, second] = shell.own;
			turned
				.setFromUnitVectors(UP, at.set(...shell.normal))
				.multiply(spun.setFromAxisAngle(UP, shell.yaw));
			wide.set(
				shell.wide,
				// (With no height at all it would have no way to face.)
				shell.wide *
					Math.max(values.barnacleHeight, 0.01) *
					(0.75 + 0.4 * second),
				shell.wide * (0.84 + 0.16 * first),
			);
			matrix.compose(at.set(...shell.at), turned, wide).premultiply(shrink);
			shells.setMatrixAt(i, matrix);
			const light = 1 - 0.4 * wet;
			// Slime grows on them as on the plate, on some more than on others.
			const slimy = 0.75 * algae * first;
			const [r, g, b] = CHALK[0].map((low, k) => {
				const chalk = low + (CHALK[1][k]! - low) * second;
				return (chalk + (SLIME[k]! - chalk) * slimy) * light;
			}) as [number, number, number];
			shells.setColorAt(i, colour.setRGB(r, g, b));
		});
		material.roughness = 0.82 * (1 - 0.6 * wet);
		shells.count = placed.length;
		shells.instanceMatrix.needsUpdate = true;
		if (shells.instanceColor) shells.instanceColor.needsUpdate = true;
		shells.computeBoundingSphere();
	}
	update();
	return {
		mesh: shells,
		update,
		dispose() {
			shells.removeFromParent();
			shells.dispose();
			geometry.dispose();
			material.dispose();
			depth.dispose();
		},
	};
}
