import { boxVertexOf } from "../megacity/box-glsl";
import { Kind } from "./kinds";

/** How a list of things is given its shape: as it is, or by its outline (./moulds.ts) on a box or round a middle. */
export const Shape = { plain: 0, moulded: 1, turned: 2 } as const;

const declares = /* glsl */ `
#define SHAPE_PLAIN ${Shape.plain}
#define SHAPE_MOULDED ${Shape.moulded}
/** A row to a kind, a column to a corner: its height, its reach, and its normal outward and up (./moulds.ts). */
uniform highp sampler2D uMoulds;
uniform float uNight;
`;
/** Makes p and n. A corner's height in the unit shape is the column of its outline. */
const shape = /* glsl */ `
	vec3 p;
	vec3 n;
	int kind = int(aSize.w + 0.5);
#if SHAPE == SHAPE_PLAIN
	p = position * aSize.xyz;
	n = normalize(normal / aSize.xyz);
#else
	vec4 mould = texelFetch(uMoulds, ivec2(int(position.y + 0.5), kind), 0);
#if SHAPE == SHAPE_MOULDED
	// Only the side towards the street is moulded: a roof by its height, all else by its depth.
	float street = aRoad.y < 0.0 ? 1.0 : -1.0;
	float reach = kind == ${Kind.roof} ? aSize.y : aSize.z;
	p = vec3(position.x * aSize.x, mould.x * aSize.y, position.z * aSize.z);
	if (position.z * street > 0.0) p.z -= street * reach * (1.0 - mould.y);
	n = normal.z * street > 0.5 ? normalize(vec3(0.0, mould.w * reach, street * mould.z * aSize.y)) : normal;
#else
	vec2 rim = position.xz * mould.y;
	vec2 out_ = normal.xz * mould.z;
	if (kind == ${Kind.tube} || kind == ${Kind.rod}) {
		// It lies along the road.
		p = vec3((mould.x - 0.5) * aSize.x, (0.5 - rim.x) * aSize.y, rim.y * aSize.z);
		n = normalize(vec3(mould.w * aSize.y * 0.5, vec2(-out_.x, out_.y) * aSize.x));
	} else {
		p = vec3(rim.x * aSize.x, mould.x * aSize.y, rim.y * aSize.z);
		n = normalize(vec3(out_.x * aSize.y, mould.w * aSize.x * 0.5, out_.y * aSize.y));
	}
#endif
#endif
`;
/** A gas holder's lid sinks as the lamps come on: by day there is more in it than anyone needs. */
const moves = /* glsl */ `
	if (kind == ${Kind.holder}) p.y -= aBend.y * uNight;
`;
export const townVertex = boxVertexOf({ declares, shape, moves });

/** Those that light goes through throw no shadow. */
const open = [
	Kind.railing,
	Kind.gear,
	Kind.truss,
	Kind.gate,
	Kind.viaduct,
	Kind.clock,
	Kind.lantern,
	Kind.bulb,
	Kind.glasshouse,
	Kind.wheel,
];
export const townCaster = /* glsl */ `
varying vec4 vSize;
void main() {
	int kind = int(vSize.w + 0.5);
	if (${open.map((kind) => `kind == ${kind}`).join(" || ")}) discard;
	gl_FragColor = vec4(1.0);
}
`;
