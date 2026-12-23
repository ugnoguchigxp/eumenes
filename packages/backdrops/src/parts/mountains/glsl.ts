import { MASSIF } from "./erosion";
import { SITES, type Layout } from "./layout";

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/**
 * The same mountains for the shaders. `massifs(p, dx, dy)` reads them at p as finely as a step of
 * dx and dy across it asks for: height, its slope in x and z, and how far it stands above the
 * land round it. Layouts drawn by one program differ only in their cells and sites.
 */
export const rangeGlsl = ({
	meet,
	reach,
	none,
}: Pick<Layout, "meet" | "reach" | "none">) => /* glsl */ `
uniform highp sampler2DArray uMassifs;
/** Two texels a mountain: its middle, its turn over its size; mirrored, which (−1: none), how tall, its foot. */
uniform highp sampler2D uSites;
/** The first cell's corner, and metres a side of a cell. */
uniform vec3 uSiteCells;
vec4 massifs(vec2 p, vec2 dx, vec2 dy) {
	ivec2 c = ivec2(floor((p - uSiteCells.xy) / uSiteCells.z));
	vec4 r = vec4(${f(none)}, 0.0, 0.0, 0.0);
	for (int j = -${reach}; j <= ${reach}; j++)
		for (int i = -${reach}; i <= ${reach}; i++) {
			ivec2 k = c + ivec2(i, j);
			if (k.x < 0 || k.y < 0 || k.x >= ${SITES} || k.y >= ${SITES}) continue;
			vec4 b = texelFetch(uSites, ivec2(k.x * 2 + 1, k.y), 0);
			if (b.y < 0.0) continue;
			vec4 a = texelFetch(uSites, ivec2(k.x * 2, k.y), 0);
			vec2 d = p - a.xy;
			vec2 q = vec2(d.x * a.z - d.y * a.w, d.x * a.w + d.y * a.z) / ${f(MASSIF)};
			if (max(abs(q.x), abs(q.y)) >= 0.5) continue;
			vec2 turn = a.zw / ${f(MASSIF)};
			vec4 m = textureGrad(uMassifs, vec3(b.x * q.x + 0.5, q.y + 0.5, b.y),
				vec2(b.x * (dx.x * turn.x - dx.y * turn.y), dx.x * turn.y + dx.y * turn.x),
				vec2(b.x * (dy.x * turn.x - dy.y * turn.y), dy.x * turn.y + dy.y * turn.x)) * b.z;
			m.x += b.w;
			// The slope turned back to the world's axes.
			m.yz = vec2(b.x * m.y * a.z + m.z * a.w, m.z * a.z - b.x * m.y * a.w);
			float w = max(1e-3, min(${f(meet)}, min(r.x, m.x)));
			float t = clamp(0.5 + 0.5 * (m.x - r.x) / w, 0.0, 1.0);
			float lift = w * t * (1.0 - t);
			r = mix(r, m, t);
			r.x += lift;
		}
	return r;
}
`;
