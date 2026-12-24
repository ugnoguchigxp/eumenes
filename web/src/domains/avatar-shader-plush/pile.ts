import {
	BufferGeometry,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	MeshStandardMaterial,
	SkinnedMesh,
	type Camera,
	type Object3D,
	type WebGLProgramParametersWithUniforms,
	type WebGLRenderer,
} from "three";
import {
	disposeLayerGeometry,
	smoothVertexNormals,
} from "../avatar-shader-core";

/** Most shells drawn on a close-up. Fewer are drawn as the pile shrinks on screen. */
export const PLUSH_PILE_MAX_SHELLS = 9;

/** Pile length in metres on the avatar, which is the scale of a toy's boa fabric on a person-sized body. */
const PILE_LENGTH = 0.0046;

export type PlushPileUniforms = {
	uPileLength: { value: number };
	uPileShells: { value: number };
};

export function createPlushPileUniforms(): PlushPileUniforms {
	return {
		uPileLength: { value: PILE_LENGTH },
		uPileShells: { value: PLUSH_PILE_MAX_SHELLS },
	};
}

// Only textiles on the two bundled GLBs. Leave the hair's existing felt
// shading, facial features, trim and jewellery untouched.
export const plushFabric =
	/^(Dress • midnight blue|Apron • |Sash • champagne|Bow • blue spruce|Ivory • |Velvet • |Stockings • |Satin • |navy|cream|pearl|Ruffle • |Bow • peacock|Sash • (ecru|warm underside)|milk_Cotton$|marine$|shade$|tights$|紺のウール|linen|cotton$|青緑のシルク|Ink blue  \|  collar|\d+[a-z]?  \|  (?:Navy wool|Ivory poplin|Pressed wool|Pocket flaps|Waistcoat|Wool trousers|Socks|Collar and double cuffs|Petrol silk))/;

// Thin or smooth textiles get a shorter nap than the dress and suit.
const shortPile =
	/^(Stockings • |Satin • |Bow • blue spruce|tights$|Bow • peacock|Sash • |青緑のシルク|linen|cotton$|Ink blue  \|  collar|\d+[a-z]?  \|  (?:Socks|Collar and double cuffs|Ivory poplin|Petrol silk))/;

export function plushPileScale(materialName: string): number {
	return shortPile.test(materialName) ? 0.5 : 1;
}

/**
 * Turns a cloth surface program into one shell of its pile: the vertex moves out
 * along the smoothed normal by its shell's share of the pile length, and sags a little
 * toward the tip.
 */
export function injectPileShell(
	shader: WebGLProgramParametersWithUniforms,
	uniforms: PlushPileUniforms,
): void {
	Object.assign(shader.uniforms, uniforms);
	shader.vertexShader =
		/* glsl */ `
attribute vec3 aPileNormal;
attribute float aPileShell;
uniform float uPileLength;
uniform float uPileShells;
varying float vPileShell;
` +
		shader.vertexShader.replace(
			"#include <begin_vertex>",
			/* glsl */ `#include <begin_vertex>
			vPileShell = (aPileShell + 1.0) / uPileShells;
			float pileReach = uPileLength * float(PLUSH_PILE_SCALE) * vPileShell;
			transformed += aPileNormal * pileReach;
			transformed.y -= 0.30 * pileReach * vPileShell;`,
		);
	shader.fragmentShader = "varying float vPileShell;\n" + shader.fragmentShader;
}

type ClothMesh = SkinnedMesh<BufferGeometry, MeshStandardMaterial>;

export type PlushPile = {
	layers: SkinnedMesh[];
	/** One pile material per cloth material, for the session to configure like its surface. */
	materials: ReadonlyMap<MeshStandardMaterial, MeshStandardMaterial>;
	/** Draws as many shells as the pile is pixels tall at the current framing. */
	fit(renderer: WebGLRenderer, camera: Camera): void;
};

/** Adds hidden pile shells over every textile mesh. They share the cloth's vertices, skeleton and morphs. */
export function addPlushPile(
	model: Object3D,
	uniforms: PlushPileUniforms,
): PlushPile {
	const cloth: ClothMesh[] = [];
	model.traverse((mesh) => {
		if (
			mesh instanceof SkinnedMesh &&
			mesh.material instanceof MeshStandardMaterial &&
			!(mesh.parent instanceof SkinnedMesh) &&
			mesh.geometry.attributes.normal &&
			plushFabric.test(mesh.material.name)
		)
			cloth.push(mesh);
	});

	const materials = new Map<MeshStandardMaterial, MeshStandardMaterial>();
	const geometries: InstancedBufferGeometry[] = [];
	const shellIndex = new InstancedBufferAttribute(
		Float32Array.from({ length: PLUSH_PILE_MAX_SHELLS }, (_, i) => i),
		1,
	);
	const layers = cloth.map((mesh) => {
		const { geometry: source, material: surface } = mesh;
		const geometry = new InstancedBufferGeometry();
		geometry.attributes = {
			...source.attributes,
			aPileNormal: smoothVertexNormals(
				source.attributes.position!,
				source.attributes.normal!,
			),
			aPileShell: shellIndex,
		};
		geometry.index = source.index;
		geometry.morphAttributes = source.morphAttributes;
		geometry.morphTargetsRelative = source.morphTargetsRelative;
		geometry.instanceCount = PLUSH_PILE_MAX_SHELLS;
		geometries.push(geometry);

		let material = materials.get(surface);
		if (!material) {
			material = surface.clone();
			materials.set(surface, material);
			const pile = material;
			surface.addEventListener("dispose", function release() {
				surface.removeEventListener("dispose", release);
				pile.dispose();
			});
		}

		const layer = new SkinnedMesh(geometry, material);
		layer.bind(mesh.skeleton, mesh.bindMatrix);
		layer.frustumCulled = false;
		layer.castShadow = false;
		layer.receiveShadow = mesh.receiveShadow;
		layer.visible = false;
		layer.morphTargetInfluences = mesh.morphTargetInfluences;
		mesh.add(layer);
		source.addEventListener("dispose", function release() {
			source.removeEventListener("dispose", release);
			layer.removeFromParent();
			disposeLayerGeometry(geometry, "aPileNormal", "aPileShell");
		});
		return layer;
	});

	return {
		layers,
		materials,
		fit(renderer, camera) {
			const pixelsPerMm =
				0.0005 *
				(camera.projectionMatrix.elements[5] ?? 1) *
				renderer.domElement.height;
			const shells = Math.min(
				PLUSH_PILE_MAX_SHELLS,
				Math.max(3, Math.ceil(PILE_LENGTH * 1000 * pixelsPerMm)),
			);
			uniforms.uPileShells.value = shells;
			for (const geometry of geometries) geometry.instanceCount = shells;
		},
	};
}
