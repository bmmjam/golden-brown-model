"""Fit the wrist and ankle pivots to the openings in the sculpt's rigid shells."""
from collections import defaultdict
import bpy
from mathutils import Vector

def fit_joint_sockets(body, arm, bm, labels, weights):
    lining = bpy.data.materials.new('Joint leather')
    lining.use_nodes = True
    shader = lining.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (.020, .014, .011, 1)
    shader.inputs['Roughness'].default_value = .72
    lining_index = len(body.data.materials)
    body.data.materials.append(lining)
    steel_index = body.data.materials.find('Burnished plate edges')
    pivots = {}
    regions = defaultdict(list)
    for face in bm.faces:
        regions[face[labels]].append(face)
    def key(vertex):
        return tuple(round(x, 3) for x in vertex.co)
    for side in ('Left', 'Right'):
        for proximal, distal in [('ForeArm','Hand'), ('Leg','Foot')]:
            parent, child = (body.vertex_groups[side+n].index for n in (proximal, distal))
            # The sculpt is split at material boundaries and UV islands. Match
            # opposing physical edges by rest position, not exporter vertex ID.
            banks = []
            for group in (parent, child):
                edges = {}
                for face in regions[group]:
                    for loop in face.loops:
                        va, vb = loop.vert, loop.link_loop_next.vert
                        edge = tuple(sorted((key(va), key(vb))))
                        if edge in edges: edges[edge] = None
                        else: edges[edge] = (va, vb)
                banks.append({k: v for k,v in edges.items() if v is not None})
            join = banks[0].keys() & banks[1].keys()
            if len(join) < 10: raise ValueError(f'Incomplete socket at {side}{distal}')
            # Edge-length weighting is independent of the sculpt's tessellation.
            centre = Vector(); perimeter = 0
            for edge in join:
                a,b = banks[0][edge]
                length = (a.co-b.co).length
                centre += (a.co+b.co) * (.5*length)
                perimeter += length
            centre /= perimeter
            pivots[side+distal] = centre
            axis = (centre-arm.data.bones[side+proximal].head_local).normalized()
            # Release the old seam weld, which skinned several centimetres of
            # the rigid bracer/greave to the moving hand/foot.
            for v in {v for f in regions[parent] for v in f.verts}:
                if child in v[weights]:
                    v[weights].clear()
                    v[weights][parent] = 1.
            inset = 1.0 if distal=='Foot' else .72
            length = 2.0 if distal=='Foot' else 1.35
            rings = {}
            def section(v, group):
                k = key(v),group
                if k not in rings:
                    radial = v.co-centre
                    radial -= axis*radial.dot(axis)
                    inward = -radial.normalized()
                    lip = bm.verts.new(v.co + inward*.28)
                    inner = bm.verts.new(v.co + inward*inset + axis*(length if group==parent else -length))
                    for point in (lip, inner): point[weights][group] = 1.
                    rings[k] = (lip,inner)
                return rings[k]
            def quad(vertices, material, group):
                face = bm.faces.new(vertices)
                face.material_index = material
                # These are interior returns. The face label keeps leather
                # separate from the external shell and the cape.
                face[labels] = group
                face.smooth = True
            for edge in sorted(join):
                ends = {}
                for bank,group in zip(banks,(parent,child)):
                    a,b = bank[edge]
                    la,ia = section(a,group); lb,ib = section(b,group)
                    quad([b,a,la,lb],steel_index,group)
                    quad([lb,la,ia,ib],lining_index,group)
                    ends[group] = {key(a):ia,key(b):ib}
                # A continuous recessed lining closes the inside at every
                # angle. Only this hidden lining flexes between the two cuffs.
                a,b = banks[0][edge];ka,kb=key(a),key(b)
                quad([ends[parent][kb],ends[parent][ka],ends[child][ka],ends[child][kb]],lining_index,parent)

    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for name,centre in pivots.items():
        bone = arm.data.edit_bones[name]
        # Translate both ends, preserving the rotation basis of all motion clips.
        bone.translate(centre-bone.head)
    bpy.ops.object.mode_set(mode='OBJECT')
