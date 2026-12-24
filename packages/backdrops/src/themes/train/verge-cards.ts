import {
	DataArrayTexture,
	DoubleSide,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	LinearFilter,
	LinearMipmapLinearFilter,
	Mesh,
	PlaneGeometry,
	RGBAFormat,
	ShaderMaterial,
	Sphere,
	Vector3,
	Vector4,
	type IUniform,
} from "three";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import { common } from "../../parts/climate/glsl";
import { createGrassAtlas } from "../../parts/grass/atlas";
import { grassOf, meadowOf } from "../../parts/grass/season";
import { shadowGlsl } from "../../parts/sun-shadows";
import { plantPicture } from "../../parts/undergrowth/atlas";
import { plantAt, plantKinds } from "../../parts/undergrowth/kinds";
import { CHUNK } from "./route";
import { trainShadowMap } from "./shadows";
import { CARD, VERGE } from "./verge";

/** The grass's pictures this window shows (../../parts/grass/atlas.ts), and then the plants', as `Leaf` in ./verge.ts has them. */
const grasses = [0, 2, 3, 6, 7];
const STUBBLE = 4;
const plants = ["fern", "sasa", "shrub"] as const;
/** Picture elements to a side of one: a metre is at most 40 of the window's own. */
const SIDE = 128;

/** All the pictures, one over the other, each colour times its cover. */
function pictures() {
	const grass = createGrassAtlas({ fine: SIDE / 256, layers: grasses });
	const each = SIDE * SIDE * 4;
	const data = new Uint8Array(each * (grasses.length + plants.length));
	data.set(grass.image.data as Uint8Array);
	grass.dispose();
	const sheet = plantPicture();
	const from = sheet.image as HTMLCanvasElement;
	const canvas = document.createElement("canvas");
	canvas.width = SIDE;
	canvas.height = SIDE;
	const pen = canvas.getContext("2d", { willReadFrequently: true })!;
	pen.imageSmoothingQuality = "high";
	plants.forEach((name, i) => {
		const [left, right, bottom, top] = plantKinds[name].spot;
		const { width, height } = from;
		pen.clearRect(0, 0, SIDE, SIDE);
		pen.drawImage(
			from,
			left * width,
			(1 - top) * height,
			(right - left) * width,
			(top - bottom) * height,
			0,
			0,
			SIDE,
			SIDE,
		);
		const own = pen.getImageData(0, 0, SIDE, SIDE).data;
		for (let y = 0; y < SIDE; y++)
			for (let x = 0; x < SIDE; x++) {
				const a = (y * SIDE + x) * 4;
				const b = each * (grasses.length + i) + ((SIDE - 1 - y) * SIDE + x) * 4;
				const cover = own[a + 3]!;
				for (let k = 0; k < 3; k++)
					data[b + k] = (own[a + k]! * cover) / 255 + 0.5;
				data[b + 3] = cover;
			}
	});
	sheet.dispose();
	const texture = new DataArrayTexture(
		data,
		SIDE,
		SIDE,
		grasses.length + plants.length,
	);
	texture.format = RGBAFormat;
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	texture.anisotropy = 4;
	texture.needsUpdate = true;
	return texture;
}

const vertexShader = /* glsl */ `
attribute vec4 aAt;
attribute vec4 aCard;
attribute float aShade;
/** The grass's height, the silver grass's, how much of it is stubble; and each plant's of the summer's. */
uniform vec3 uTall;
uniform vec3 uPlantTall;
uniform float uCover;
uniform float uClock;
uniform float uTravel;
varying vec3 vWorld;
varying vec3 vUv;
varying vec2 vUp;
void main() {
	float leaf = floor(aCard.z + 0.5);
	bool plant = leaf >= ${(grasses.length - 1).toFixed(1)};
	float own = fract(aShade * 71.3 + aAt.x * 0.37);
	vec3 world = (modelMatrix * vec4(aAt.xyz, 1.0)).xyz;
	float high = aCard.y;
	if (plant) {
		int kind = int(leaf) - ${grasses.length - 1};
		high *= uPlantTall[kind];
		leaf += 1.0;
	} else {
		high *= leaf == 2.0 ? uTall.y : uTall.x;
		if (own < uTall.z) leaf = ${STUBBLE.toFixed(1)};
	}
	// Snow lies on it and presses it down; and where it ends it grows out of the ground, so that none is seen to come.
	high *= (1.0 - 0.55 * uCover) * (1.0 - smoothstep(${(VERGE[1] - 11).toFixed(1)}, ${(VERGE[1] - 1).toFixed(1)}, -world.z + 3.0 * own));
	float lean = aCard.w;
	float c = cos(aAt.w);
	float s = sin(aAt.w);
	float up = position.y * high;
	float out_ = up * sin(lean) + 0.03 * sin(uClock * 1.6 + (world.x + uTravel) * 0.5 + world.z * 0.4) * up;
	vec2 flat_ = vec2(position.x * aCard.x, out_);
	world += vec3(flat_.x * c - flat_.y * s, up * cos(lean), flat_.x * s + flat_.y * c);
	vWorld = world;
	vUv = vec3(position.x + 0.5, position.y, leaf);
	vUp = vec2(position.y, aShade);
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;
const fragmentShader = /* glsl */ `
precision highp sampler2DArray;
${common}
${shadowGlsl(trainShadowMap, 5)}
uniform sampler2DArray uLeaves;
uniform vec3 uGreen;
uniform vec3 uStraw;
uniform vec4 uDead;
uniform vec4 uPlume;
uniform float uDry;
/** How withered each plant is. */
uniform vec3 uWithered;
varying vec3 vWorld;
varying vec3 vUv;
varying vec2 vUp;
void main() {
	vec4 leaf = texture(uLeaves, vUv);
	float cover = leaf.a;
	vec3 own = leaf.rgb / max(leaf.a, 0.05);
	vec3 colour;
	if (vUv.z > ${(grasses.length - 0.5).toFixed(1)}) {
		float withered = uWithered[int(vUv.z + 0.5) - ${grasses.length}];
		colour = mix(own, vec3(0.42, 0.34, 0.24) * (0.55 + 0.9 * dot(own, vec3(0.3, 0.6, 0.1))), 0.9 * withered);
		colour = mix(colour, vec3(dot(colour, vec3(0.3, 0.6, 0.1))) * vec3(0.94, 1.0, 0.8), 0.3) * (0.4 + 0.42 * vUp.x);
	} else {
		// (Plumes and flowers are marked by blue; out of season they are not there.)
		float head = step(0.45, own.b);
		cover *= mix(1.0, uPlume.a * step(own.b, 0.8), head);
		vec3 blade = mix(uGreen, uStraw, clamp(uDry * (0.75 + 0.5 * vUp.x), 0.0, 1.0));
		blade = mix(blade, uDead.rgb, uDead.a * smoothstep(0.62, 0.8, own.g));
		colour = mix(blade, uPlume.rgb, head) * (0.42 + 0.95 * own.r) * (0.7 + 0.42 * vUp.x);
	}
	float alpha = clamp((cover - 0.4) / max(fwidth(cover), 0.1) + 0.5, 0.0, 1.0);
	if (alpha < 0.05) discard;
	colour *= vUp.y;
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	float shade = shadowAt(vWorld, vec3(0.0, 1.0, 0.0)) * uShadowStrength;
	float through = 0.25 * pow(max(dot(-view, uSunDir), 0.0), 2.0);
	vec3 light = mix(uGroundAmbient, uSkyAmbient, 0.8) * mix(1.0, 0.76, shade)
		+ uSunColour * uSunStrength * (1.0 - 0.92 * shade) * (0.3 + 0.62 * max(uSunDir.y, 0.0) + through);
	colour = weathered(colour * light, vec3(0.0, 0.8, 0.0), view, light, 0.4 + 0.4 * vUp.x);
	gl_FragColor = vec4(fogged(colour, dist, view), alpha);
}
`;

/** Draws ./verge.ts's cards, in the season's colours. */
export function createVerge(shared: Record<string, IUniform>) {
	const uniforms = {
		uLeaves: { value: pictures() },
		uTall: { value: new Vector3() },
		uPlantTall: { value: new Vector3() },
		uGreen: { value: new Vector3() },
		uStraw: { value: new Vector3() },
		uDead: { value: new Vector4() },
		uPlume: { value: new Vector4() },
		uDry: { value: 0 },
		uWithered: { value: new Vector3() },
		uTravel: { value: 0 },
	};
	const card = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
	const material = new ShaderMaterial({
		uniforms: { ...shared, ...uniforms },
		vertexShader,
		fragmentShader,
		side: DoubleSide,
		alphaToCoverage: true,
	});
	return {
		/** A mesh of these cards, its geometry the caller's to give back; null for none. */
		place(cards: Float32Array) {
			if (!cards.length) return null;
			const geometry = new InstancedBufferGeometry();
			geometry.setIndex(card.index);
			geometry.setAttribute("position", card.getAttribute("position").clone());
			const buffer = new InstancedInterleavedBuffer(cards, CARD);
			const set = (name: string, size: number, from: number) =>
				geometry.setAttribute(
					name,
					new InterleavedBufferAttribute(buffer, size, from),
				);
			set("aAt", 4, 0);
			set("aCard", 4, 4);
			set("aShade", 1, 8);
			geometry.instanceCount = cards.length / CARD;
			const deep = (VERGE[0] + VERGE[1]) / 2;
			geometry.boundingSphere = new Sphere(
				new Vector3(CHUNK / 2, 8, -deep),
				58,
			);
			return new Mesh(geometry, material);
		},
		/** Before each picture: the season's height and colours. */
		update({ season }: Atmosphere, distance: number) {
			const grown = grassOf(season);
			const look = meadowOf(season);
			uniforms.uTall.value.set(
				Math.max(0.2, grown.height * 1.05 + 0.14),
				look.reed * 1.35,
				grown.stubble,
			);
			uniforms.uGreen.value.set(...look.green);
			uniforms.uStraw.value.set(...look.straw);
			uniforms.uDead.value.set(...look.dead, look.deadShare);
			uniforms.uPlume.value.set(...look.plume, look.plumes);
			uniforms.uDry.value = grown.dry;
			const now = plants.map((name) => plantAt(name, season));
			uniforms.uPlantTall.value.fromArray(now.map((plant) => plant.height));
			uniforms.uWithered.value.fromArray(now.map((plant) => plant.withered));
			uniforms.uTravel.value = distance % 1e4;
		},
		dispose() {
			uniforms.uLeaves.value.dispose();
			card.dispose();
			material.dispose();
		},
	};
}
