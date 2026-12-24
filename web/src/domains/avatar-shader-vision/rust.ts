import { corrosionWith } from "@eumenes/backdrops/parts/corrosion/kinds";
import { createCorrosion } from "@eumenes/backdrops/parts/corrosion/three";
import {
	MeshStandardMaterial,
	type Material,
	type WebGLProgramParametersWithUniforms,
} from "three";
import {
	avatarPartDefine,
	classifyAvatarMaterial,
	type AvatarShaderPlugin,
} from "../avatar-shader-core";

const features = corrosionWith("paintPeeling", "streaks");
/** Paler than on a wreck: the studio's grade, which comes after, makes it redder and darker. */
const colours = {
	rustColorDeep: [0.29, 0.18, 0.135],
	rustColorBright: [0.62, 0.4, 0.26],
} as const;
/** The skin keeps most of its paint, or nobody would know the face; patterns as large as goes with a figure. */
const kinds = {
	skin: {
		...colours,
		globalScale: 0.11,
		weatheringAmount: 0.6,
		rustAmount: 0.42,
		streakIntensity: 0.5,
	},
	rest: {
		...colours,
		globalScale: 0.3,
		weatheringAmount: 1,
		rustAmount: 0.6,
		streakIntensity: 0.9,
	},
};

/** Where a thing has rusted it no longer shines of itself, nor has it a lacquer or a nap. */
function dull(shader: WebGLProgramParametersWithUniforms) {
	shader.fragmentShader = shader.fragmentShader
		.replace(
			"#include <metalnessmap_fragment>",
			"vec3 sound = diffuseColor.rgb;\n\t#include <metalnessmap_fragment>",
		)
		.replace(
			"#include <emissivemap_fragment>",
			`#include <emissivemap_fragment>
	float whole = 1.0 - smoothstep(0.02, 0.16, distance(corroded.colour, sound));
	totalEmissiveRadiance *= whole;`,
		)
		.replace(
			"#include <lights_physical_fragment>",
			`#include <lights_physical_fragment>
	#ifdef USE_CLEARCOAT
		material.clearcoat *= whole;
	#endif
	#ifdef USE_SHEEN
		material.sheenColor *= whole;
	#endif`,
		);
}
/** After what the material's own light asks for (`compile`), which goes on as before. */
function dulled(compile: Material["onBeforeCompile"]) {
	const both: Material["onBeforeCompile"] = function (
		this: Material,
		shader,
		renderer,
	) {
		compile.call(this, shader, renderer);
		dull(shader);
	};
	// three.js tells programs apart by the text of what changes them.
	both.toString = () => compile.toString() + dull.toString();
	return both;
}

/**
 * The figure and its props as painted iron gone to rust, in the light they always have: the same
 * corrosion as the backdrops' (@eumenes/backdrops/parts/corrosion), on the body as it was modelled, so
 * that nothing slides when it moves. Eyes and mouth, and what is drawn without light, stay as they are.
 */
export const createRustSession: AvatarShaderPlugin["createSession"] = ({
	everything,
}) => {
	let worn: ReturnType<typeof createCorrosion>[] = [];
	function clean() {
		for (const corrosion of worn) corrosion.dispose();
		worn = [];
		for (const [material, original] of everything) {
			material.defines = original.defines;
			material.onBeforeCompile = original.onBeforeCompile;
			material.needsUpdate = true;
		}
	}
	return {
		activate() {
			// Whatever the shading before this one has left on them.
			clean();
			const [skin, rest] = [kinds.skin, kinds.rest].map((values) =>
				createCorrosion({ features, values }),
			);
			worn = [skin!, rest!];
			for (const [material, original] of everything) {
				if (!(material instanceof MeshStandardMaterial)) continue;
				const part = classifyAvatarMaterial(material.name);
				if (part === "eye" || part === "skin-accent") continue;
				material.defines = {
					...original.defines,
					...(part && { [avatarPartDefine(part)]: 1 }),
				};
				material.onBeforeCompile = dulled(original.onBeforeCompile);
				(part === "skin" || part === "maid-skin" ? skin! : rest!).apply(
					material,
				);
			}
		},
		deactivate: clean,
		dispose() {
			// Otherwise they are another shading's by now.
			if (worn.length) clean();
		},
	};
};
