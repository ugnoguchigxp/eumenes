import {
	ClampToEdgeWrapping,
	DataArrayTexture,
	DoubleSide,
	DynamicDrawUsage,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	LinearFilter,
	LinearMipmapLinearFilter,
	Mesh,
	ShaderMaterial,
	Vector2,
	Vector3,
	type Scene,
} from "three";
import type { Lit } from "../scene-layers";
import { tuftShaders } from "../shaders/tufts";
import {
	cardsInMetres,
	tuftColours,
	tuftGeometry,
	type PictureStock,
} from "./cards";
import { FAR, tuftForms, type Tuft, type TuftForm } from "./kinds";

/**
 * The tufts of the sight and of the tiles round the eye, one instanced draw a form. As with the
 * parts (./parts-layer.ts), each set is packed into numbers once and only those are copied when
 * the sets change or the eye has gone on.
 */

/** Room a mesh is made with (a meadow has many blades), and how much more than is needed when it has to grow. */
const ROOM = 4096;
const BLADES = 32768;
const SPARE = 1.5;
/** What a packed tuft holds: foot and size, then turn, layer, which colour and sway. */
const FLOATS = 8;

type Manner = {
	/** Metres from the eye between which it sinks into the floor. */
	sinking: readonly [number, number];
	bends: number;
};
/** Beyond it the floor alone wears the meadow's colour (../shaders/ground.ts). */
const GRASS = [28, 36] as const;
const NEAR_ONLY = [40, 48] as const;
const MIDDLE = [56, 66] as const;
const ALWAYS = [1e5, 2e5] as const;
const manners: Record<TuftForm, Manner> = {
	blades: { sinking: GRASS, bends: 0.22 },
	turf: { sinking: NEAR_ONLY, bends: 0.15 },
	ribbon: { sinking: MIDDLE, bends: 0.11 },
	whips: { sinking: MIDDLE, bends: 0.05 },
	pen: { sinking: MIDDLE, bends: 0.08 },
	brittle: { sinking: NEAR_ONLY, bends: 0 },
	kelp: { sinking: ALWAYS, bends: 0.012 },
	kelpFar: { sinking: ALWAYS, bends: 0.012 },
};
/** The forms that lie flat on the floor. */
const flat: ReadonlySet<TuftForm> = new Set<TuftForm>(["brittle"]);
/** Far off, another form stands for this one. */
const farForm: Partial<Record<TuftForm, TuftForm>> = { kelp: "kelpFar" };

/** One set of tufts ready to be copied into the meshes. */
export type TuftChunk = {
	count: number;
	data: Float32Array;
	forms: Uint8Array;
};

export function createTufts(scene: Scene, shared: Lit, pictures: PictureStock) {
	const { data, width, height, layers, layerOf } = pictures;
	// Each value times its cover, or the smaller copies would take in what lies where nothing is.
	const held = new Uint8Array(data.length);
	for (let i = 0; i < data.length; i += 4) {
		const cover = data[i + 3]!;
		for (let c = 0; c < 3; c++)
			held[i + c] = (data[i + c]! * cover + 127) / 255;
		held[i + 3] = cover;
	}
	const texture = new DataArrayTexture(held, width, height, layers);
	texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	texture.anisotropy = 4;
	texture.needsUpdate = true;

	const kinds = tuftForms.map((form) => {
		const manner = manners[form];
		const material = new ShaderMaterial({
			uniforms: {
				...shared,
				uPictures: { value: texture },
				uMetres: { value: cardsInMetres.has(form) ? 1 : 0 },
				uFlat: { value: flat.has(form) ? 1 : 0 },
				uSinking: { value: new Vector2(...manner.sinking) },
				uBends: { value: manner.bends },
				uColours: {
					value: tuftColours[form].map((colour) => new Vector3(...colour)),
				},
			},
			vertexShader: tuftShaders.vertex,
			fragmentShader: tuftShaders.fragment,
			side: DoubleSide,
			// The edges of the cut pictures are smoothed by the target's own samples.
			alphaToCoverage: true,
		});
		const base = tuftGeometry(form);
		const mesh = new Mesh(new InstancedBufferGeometry(), material);
		mesh.frustumCulled = false;
		// After the parts, which hide some of them, and before the floor, much of which they hide.
		mesh.renderOrder = 0.2;
		scene.add(mesh);
		return { form, base, mesh, material, room: 0 };
	});
	type Kind = (typeof kinds)[number];
	let remade = 0;
	let visible = true;

	const geometryOf = (kind: Kind) =>
		kind.mesh.geometry as InstancedBufferGeometry;

	/** Gives a form's mesh room for `need` tufts. */
	function grow(kind: Kind, need: number) {
		if (kind.room) {
			kind.mesh.geometry.dispose();
			remade++;
		}
		kind.room = Math.max(
			kind.form === "blades" ? BLADES : ROOM,
			Math.ceil(need * SPARE),
		);
		const geometry = new InstancedBufferGeometry();
		geometry.setIndex(kind.base.getIndex());
		for (const [name, attribute] of Object.entries(kind.base.attributes))
			geometry.setAttribute(name, attribute);
		for (const name of ["aAt", "aLook"])
			geometry.setAttribute(
				name,
				new InstancedBufferAttribute(
					new Float32Array(kind.room * 4),
					4,
				).setUsage(DynamicDrawUsage),
			);
		geometry.instanceCount = 0;
		kind.mesh.geometry = geometry;
	}
	// Every form has a mesh from the start, so that its program is made before the first picture.
	for (const kind of kinds) grow(kind, 0);

	function show() {
		for (const kind of kinds)
			kind.mesh.visible = visible && geometryOf(kind).instanceCount > 0;
	}
	show();

	const counts = new Int32Array(tuftForms.length);
	/** For each tuft shown, the form it is drawn as; -1: too far off to be drawn. */
	let chosen = new Int8Array(4096);
	const far = tuftForms.map((form, i) => {
		const other = farForm[form];
		return other ? tuftForms.indexOf(other) : i;
	});

	return {
		pack(tufts: readonly Tuft[]): TuftChunk {
			const count = tufts.length;
			const packed = new Float32Array(count * FLOATS);
			const forms = new Uint8Array(count);
			tufts.forEach((tuft, i) => {
				const looks = layerOf[tuft.form];
				const [x, y, z] = tuft.at;
				const at = i * FLOATS;
				packed[at] = x;
				packed[at + 1] = y;
				packed[at + 2] = z;
				packed[at + 3] = tuft.size;
				packed[at + 4] = tuft.yaw;
				packed[at + 5] = looks[tuft.look % looks.length]!;
				packed[at + 6] = tuft.tint;
				// Where it is in its sway comes from where it stands.
				packed[at + 7] = (x * 1.7 + z * 2.3) % (Math.PI * 2);
				forms[i] = tuftForms.indexOf(tuft.form);
			});
			return { count, data: packed, forms };
		},
		/**
		 * Fills the meshes with the tufts of `chunks` as they are seen from `eye`, which may go
		 * `slack` metres on before they are filled again.
		 */
		fill(
			chunks: readonly TuftChunk[],
			eye: { x: number; y: number; z: number },
			slack: number,
		) {
			const total = chunks.reduce((sum, chunk) => sum + chunk.count, 0);
			if (total > chosen.length) chosen = new Int8Array(total * 2);
			const reach = tuftForms.map(
				(form) => (manners[form].sinking[1] + slack) ** 2,
			);
			counts.fill(0);
			let n = 0;
			for (const { count, data: from, forms } of chunks)
				for (let i = 0; i < count; i++, n++) {
					const x = from[i * FLOATS]! - eye.x;
					const y = from[i * FLOATS + 1]! - eye.y;
					const z = from[i * FLOATS + 2]! - eye.z;
					const away = x * x + y * y + z * z;
					let form: number = forms[i]!;
					if (away > FAR * FAR) form = far[form]!;
					if (away > reach[form]!) {
						chosen[n] = -1;
						continue;
					}
					chosen[n] = form;
					counts[form]!++;
				}
			kinds.forEach((kind, form) => {
				const need = counts[form]!;
				if (need > kind.room) grow(kind, need);
				geometryOf(kind).instanceCount = need;
			});
			const next = new Int32Array(tuftForms.length);
			n = 0;
			for (const { count, data: from } of chunks)
				for (let i = 0; i < count; i++, n++) {
					const form = chosen[n]!;
					if (form < 0) continue;
					const { geometry } = kinds[form]!.mesh;
					const at = geometry.getAttribute("aAt").array as Float32Array;
					const look = geometry.getAttribute("aLook").array as Float32Array;
					const slot = next[form]!++ * 4;
					const start = i * FLOATS;
					for (let k = 0; k < 4; k++) {
						at[slot + k] = from[start + k]!;
						look[slot + k] = from[start + 4 + k]!;
					}
				}
			for (const kind of kinds) {
				const instances = geometryOf(kind).instanceCount;
				for (const name of ["aAt", "aLook"]) {
					const buffer = kind.mesh.geometry.getAttribute(
						name,
					) as InstancedBufferAttribute;
					buffer.clearUpdateRanges();
					if (!instances) continue;
					buffer.addUpdateRange(0, instances * 4);
					buffer.needsUpdate = true;
				}
			}
			show();
		},
		set visible(on: boolean) {
			if (on === visible) return;
			visible = on;
			show();
		},
		/** Tufts drawn, their triangles, and meshes made anew. */
		get counts() {
			let tufts = 0;
			let triangles = 0;
			for (const kind of kinds) {
				const instances = geometryOf(kind).instanceCount;
				const faces =
					(kind.base.getIndex()?.count ??
						kind.base.getAttribute("position").count) / 3;
				tufts += instances;
				triangles += faces * instances;
			}
			return { tufts, triangles, remade };
		},
		dispose() {
			for (const kind of kinds) {
				scene.remove(kind.mesh);
				kind.mesh.geometry.dispose();
				kind.material.dispose();
				kind.base.dispose();
			}
			texture.dispose();
		},
	};
}
export type Tufts = ReturnType<typeof createTufts>;
