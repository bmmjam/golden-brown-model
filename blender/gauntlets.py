"""Resting grip for the original sculpt, in its centimetre bind coordinates."""
from math import radians
from mathutils import Quaternion, Vector

def relaxed_gauntlets(body, mesh, labels):
    hand_groups = {body.vertex_groups[side+'Hand'].index: sign
                   for side, sign in [('Left', 1), ('Right', -1)]}
    hands = {group: set() for group in hand_groups}
    for face in mesh.faces:
        if face[labels] in hands:
            hands[face[labels]].update(face.verts)
    def ease(t):
        t = min(1., max(0., t))
        return t*t*(3-2*t)
    for group, verts in hands.items():
        side = hand_groups[group]
        for vertex in verts:
            x, y, z = vertex.co
            # Finger bases form a shallow arc, with the little finger starting
            # closer to the wrist. The thumb has a separate, opposed joint.
            little = ease((y+17)/8)
            base = 87.6 + 1.8*little
            thumb = ease((42.2-side*x)/2.0) * ease((-y-15.5)/2.0)
            p = vertex.co.copy()
            for h, cx, angle in [(base-8.2, 43.8, 24), (base-4.9, 44.8, 43), (base, 44.8, 27)]:
                pivot = Vector((cx*side, y, h))
                bend = radians(angle + 4*little) * ease((h+.8-z)/1.6)
                p = pivot + Quaternion((0,side,0), bend) @ (p-pivot)
            pivot = Vector((40.0*side,-18.5,91.0))
            t = Quaternion((1,0,0), radians(27) * ease((91.5-z)/2))
            vertex.co = p.lerp(pivot+t@(vertex.co-pivot),thumb)
