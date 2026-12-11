"""Fit rigid shells and recessed joint linings to the Golden Brown knight sculpt.

Dimensions are in the imported armature's centimetres. Its front is -Y.
"""
from collections import defaultdict
import heapq
import math

import bpy
from mathutils import Vector

CLOTH = -1
MAIL = -2


# Proximal to distal, ordered as they overlap on the original sculpt.
SHOULDER_ROWS = ('Pauldron', 'ShoulderLame1', 'ShoulderLame2', 'ShoulderLame3')
HIP_ROWS = ('TassetTop', 'TassetUpper', 'Tasset', 'TassetLower', 'TassetHem')


def add_visor_lining(body, bm, head_group, labels, weights):
    """Fit an opaque lining behind the existing eye opening, in sculpt centimetres."""
    from mathutils.bvhtree import BVHTree

    material = bpy.data.materials.new('Visor interior')
    material.diffuse_color = (0, 0, 0, 1)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    nodes.clear()
    black = nodes.new('ShaderNodeRGB')
    black.outputs[0].default_value = material.diffuse_color
    output = nodes.new('ShaderNodeOutputMaterial')
    # A direct colour connection exports as opaque KHR_materials_unlit.
    material.node_tree.links.new(black.outputs[0], output.inputs['Surface'])
    slot = len(body.data.materials)
    body.data.materials.append(material)

    shell = BVHTree.FromBMesh(bm)
    previous = None
    for i in range(33):
        x = (i - 16) * .49
        # The unbroken upper lip traces the visor curvature across the face.
        hit, _, _, _ = shell.ray_cast((x, -40, 171.9), (0, 1, 0))
        if hit is None:
            raise ValueError('Missing visor brow in the knight sculpt')
        y = hit.y + .46
        bottom = bm.verts.new((x, y, 168.78 + .22 * abs(x)))
        top = bm.verts.new((x, y, 172.0))
        for vertex in (bottom, top):
            vertex[weights][head_group] = 1.0
        if previous:
            face = bm.faces.new((previous[0], bottom, top, previous[1]))
            face.material_index = slot
            face[labels] = head_group
        previous = bottom, top


def add_plate_joints(arm):
    # Each lame adds a fraction of limb rotation about its own attachment.
    followers = []
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for side in ('Left', 'Right'):
        sign = 1 if side == 'Left' else -1
        joints = [
            ('Pauldron', 'Arm', .52, None, None), ('Poleyn', 'Leg', .50, None, None),
            ('Couter', 'ForeArm', .52, None, None),
            ('TassetTop', 'UpLeg', .18, (sign * 16, -6, 108), None),
        ]
        for i, height in enumerate((140, 136, 132)):
            pivot = (sign * (21.6 + .32 * (147 - height)), -5.7, height)
            joints.append((SHOULDER_ROWS[i+1], 'Arm', (.14, .16, .15)[i], pivot, SHOULDER_ROWS[i]))
        for i, height in enumerate((104, 99, 94, 89)):
            joints.append((HIP_ROWS[i+1], 'UpLeg', (.18, .19, .19, .15)[i],
                           (sign * 18, -6, height), HIP_ROWS[i]))
        for name, driver, fraction, pivot, parent in joints:
            target = arm.data.edit_bones[side + driver]
            shell = arm.data.edit_bones.new(side + name)
            shell.head = Vector(pivot) if pivot else target.head.copy()
            shell.tail = shell.head + (target.tail - target.head).normalized() * 5
            shell.roll = target.roll
            shell.parent = arm.data.edit_bones[side + parent] if parent else target.parent
            followers.append((shell.name, target.name, fraction))
    # Suspend the scabbard beside the left tasset. Contact with the advancing
    # thigh swings the whole sheath about its hanger, including the chape.
    target = arm.data.edit_bones['LeftUpLeg']
    hanger = arm.data.edit_bones.new('Scabbard')
    hanger.head = (15.8, -18.4, 106)
    hanger.tail = hanger.head + (target.tail - target.head).normalized() * 5
    hanger.roll = target.roll
    hanger.parent = arm.data.edit_bones['LeftTasset']
    bpy.ops.object.mode_set(mode='OBJECT')
    for name, target, fraction in followers:
        c = arm.pose.bones[name].constraints.new('COPY_ROTATION')
        c.target = arm
        c.subtarget = target
        c.owner_space = c.target_space = 'LOCAL'
        c.influence = fraction


def smooth(value):
    t = max(0, min(1, value))
    return t * t * (3 - 2 * t)


def part_name(p, source):
    x, y, h = p
    side = 'Left' if x > 0 else 'Right'
    width = abs(x)
    front = -y
    # The long scabbard is attached at the belt. Its axis crosses several leg bones.
    if 81 <= h < 122 and x > 0:
        u = h - 39
        dx = x - (30.2 - .20 * u)
        dz = front - (-1.6 + .30 * u)
        # Diagonal, flattened section: narrow across the blade, wider along its face.
        if ((dx + .46 * dz) / 2.65) ** 2 + ((dz - .46 * dx) / 4.65) ** 2 < 1:
            return 'Scabbard'
    if h > 158.3 or (source == 'Head' and h > 156):
        return 'Head'
    if h > 150 and width < 11.6:
        return 'Spine'
    # Inside edge of the shoulder cup curves away from the gorget.
    arm = width > 14.0 + .48 * max(0, 141 - h) + .36 * max(0, front - 11)
    if h >= 154:
        arm = False
    if 75 < h < 128:
        # The inner edge of the vambrace crosses the silhouette threshold.
        arm = width > (26.4 if h < 113 else 23.2) or source == side + 'ForeArm'
    if arm and h > 74:
        # Keep the whole elbow cup on its floating joint; its wing wraps behind the arm.
        across = width - (29.8 + (123 - h) * .32)
        section = h - .28 * across
        # Across the convex upper arm the three embossed hems arch upwards.
        # The rivets at the ends of the lames sit just past the side of the arm.
        ax = width - (21.6 + .32 * (147 - h))
        angle = math.atan2(y + 5.7, ax)
        if abs(angle) < math.radians(104):
            crown = math.cos(angle - .15)
            for row, base, rise in zip(SHOULDER_ROWS, (138.25, 134.15, 130.3, 126.3),
                                       (2.65, 2.45, 2.2, 2.05)):
                if h > base + rise * crown - .48:
                    return side + row
        if section > 138.9:
            return side + 'Pauldron'
        if section > 126.5:
            return side + 'Arm'
        if section > 116.5:
            return side + 'Couter'
        if section > 99.3:
            return side + 'ForeArm'
        return side + 'Hand'
    # The lower breastplate has a shallow point at the centre, above the leather belt.
    if h > 112.6 + .12 * width:
        return 'Spine'
    # Both skirts hang independently. Follow the sculpted curved hem and the split
    # which reveals the flexible mail skirt between the tassets.
    bottom = 80.4 + .024 * (width - 13) ** 2
    angle = math.degrees(math.atan2(width, front - 6))
    # Keep the belt and its top plate together down to the rolled lower hem.
    mount_hem = 106.0 + 2.85 * smooth((angle - 7) / 86) if angle < 94 else 108.5
    if h > mount_hem - .45:
        return 'Hips'
    if h >= bottom:
        if width < max(1.0, (107 - h) * .25) and front > 5:
            return None
        # The front panels rise towards the outer hip. The rear panels meet
        # them at a side seam with their hems at different heights.
        if angle < 94:
            # Measured at 15-degree intervals along the sculpted rolled edges.
            samples = (
                (100.9, 101.4, 102.1, 102.8, 103.6, 103.9),
                (95.2, 96.0, 96.6, 97.5, 98.3, 98.7),
                (90.2, 90.5, 91.3, 92.3, 93.3, 93.9),
                (85.1, 85.2, 85.9, 87.3, 88.5, 89.4),
            )
            u = min(5, max(0, angle / 15 - 1))
            i = min(4, int(u))
            hems = [line[i] + (line[i+1] - line[i]) * (u-i) for line in samples]
        else:
            hems = (102.65, 96.8, 90.8)
        # Only the outer shell belongs to the fan. The mail through the
        # central opening and under the scalloped lower edge keeps its skin.
        outline = ((4, 106), (10, 96), (15, 89), (20, 84.5), (25, 82.4),
                   (32, 80.7), (38, 80.5), (45, 80.8), (60, 82.8), (75, 84.7),
                   (92, 85.7), (110, 86), (180, 85.7))
        bottom = outline[-1][1]
        for (start, high), (end, low) in zip(outline, outline[1:]):
            if angle <= end:
                bottom = high + (low-high) * max(0, (angle-start) / (end-start))
                break
        if h < bottom - .2:
            return None
        row = sum(h < hem - .54 for hem in hems)
        return side + HIP_ROWS[row]
    if 77 < h < 91 and width < 6.5 and front > 4:
        return None
    # Dome of the poleyn, with the pointed bottom and shorter wrap at the sides.
    lateral = min(1, abs(width - 14.5) / 7.5)
    rear = smooth((6 - front) / 10)
    if h > 62.5 - 2.6 * lateral - 4.0 * rear:
        return side + 'UpLeg'
    if h > 46.4 + 3.2 * lateral + 3.0 * rear:
        return side + 'Poleyn'
    if h > 14.4 - .20 * (front - 9):
        return side + 'Leg'
    return side + 'Foot'


def fit_extremities(v, arm):
    # Scale the sole in its own heel-to-toe direction. Keep ankle height and floor level.
    side = 'Left' if v.co.x > 0 else 'Right'
    bones = arm.data.bones
    if v.co.z < 17:
        ankle = bones[side + 'Foot'].head_local
        axis = bones[side + 'ToeBase'].head_local - ankle
        axis.z = 0
        axis.normalize()
        cross = Vector((-axis.y, axis.x, 0))
        d = v.co - ankle
        w = smooth((17 - v.co.z) / 8)
        v.co -= w * (.085 * d.dot(axis) * axis + .06 * d.dot(cross) * cross)


def bind_seams(body, bm, original_edges, regions, ids, key, layer, deform, original_normal):
    """Keep the leading shell rigid and tuck the adjacent surface under its lip.

    Distances follow the surface graph, including UV seams; a nearby scabbard or
    the opposite leg cannot donate weights across air. Joint cups are stitched
    at their margin; articulated rows have separate rigid banks and a folded lap.
    """
    priority = {'Scabbard': 10, 'Head': 9, 'Hips': 7, 'Spine': 8, 'Pauldron': 8, 'Couter': 8,
                'Poleyn': 8, 'Foot': 7, 'Hand': 7, 'TassetTop': 6, 'Tasset': 5}
    # Only consecutive lames in the same stack slide past one another.
    stacks = {body.vertex_groups[side + name].index: (side, rows, i)
              for side in ('Left', 'Right') for rows in (SHOULDER_ROWS, HIP_ROWS)
              for i, name in enumerate(rows)}
    def sliding(parts):
        if len(parts) != 2 or not parts <= stacks.keys():
            return False
        a, b = (stacks[p] for p in parts)
        return a[:2] == b[:2] and abs(a[2] - b[2]) == 1

    def rank(label):
        if label == MAIL:
            return 0
        name = body.vertex_groups[label].name.removeprefix('Left').removeprefix('Right')
        return priority.get(name, 5 if label in stacks else 2)

    points = {}
    copies = defaultdict(set)
    parts_at = defaultdict(set)
    for f in bm.faces:
        label = f[layer]
        if label == CLOTH:
            continue
        for v in f.verts:
            idx = ids[key(v)]
            points[idx] = v.co.copy()
            copies[idx, label].add(v)
            parts_at[idx].add(label)

    graph = defaultdict(list)
    borders = []
    for (a, b), faces in original_edges.items():
        parts = set(regions[i] for i in faces) - {CLOTH}
        for label in parts:
            length = (points[a] - points[b]).length
            graph[a, label].append((b, length))
            graph[b, label].append((a, length))
        if len(parts) > 1:
            borders.append((a, b, parts))

    # Each free edge is pinned to the outermost plate. Diffuse this attachment
    # only along a narrow strip on the underlapping part; its interior stays rigid.
    queue = []
    nearest = {}
    for idx, parts in parts_at.items():
        if sliding(parts):
            continue
        lead = max(parts, key=lambda l: (rank(l), l))
        for label in parts - {lead} - stacks.keys():
            heapq.heappush(queue, (0.0, idx, label, lead))
    width = 4.0
    while queue:
        dist, idx, label, lead = heapq.heappop(queue)
        if (idx, label) in nearest or dist >= width:
            continue
        nearest[idx, label] = (dist, lead)
        for neighbor, length in graph[idx, label]:
            if (neighbor, label) not in nearest:
                heapq.heappush(queue, (dist + length, neighbor, label, lead))

    for k, (dist, lead) in nearest.items():
        t = smooth(dist / width)
        for v in copies[k]:
            weights = v[deform]
            old = dict(weights)
            weights.clear()
            for group, w in old.items():
                if w * t > 0.0001:
                    weights[group] = w * t
            weights[lead] = weights.get(lead, 0) + 1 - t

    # At a junction the leading plate may itself be near another joint. All
    # copies of the actual stitch point must still agree, including UV islands
    # that meet at a single vertex rather than along an edge.
    for idx, parts in parts_at.items():
        if len(parts) > 1 and not sliding(parts):
            lead = max(parts, key=lambda l: (rank(l), l))
            for label in parts - stacks.keys():
                for v in copies[idx, label]:
                    v[deform].clear()
                    v[deform][lead] = 1

    # Physical steel returns on the joint cups and skirt lames. A short flange
    # continues beneath the neighboring leather/steel as the two parts swivel.
    metal = bpy.data.materials.new('Burnished plate edges')
    metal.use_nodes = True
    bs = metal.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = (.14, .16, .18, 1)
    bs.inputs['Metallic'].default_value = .83
    bs.inputs['Roughness'].default_value = .42
    body.data.materials.append(metal)
    material = len(body.data.materials) - 1
    # Resolve each bank separately: the source GLB has duplicate vertices on
    # UV islands. Use the existing winding, including on the rear panels.
    def bank(a, b, label):
        targets = copies[b, label]
        for va in copies[a, label]:
            for loop in va.link_loops:
                if loop.face[layer] != label:
                    continue
                vb = loop.link_loop_next.vert
                if vb in targets:
                    return va, vb, loop.face
                vb = loop.link_loop_prev.vert
                if vb in targets:
                    return vb, va, loop.face
        return None

    # Register oriented banks before creating faces or moving vertices.
    banks = []
    strips = []
    out = defaultdict(Vector)
    for a, b, parts in borders:
        for label in parts & stacks.keys():
            edge = bank(a, b, label)
            if edge:
                u, v, face = edge
                banks.append((u, v, ids[key(u)], ids[key(v)], label, face))
        lead = max(parts, key=lambda l: (rank(l), l))
        if lead in stacks or not body.vertex_groups[lead].name.endswith(('Couter', 'Poleyn')):
            continue
        edge = bank(a, b, lead)
        if edge:
            va, vb, face = edge
            direction = ((va.co + vb.co) * .5 - face.calc_center_median()).normalized()
            for v in (va, vb):
                out[v] += direction
            strips.append((va, vb, lead))
    rims = {}
    for v, direction in out.items():
        n = v.normal
        tangent = (direction - n * direction.dot(n)).normalized()
        r = bm.verts.new(v.co + .8 * tangent - .38 * n)
        for group, w in v[deform].items():
            r[deform][group] = w
        rims[v] = r
    for a, b, lead in strips:
        f = bm.faces.new([b, a, rims[a], rims[b]])
        f[layer] = lead
        f.material_index = material

    # Each bank has a rigid folded edge; both meet at a recessed seam. At a
    # multiway junction every incident edge terminates on that same seam point.
    hubs = {}
    bends = {}
    uv = bm.loops.layers.uv.active
    for u, v, a, b, label, face in banks:
        side, rows, _ = stacks[label]
        columns = []
        lower_bank = True
        for vertex, idx in ((u, a), (v, b)):
            parts = parts_at[idx]
            p = points[idx]
            if rows == SHOULDER_ROWS:
                sign = 1 if side == 'Left' else -1
                outward = Vector((p.x - sign * (21.6 + .32 * (147 - p.z)), p.y + 5.7, 0))
            else:
                outward = Vector((p.x, p.y + 6, 0))
            outward.normalize()
            free = sliding(parts)
            anchor = (max(parts, key=lambda l: stacks[l][2]) if free
                      else max(parts, key=lambda l: (rank(l), l)))
            if idx not in hubs:
                position = p - 3.1 * outward + Vector((0, 0, 1.65)) if free else p
                hub = bm.verts.new(position)
                hub[deform][anchor] = 1
                hubs[idx] = hub
            hub = hubs[idx]
            if not free and anchor == label:
                columns.append((vertex, vertex, vertex))
                lower_bank = False
                continue
            k = idx, label
            if k not in bends:
                if free and anchor == label:
                    bend = hub
                    offset = -.12
                else:
                    bend = bm.verts.new(p - .32 * outward - Vector((0, 0, .13 if free else 0)))
                    bend[deform][label] = 1
                    offset = .14 if free else 0
                bends[k] = bend
                for duplicate in copies[k]:
                    duplicate.co = p + offset * outward
            columns.append((vertex, bends[k], hub))
            if anchor != label or not free:
                lower_bank = False
        first, second = columns
        source = {loop.vert: loop for loop in face.loops}
        for i in range(2):
            ring = list(dict.fromkeys((second[i], first[i], first[i+1], second[i+1])))
            if len(ring) < 3:
                continue
            folded = bm.faces.new(ring)
            folded[layer] = label
            folded.material_index = 0 if lower_bank else material
            if lower_bank:
                # The hidden continuation of the lower plate can be exposed on
                # a long step. Carry its own steel finish and normal across it.
                for loop in folded.loops:
                    corner = source[u if loop.vert in first else v]
                    texcoord = corner[uv].uv.copy()
                    if loop.vert != corner.vert:
                        # Give the underlap a non-degenerate patch of the
                        # adjoining face's UV island, including its normal map.
                        centre = sum((c[uv].uv for c in face.loops), texcoord * 0) / len(face.loops)
                        texcoord = texcoord.lerp(centre, .28)
                    loop[uv].uv = texcoord
                    loop[original_normal] = corner[original_normal]
