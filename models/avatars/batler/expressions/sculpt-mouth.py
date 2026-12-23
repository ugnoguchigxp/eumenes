"""Build batler's lip slit, oral cavity and traced expressions with Blender."""
import json
import sys
from collections import defaultdict
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "source"))
from core import S, D0, GROUND, pchip, ease
from physiognomy import CX, smile

TRACE = json.loads((HERE / "lip-trace.json").read_text())
HEAD = "01  Head • continuous face"
SEAM = "01  Cupid’s bow • smile"
OPEN = "ParamMouthOpenY"
SPREAD = "SpeechSpread"
ROUND = "SpeechRound"
SMILE = "Mouth form"
SURPRISE = "SoftSurprise"
STRENGTH = {OPEN: 0.89, SPREAD: 0.87, ROUND: 0.83, SMILE: 0.50, SURPRISE: 0.80}
MOUTH_RADIUS = 14.55  # Existing face's commissures in drawing coordinates.


def seam_row(x):
    u = min(MOUTH_RADIUS, abs(x))
    return smile(u) + np.sign(x) * 0.139 * ease(2, 14, u) + 0.0001


def profile(trace):
    edge = trace["edge"]
    left, right = edge[0][0], edge[-1][0]
    half_width = (right - left) / 2
    origin_y = trace.get("originY", 0)
    curve = pchip([
        (2 * (x - left) / (right - left) - 1, upper - origin_y, lower - origin_y)
        for x, upper, lower in edge
    ])
    return curve, half_width, (left + right) / 2 - trace["center"], trace["chin"] - origin_y


def trace_displacement():
    neutral, neutral_width, neutral_center, neutral_chin = profile(TRACE["Neutral"])
    unit = MOUTH_RADIUS / neutral_width
    traces = {name: profile(TRACE[name]) for name in STRENGTH}

    def delta(point, lower, target):
        x, depth, h = point
        front = ease(1048, 1028, depth)
        if front < 1e-6 or abs(x) >= 30 or not 96 < h < 129:
            return (0, 0, 0)
        contour, width, center, chin = traces[target]
        side = int(lower)
        u = max(-1, min(1, x / MOUTH_RADIUS))
        lip_shift = (contour(u)[side] - neutral(u)[side]) * unit
        dh = h - seam_row(x)
        # Bottom lip stays with the mandible, blending into the chin and the
        # masseter. The philtrum and nasal base remain anchored.
        taper = ease(30, 14, abs(x)) * front
        if lower:
            jaw = ease(2.8, 13.0, dh)
            vertical = (lip_shift * (1 - jaw) + unit * (chin - neutral_chin) * jaw)
            vertical *= ease(129, 126, h)
        else:
            vertical = lip_shift * ease(-8.5, -0.35, dh)
        lip_weight = ease(9, 1.9, abs(dh)) * taper
        horizontal = ((width / neutral_width - 1) * x + (center - neutral_center) * unit)
        # In profile, the lower jaw goes slightly back as it drops. Rounded
        # speech instead advances the lips a little.
        mandible = max(vertical, 0) * 0.18 * ease(0.2, 3.7, dh) * taper
        advance = {OPEN: 0.00, SPREAD: 0.09, ROUND: 0.59, SMILE: -0.14, SURPRISE: 0.23}[target]
        return tuple(STRENGTH[target] * a for a in (
            horizontal * lip_weight,
            mandible - advance * lip_weight,
            vertical * taper,
        ))

    return delta


def old_arrays(obj):
    mesh = obj.data
    assert mesh.color_attributes.active_color.name == "Tint"
    assert mesh.color_attributes["Tint"].domain == "POINT"
    color = np.empty((len(mesh.vertices), 4), dtype=np.float32)
    mesh.color_attributes["Tint"].data.foreach_get("color", color.ravel())
    coords = {}
    for key in mesh.shape_keys.key_blocks:
        coordinates = np.empty((len(mesh.vertices), 3), dtype=np.float32)
        key.data.foreach_get("co", coordinates.ravel())
        coords[key.name] = coordinates
    attribute_uv = mesh.uv_layers.active
    uv = np.zeros((len(mesh.vertices), 2))
    if attribute_uv:
        for loop, value in zip(mesh.loops, attribute_uv.uv):
            uv[loop.vertex_index] = value.vector
    return coords, color, uv


def smooth_colours(scene):
    tooth = bpy.data.materials.new("41  |  Upper tooth enamel")
    tooth.use_nodes = True
    bsdf = tooth.node_tree.nodes.get("Principled BSDF")
    tint = tooth.node_tree.nodes.new("ShaderNodeVertexColor")
    tint.layer_name = "Tint"
    tooth.node_tree.links.new(tint.outputs["Color"], bsdf.inputs["Base Color"])
    tooth.roughness = 0.48
    bsdf.inputs["Roughness"].default_value = tooth.roughness
    bsdf.inputs["Subsurface Weight"].default_value = 0.07
    bsdf.inputs["Specular IOR Level"].default_value = 0.34
    return tooth


def build():
    scene = bpy.context.scene
    head = bpy.data.objects[HEAD]
    seam = bpy.data.objects[SEAM]
    rig = bpy.data.objects["batler Rig"]
    rig.data.pose_position = "REST"
    bpy.context.view_layer.update()
    old = head.data
    old["Source"] = "batler animated head"
    old_keys = old.shape_keys
    old_keys.key_blocks["Mouth open"].name = OPEN
    coords, color, uv = old_arrays(head)
    matrix = np.asarray(head.matrix_world, dtype=float)
    inverse = np.linalg.inv(matrix)
    basis = coords["Basis"]
    world = basis @ matrix[:3, :3].T + matrix[:3, 3]
    drawing = np.column_stack((world[:, 0] / S - CX, world[:, 1] / S + D0,
                              GROUND - world[:, 2] / S))
    distances = drawing[:, 2] - np.array([seam_row(x) for x in drawing[:, 0]])
    displacement = trace_displacement()

    inherited = ("Blink.L", "Blink.R", "Brow.L", "Brow.R")
    key_names = [OPEN, SPREAD, ROUND, SMILE, SURPRISE, *inherited]
    source_delta = {name: coords[name] - basis for name in inherited}
    positions, tints, uvs, faces, material_indices = [], [], [], [], []
    deltas = {name: [] for name in key_names}
    copied = {}
    cuts = {}
    edge_vertices = []

    def local(point):
        x, d, h = point
        pos = np.array(((x + CX) * S, (d - D0) * S, (GROUND - h) * S))
        return inverse[:3, :3] @ (pos - matrix[:3, 3])

    def local_delta(delta):
        x, y, z = delta
        return inverse[:3, :3] @ np.array((x * S, y * S, -z * S))

    def add(position, tint, texture, offsets):
        index = len(positions)
        positions.append(position)
        tints.append(tint)
        uvs.append(texture)
        for target in key_names:
            deltas[target].append(offsets.get(target, (0, 0, 0)))
        return index

    def surface_vertex(point, coord, colour, texture, offsets, lower, slit=False):
        x = point[0]
        if slit:
            # A faint rest seam, with joined ends at the two commissures.
            gap = 0.058 * ease(MOUTH_RADIUS, MOUTH_RADIUS * 0.79, abs(x))
            coord = coord + local_delta((0, 0, gap * (1 if lower else -0.30)))
        return add(coord, colour, texture, {
            **offsets,
            **{name: local_delta(displacement(point, lower, name)) for name in STRENGTH},
        })

    def original(index):
        if index not in copied:
            copied[index] = surface_vertex(
                drawing[index], basis[index], color[index], uv[index],
                {name: source_delta[name][index] for name in inherited},
                distances[index] > 0,
            )
        return copied[index]

    def cross(a, b, lower):
        edge = tuple(sorted((a, b)))
        ratio = distances[a] / (distances[a] - distances[b])
        blend = lambda values: values[a] + (values[b] - values[a]) * ratio
        point = blend(drawing)
        slit = abs(point[0]) < MOUTH_RADIUS and point[1] < 1039
        if edge not in cuts:
            p, c, uv_point = blend(basis), blend(color), blend(uv)
            offsets = {name: blend(source_delta[name]) for name in inherited}
            if slit:
                upper = surface_vertex(point, p, c, uv_point, offsets, False, True)
                bottom = surface_vertex(point, p, c, uv_point, offsets, True, True)
            else:
                start_index, end_index = original(a), original(b)
                # A shared split point outside the aperture stays on the original
                # edge, including when deformed next to an uncut cheek polygon.
                upper = bottom = add(p, c, uv_point, {
                    name: (1 - ratio) * np.asarray(deltas[name][start_index]) +
                    ratio * np.asarray(deltas[name][end_index]) for name in key_names
                })
            cuts[edge] = (upper, bottom)
            if point[1] < 1039 and abs(point[0]) < MOUTH_RADIUS + 2:
                edge_vertices.append((point[0], upper, bottom))
        return cuts[edge][int(lower)]

    def polygon(indices, material):
        assert len(set(indices)) == len(indices)
        faces.append(tuple(indices))
        material_indices.append(material)

    for old_face in old.polygons:
        indices = list(old_face.vertices)
        above = [distances[i] <= 0 for i in indices]
        points = drawing[indices]
        near_lips = (points[:, 1].min() < 1039 and
                     points[:, 0].min() < MOUTH_RADIUS + 0.9 and
                     points[:, 0].max() > -MOUTH_RADIUS - 0.9)
        if all(above) or not any(above) or not near_lips:
            polygon([original(i) for i in indices], 0)
            continue
        for lower in (False, True):
            clipped = []
            for j, end in enumerate(indices):
                start = indices[j - 1]
                if above[j - 1] != above[j]:
                    clipped.append(cross(start, end, lower))
                if above[j] != lower:
                    clipped.append(original(end))
            if len(clipped) >= 3:
                polygon(clipped, 0)

    edge_vertices.sort()
    slit_columns = [i for i, (_, upper, lower) in enumerate(edge_vertices) if upper != lower]
    assert slit_columns[0] > 0 and slit_columns[-1] + 1 < len(edge_vertices)
    boundary = edge_vertices[slit_columns[0] - 1:slit_columns[-1] + 2]
    assert len(boundary) > 20 and all(a[0] < b[0] for a, b in zip(boundary, boundary[1:]))
    lining = []
    for x, upper, lower in boundary:
        half = x / MOUTH_RADIUS
        width = ease(1, 0.7, abs(half))
        columns = [upper]
        for fraction, depth, shade in (
            (0.17, 2.65, (0.090, 0.024, 0.021, 1)),
            (0.51, 6.20, (0.027, 0.008, 0.010, 1)),
            (0.82, 3.35, (0.113, 0.029, 0.023, 1)),
        ):
            position = (1 - fraction) * positions[upper] + fraction * positions[lower]
            position += local_delta((0, width * depth, 0))
            columns.append(add(
                position, shade, uvs[upper],
                {name: (1 - fraction) * np.asarray(deltas[name][upper]) +
                 fraction * np.asarray(deltas[name][lower]) for name in key_names},
            ))
        columns.append(lower)
        lining.append(columns)
    for left, right in zip(lining, lining[1:]):
        for j in range(4):
            polygon([left[j], left[j+1], right[j+1], right[j]], 1)

    # The upper incisors live behind the upper lip and barely show at rest.
    # Make their separate edges round without drawing dark outlines on them.
    edges = [-8.1, -5.6, -2.9, 0.0, 2.9, 5.6, 8.1]
    for left_x, right_x in zip(edges, edges[1:]):
        strip = []
        for section in np.linspace(0, 1, 7):
            x = (left_x + 0.032) * (1 - section) + (right_x - 0.032) * section
            nearby = min(boundary, key=lambda row: abs(row[0] - x))[1]
            p = matrix[:3,:3] @ positions[nearby] + matrix[:3,3]
            depth = p[1] / S + D0 + 3.20
            lower_rim = seam_row(x) + 0.59 - 0.24 * abs(x / 8.1) ** 1.05
            lower_rim -= 0.25 * (abs(2 * section - 1) ** 5)
            values = (0.35, 0.38, 0.30, 0.20)
            column = []
            for (row, dip, colour) in zip((lower_rim - 2.5, lower_rim - 1.13, lower_rim - 0.16, lower_rim),
                                          (0.17, -0.21, 0, 0.22), values):
                tone = colour * (0.94 + 0.06 * np.sin(np.pi * section))
                point = (x, depth + dip - 0.13 * np.sin(np.pi * section), row)
                column.append(add(local(point), (tone, tone * 0.91, tone * 0.81, 1), (0, 0), {}))
            strip.append(column)
        for left, right in zip(strip, strip[1:]):
            for j in range(3):
                polygon([left[j], left[j+1], right[j+1], right[j]], 2)

    mesh = bpy.data.meshes.new("batler • Face and mouth topology")
    mesh.from_pydata(positions, [], faces)
    mesh.materials.append(old.materials[0])
    mesh.materials.append(seam.data.materials[0])
    mesh.materials.append(smooth_colours(scene))
    mesh.polygons.foreach_set("material_index", np.asarray(material_indices, dtype=np.int32))
    mesh.polygons.foreach_set("use_smooth", np.ones(len(faces), dtype=np.bool_))
    tint = mesh.color_attributes.new(name="Tint", type=old.color_attributes["Tint"].data_type, domain="POINT")
    tint.data.foreach_set("color", np.asarray(tints, dtype=np.float32).ravel())
    mesh.color_attributes.active_color = tint
    if old.uv_layers.active:
        loop_vertices = np.empty(len(mesh.loops), dtype=np.int32)
        mesh.loops.foreach_get("vertex_index", loop_vertices)
        mesh.uv_layers.new(name=old.uv_layers.active.name).uv.foreach_set(
            "vector", np.asarray(uvs, dtype=np.float32)[loop_vertices].ravel(),
        )

    head.data = mesh
    head.shape_key_add(name="Basis")
    base = np.asarray(positions, dtype=np.float32)
    for name, offsets in deltas.items():
        key = head.shape_key_add(name=name)
        key.data.foreach_set("co", (base + np.asarray(offsets, dtype=np.float32)).ravel())
        key.slider_min = old_keys.key_blocks[name].slider_min if name in old_keys.key_blocks else 0
        if name == OPEN:
            key.slider_min = 0

    # Copy the clip slots so Blender and the exported GLB have the same poses.
    animation = mesh.shape_keys.animation_data_create()
    for source_track in old_keys.animation_data.nla_tracks:
        old_strip = source_track.strips[0]
        track = animation.nla_tracks.new()
        track.name = source_track.name
        strip = track.strips.new(old_strip.name, round(old_strip.frame_start), old_strip.action)
        strip.action_slot = old_strip.action_slot
        strip.extrapolation = "NOTHING"
        bag = strip.action.layers[0].strips[0].channelbag(strip.action_slot)
        if track.name == "motion_speaking":
            reshape_speech(bag, mesh.shape_keys.key_blocks)
        if track.name == "motion_surprised":
            add_curve(bag, mesh.shape_keys.key_blocks[SURPRISE],
                      [(1, 0), (7, 0.08), (16, 0.68), (30, 0.61), (54, 0.31), (82, 0), (106, 0)])
    bpy.data.objects.remove(seam, do_unlink=True)
    bpy.data.meshes.remove(old)
    scene["Face trace"] = "batler_expression_reference.png • lip-trace.json"
    rig.data.pose_position = "POSE"
    scene.frame_set(1)
    print("Rebuilt face", len(basis), "→", len(mesh.vertices), "vertices;", len(boundary), "lip columns")


def add_curve(bag, key, points):
    path = key.path_from_id("value")
    curve = bag.fcurves.find(path, index=0)
    if curve is None:
        curve = bag.fcurves.new(path, index=0)
    else:
        curve.keyframe_points.clear()
    curve.keyframe_points.add(len(points))
    curve.keyframe_points.foreach_set("co", np.asarray(points, dtype=np.float32).ravel())
    for point in curve.keyframe_points:
        point.interpolation = "LINEAR"
    curve.update()


def reshape_speech(bag, keys):
    old = bag.fcurves.find(keys[OPEN].path_from_id("value"), index=0)
    profile = defaultdict(list)
    level = 0.0
    for frame in range(1, 182):
        sample = min(1.0, max(0.0, old.evaluate(frame)))
        level += (sample - level) * (0.40 if sample > level else 0.31)
        travel = ease(0.018, 0.78, level)
        a = ease(0.22, 0.84, level)
        r = 1 - ease(0.08, 0.49, level)
        profile[OPEN].append((frame, travel * a * 0.83))
        profile[SPREAD].append((frame, travel * (1 - a) * (1 - r) * 0.94))
        profile[ROUND].append((frame, travel * (1 - a) * r))
    for name, points in profile.items():
        add_curve(bag, keys[name], points)


if __name__ == "__main__":
    build()
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[-1], compress=True)
