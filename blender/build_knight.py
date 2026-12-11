"""Сборка игровой модели рыцаря.

Запуск:
  /Applications/Blender.app/Contents/MacOS/Blender -b -P blender/build_knight.py -- [--test]

Собирает жёсткие латы и исходный плащ на одном скелете, добавляет стойку и
цикл ходьбы, сохраняет knight.blend и экспортирует web/assets/knight.glb.
"""
import bpy, bmesh, math, sys, os
import numpy as np
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ANIM = os.path.join(ROOT, "assets", "anim")
OUT = os.path.join(ROOT, "web", "assets", "knight.glb")
BLEND_OUT = os.path.join(ROOT, "blender", "knight.blend")
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
TEST = "--test" in argv

# Параметры хвата меча (в локальных осях кости RightHand, в метрах мира)
GRIP_ALONG_FINGERS = 0.085   # от запястья к центру ладони
GRIP_TO_PALM = 0.025         # смещение к ладони (по -X кости)
BLADE_AXIS = Vector((0, 0, 1))  # направление клинка в осях кости
BLADE_TILT_DEG = 0.0

CLIP_NAMES = {
    "Idle": "Idle", "Combat_Stance": "CombatIdle", "Right_Hand_Sword_Slash": "Slash",
    "Triple_Combo_Attack": "Combo", "Sword_Parry": "Parry", "Roll_Dodge": "Roll",
    "Hit_Reaction": "Hit",
}

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def import_glb(path):
    before = set(bpy.data.objects)
    before_a = set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before], [a for a in bpy.data.actions if a not in before_a]


# ---------- 1. модель + анимации ----------
objs, _ = import_glb(os.path.join(ANIM, "knight_rigged.glb"))
arm = next(o for o in objs if o.type == 'ARMATURE')
body = next(o for o in objs if o.type == 'MESH' and o.parent == arm)
for o in objs:
    if o not in (arm, body):
        bpy.data.objects.remove(o, do_unlink=True)
arm.name = "Knight"; body.name = "KnightBody"

clips = []
for f, rename in [("combat.glb", None), ("run.glb", "Run")]:
    o2, acts = import_glb(os.path.join(ANIM, f))
    for a in acts:
        if CLIP_NAMES.get(a.name, a.name) == "Idle":
            bpy.data.actions.remove(a)
            continue
        a.name = rename or CLIP_NAMES.get(a.name, a.name)
        a.use_fake_user = True
        clips.append(a)
    for o in o2:
        bpy.data.objects.remove(o, do_unlink=True)
print("CLIPS", [a.name for a in clips])

arm.animation_data_create()
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from locomotion import add_cape_bones, locomotion_clips
from armour import MAIL, add_plate_joints, part_name, fit_extremities, bind_seams, add_visor_lining
add_cape_bones(arm)
add_plate_joints(arm)
clips.extend(locomotion_clips(arm, sc.render.fps / sc.render.fps_base))
for a in clips:
    tr = arm.animation_data.nla_tracks.new(); tr.name = a.name
    st = tr.strips.new(a.name, int(a.frame_range[0]), a)
    tr.mute = True
arm.animation_data.action = None

# ---------- 2. меч ----------
def build_sword():
    bm = bmesh.new()
    def box(cx, cy, cz, sx, sy, sz):
        r = bmesh.ops.create_cube(bm, size=1.0)
        for v in r["verts"]:
            v.co = Vector((v.co.x * sx + cx, v.co.y * sy + cy, v.co.z * sz + cz))
        return r["verts"]
    # клинок: ромбовидное сечение, сужение к острию (ось +Z)
    L, W, T = 0.92, 0.048, 0.009
    rings = []
    for i, z in enumerate(np.linspace(0, L, 12)):
        k = 1.0 - (z / L) ** 1.6 * 0.72
        w, t = W / 2 * k, T / 2 * (0.6 + 0.4 * k)
        rings.append([bm.verts.new((x, y, z + 0.06)) for x, y in [(w, 0), (0, t), (-w, 0), (0, -t)]])
    tip = bm.verts.new((0, 0, L + 0.06 + 0.07))
    for a, b in zip(rings, rings[1:]):
        for j in range(4):
            bm.faces.new([a[j], a[(j + 1) % 4], b[(j + 1) % 4], b[j]])
    for j in range(4):
        bm.faces.new([rings[-1][j], rings[-1][(j + 1) % 4], tip])
    bm.faces.new(list(reversed(rings[0])))
    blade_faces = list(bm.faces)
    # гарда, рукоять, навершие
    guard = box(0, 0, 0.045, 0.24, 0.022, 0.026)
    grip_v = bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.016, radius2=0.014, depth=0.2)["verts"]
    for v in grip_v: v.co.z += -0.07
    pom = bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.032)["verts"]
    for v in pom: v.co = Vector((v.co.x, v.co.y * 0.45, v.co.z - 0.195))
    me = bpy.data.meshes.new("Sword"); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("Sword", me); sc.collection.objects.link(ob)
    steel = bpy.data.materials.new("SwordSteel"); steel.use_nodes = True
    p = steel.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (0.56, 0.57, 0.6, 1); p.inputs["Metallic"].default_value = 1
    p.inputs["Roughness"].default_value = 0.22
    leather = bpy.data.materials.new("SwordGrip"); leather.use_nodes = True
    p = leather.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (0.09, 0.045, 0.025, 1); p.inputs["Roughness"].default_value = 0.7
    me.materials.append(steel); me.materials.append(leather)
    for poly in me.polygons:
        c = poly.center
        poly.material_index = 1 if (-0.17 < c.z < 0.03 and abs(c.x) < 0.02) else 0
        poly.use_smooth = not (c.z > 0.06)
    return ob

# Меч в руке отключён: по ревью рыцарь только ходит, меч в ножнах на бедре.

# ---------- 3. текстуры ----------
mat = body.data.materials[0]
nodes = mat.node_tree.nodes
base = next(n.image for n in nodes if n.type == 'TEX_IMAGE' and any(l.to_socket.name == "Base Color" for l in n.outputs[0].links))
mr = next(n.image for n in nodes if n.type == 'TEX_IMAGE' and any(l.to_node.type == 'SEPARATE_COLOR' for l in n.outputs[0].links))

def px(im):
    a = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32); im.pixels.foreach_get(a)
    return a.reshape(im.size[1], im.size[0], 4)

B = px(base); M = px(mr)
metal_small = M[..., 2]
k = B.shape[0] // M.shape[0]
metal = np.repeat(np.repeat(metal_small, k, 0), k, 1)
r, g, b = B[..., 0], B[..., 1], B[..., 2]
mx = np.maximum(np.maximum(r, g), b)
cloak = (metal < 0.35) & (r > g * 1.35) & (r > b * 1.2) & (mx < 0.42)
print("cloak px share", cloak.mean())
w = cloak.astype(np.float32)
# мягкая маска
for _ in range(2):
    w = (w + np.roll(w, 1, 0) + np.roll(w, -1, 0) + np.roll(w, 1, 1) + np.roll(w, -1, 1)) / 5
nr = np.clip(r * 1.22 + 0.01, 0, 1); ng = g * 0.72; nb = b * 0.86
# перекраска плаща отключена: маска цепляла кожаный пояс и делала его красным
# B[..., 0] = r * (1 - w) + nr * w; B[..., 1] = g * (1 - w) + ng * w; B[..., 2] = b * (1 - w) + nb * w
# сталь: чуть контрастнее светлые кромки
steel = np.clip((metal - 0.4) * 3, 0, 1)
for c in range(3):
    ch = B[..., c]; B[..., c] = ch * (1 - steel) + np.clip((ch - 0.45) * 1.12 + 0.47, 0, 1) * steel
base.pixels.foreach_set(B.ravel())
# шероховатость (G): контраст царапин, металл в целом чуть глаже
rough = M[..., 1]; ms = np.clip((metal_small - 0.4) * 3, 0, 1)
M[..., 1] = rough * (1 - ms) + np.clip((rough - 0.5) * 1.4 + 0.44, 0.06, 1) * ms
mr.pixels.foreach_set(M.ravel())
base.pack(); mr.pack()
for im in bpy.data.images:
    if not im.packed_file: im.pack()


# ---------- 3b. жёсткие пластины вместо «резинового» костюма ----------
# Каждую пластину целиком привязываем к одной кости: при движении она не гнётся,
# а сдвигается относительно соседних, как настоящий доспех. Плащ остаётся мягким.
# На подвижных стыках кромки заходят друг под друга над кожаной вставкой.
import bmesh as _bm
from collections import Counter, deque

me = body.data
groups = body.vertex_groups

# карта плаща в разрешении базовой текстуры (посчитана до перекраски)
# маска шумная (тёмные места шерсти и стали похожи) — сглаживаем её крупным размытием в пространстве текстуры
_m = cloak.reshape(1024, 4, 1024, 4).mean(axis=(1, 3))
for _ in range(3):
    _p = np.pad(_m, 4, mode='edge'); _c = _p.cumsum(0).cumsum(1)
    _m = (_c[8:, 8:] - _c[:-8, 8:] - _c[8:, :-8] + _c[:-8, :-8]) / 64.0
cloak_tex = _m > 0.5
TH, TW = cloak_tex.shape

bm = _bm.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); bm.verts.ensure_lookup_table()
dl = bm.verts.layers.deform.active
uvl = bm.loops.layers.uv.active
# A turned-under edge has a different normal from the face of a polished plate.
# Preserve the sculpt's corner normals across the new independent metal banks.
original_normal = bm.loops.layers.float_vector.new("sculpt_normal")
for f in bm.faces:
    for loop, idx in zip(f.loops, me.polygons[f.index].loop_indices):
        loop[original_normal] = me.corner_normals[idx].vector
NV = len(bm.verts)
dom = np.zeros(NV, dtype=np.int32)
for v in bm.verts:
    d = v[dl]
    dom[v.index] = max(d.items(), key=lambda kv: kv[1])[0] if len(d) else 0

CLOAK = -1
labels = np.zeros(len(bm.faces), dtype=np.int32)
for f in bm.faces:
    u = sum(l[uvl].uv.x for l in f.loops) / len(f.loops); w_ = sum(l[uvl].uv.y for l in f.loops) / len(f.loops)
    px_ = int(np.clip(u, 0, 0.9999) * TW); py_ = int(np.clip(w_, 0, 0.9999) * TH)
    if cloak_tex[py_, px_]:
        labels[f.index] = CLOAK
    else:
        labels[f.index] = Counter(int(dom[v.index]) for v in f.verts).most_common(1)[0][0]

# объединяем кости в «пластины»: наплечник едет с плечевой костью руки, шлем — целиком с головой
MERGE = {"LeftShoulder": "LeftArm", "RightShoulder": "RightArm", "headfront": "Head", "head_end": "Head",
         "neck": "Spine02", "Spine": "Hips", "LeftToeBase": "LeftFoot", "RightToeBase": "RightFoot"}
gidx = {g.name: g.index for g in groups}
remap = {gidx[a]: gidx[b] for a, b in MERGE.items() if a in gidx and b in gidx}
labels = np.array([remap.get(int(l), int(l)) for l in labels], dtype=np.int32)
# сглаживание границ регионов (мажоритарный фильтр по соседям)
# соседство граней по координатам вершин: glTF режет меш по UV-швам, и по рёбрам он распадается на сотни кусков
_pid = {}
def _key(v): return (round(v.co.x, 3), round(v.co.y, 3), round(v.co.z, 3))
vid = [_pid.setdefault(_key(v), len(_pid)) for v in bm.verts]
_edge_faces = {}
for f in bm.faces:
    ids = [vid[v.index] for v in f.verts]
    for a_, b_ in zip(ids, ids[1:] + ids[:1]):
        _edge_faces.setdefault((min(a_, b_), max(a_, b_)), []).append(f.index)
nbrs = [[] for _ in bm.faces]
for fl in _edge_faces.values():
    for a_ in fl:
        for b_ in fl:
            if a_ != b_: nbrs[a_].append(b_)
for _ in range(8):
    new = labels.copy()
    for i, nb in enumerate(nbrs):
        if labels[i] == CLOAK or not nb: continue
        c = Counter(labels[j] for j in nb if labels[j] != CLOAK); c[labels[i]] += 1
        lab, n = c.most_common(1)[0]
        if n * 2 > len(nb) + 1: new[i] = lab
    labels = new
# мелкие островки -> к соседнему региону
seen = np.zeros(len(labels), bool)
for i in range(len(labels)):
    if seen[i]: continue
    comp, q = [], deque([i]); seen[i] = True
    while q:
        k = q.popleft(); comp.append(k)
        for j in nbrs[k]:
            if not seen[j] and labels[j] == labels[i]: seen[j] = True; q.append(j)
    if len(comp) < 60:
        border = Counter(labels[j] for k in comp for j in nbrs[k] if labels[j] != labels[i])
        if border:
            lab = border.most_common(1)[0][0]
            for k in comp: labels[k] = lab
# плащ = только большие связные куски «тёмной шерсти»; мелкие тёмные пятна на латах и ножны — это не плащ
facedom = np.array([Counter(int(dom[v.index]) for v in f.verts).most_common(1)[0][0] for f in bm.faces], dtype=np.int32)
facedom = np.array([remap.get(int(l), int(l)) for l in facedom], dtype=np.int32)
def comps(mask):
    seen_ = np.zeros(len(labels), bool); out = []
    for i in np.nonzero(mask)[0]:
        if seen_[i]: continue
        comp, q = [], deque([i]); seen_[i] = True
        while q:
            k = q.popleft(); comp.append(k)
            for j in nbrs[k]:
                if mask[j] and not seen_[j]: seen_[j] = True; q.append(j)
        out.append(comp)
    return out
_cc = comps(labels == CLOAK); print('CLOAK COMPS', len(_cc), sorted([len(c) for c in _cc])[-8:], 'mask share', cloak_tex.mean())
for comp in _cc:
    if len(comp) < 1500:
        for k in comp: labels[k] = facedom[k]
# куски лат, целиком окружённые плащом (огрызки у плеч, лоскуты), — тоже плащ
for comp in comps(labels != CLOAK):
    if len(comp) < 300:
        border = [labels[j] for k in comp for j in nbrs[k] if labels[j] != labels[k]]
        if border and all(b == CLOAK for b in border):
            for k in comp: labels[k] = CLOAK
# Текстура нужна для отделения ткани. Границы жёстких деталей задаёт
# форма доспеха в позе покоя, включая отдельные чашки локтей и коленей.
for bone in arm.data.bones:
    if bone.name not in gidx:
        gidx[bone.name] = groups.new(name=bone.name).index
for f in bm.faces:
    i = f.index
    if labels[i] != CLOAK:
        part = part_name(f.calc_center_median(), groups[labels[i]].name)
        labels[i] = gidx[part] if part else MAIL

# Ниже точки крепления ножны образуют отдельный остров исходного скульпта.
# Одна жёсткая привязка сохраняет и узкий наконечник на всех фазах шага.
below_belt = np.array([f.calc_center_median().z < 81 for f in bm.faces])
for island in comps(below_belt):
    if any((bm.faces[i].calc_center_median() - Vector((30, 2, 39))).length < 2.8 for i in island):
        for i in island:
            labels[i] = gidx['Scabbard']
        break

# разрезаем меш по границам регионов
cut = [e for e in bm.edges if len(e.link_faces) == 2 and labels[e.link_faces[0].index] != labels[e.link_faces[1].index]]
lab_layer = bm.faces.layers.int.new("lab")
for f in bm.faces: f[lab_layer] = int(labels[f.index])
_bm.ops.split_edges(bm, edges=cut)
bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table(); bm.normal_update()

# Одна привязка на пластину; подвижные стыки обрабатываем ниже.
pieces = {}
for f in bm.faces:
    L = f[lab_layer]
    if L in (CLOAK, MAIL): continue
    for v in f.verts: pieces.setdefault(L, set()).add(v)
# Вершины пришитого края на исходной модели совпадают с вершинами лат.
# Сохраняем кость по обе стороны воротника для привязки ткани.
from mathutils.kdtree import KDTree
cloth = {v for f in bm.faces if f[lab_layer] == CLOAK for v in f.verts}
collar = {_key(v) for v in cloth if v.co.z > 116}
seam = []
for L, vs in pieces.items():
    for v in vs:
        d = v[dl]; d.clear(); d[L] = 1.0
        if _key(v) in collar:
            seam.append((v.co.copy(), L))

# Родная ткань сохраняет складки, UV и крепление у ворота. Вес левой и
# правой половин смешивается по ширине, ворот следует за нагрудником.
cape_groups = [gidx[side + "Cape"] for side in ("Left", "Right")]
stitches = KDTree(len(seam))
for i, (position, _) in enumerate(seam):
    stitches.insert(position, i)
stitches.balance()
chest = gidx["Spine"]
for v in cloth:
    left = float(np.clip(0.5 + v.co.x / 34.0, 0, 1))
    free = float(np.clip((146 - v.co.z) / 42.0, 0, 1))
    free = free * free * (3 - 2 * free)
    skin = {chest: 1 - free, cape_groups[0]: free * left, cape_groups[1]: free * (1 - left)}
    _, i, distance = stitches.find(v.co)
    # Прибавка на толщину налокотника в верхней, свободной части ткани.
    ease = min(distance / 7, 1)
    upper = float(np.clip((v.co.z - 82) / 30, 0, 1))
    v.co.y += 1.8 * upper * ease * ease * (3 - 2 * ease)
    if distance < 6:
        t = 1 - distance / 6
        pin = t * t * (3 - 2 * t)
        _, group = seam[i]
        skin = {g: w * (1 - pin) for g, w in skin.items()}
        skin[group] = skin.get(group, 0) + pin
    weights = v[dl]
    weights.clear()
    for group, weight in skin.items():
        if weight > 0:
            weights[group] = weight
# Чашки перекрывают загнутой кромкой подвижный край соседней детали.
# Ключи рёбер заданы по исходным координатам; ткань уже получила припуск.
bind_seams(body, bm, _edge_faces, labels, _pid, _key, lab_layer, dl, original_normal)
for v in bm.verts:
    fit_extremities(v, arm)
from joint_sockets import fit_joint_sockets
fit_joint_sockets(body, arm, bm, lab_layer, dl)
from gauntlets import relaxed_gauntlets
relaxed_gauntlets(body, bm, lab_layer)
add_visor_lining(body, bm, gidx["Head"], lab_layer, dl)
bm.normal_update()
bm.to_mesh(me); bm.free()
for poly in me.polygons: poly.use_smooth = True
from armour import SHOULDER_ROWS, HIP_ROWS
laminated = {gidx[side+n] for side in ('Left', 'Right') for n in SHOULDER_ROWS + HIP_ROWS}
labels = me.attributes['lab'].data
sculpt_normals = me.attributes['sculpt_normal']
normals = np.empty((len(me.loops), 3), dtype=np.float32)
me.corner_normals.foreach_get("vector", normals.ravel())
for poly in me.polygons:
    if poly.material_index == 0 and labels[poly.index].value in laminated:
        for idx in poly.loop_indices:
            normals[idx] = sculpt_normals.data[idx].vector
me.normals_split_custom_set(normals)
me.attributes.remove(sculpt_normals)

# Give the woven cloth its own light response, retaining the original dye atlas.
silk = bpy.data.materials.new("Mantle silk")
silk.use_nodes = True
fabric = silk.node_tree.nodes.get("Principled BSDF")
fabric.inputs['Metallic'].default_value = 0
fabric.inputs['Roughness'].default_value = .58
fabric.inputs['Specular IOR Level'].default_value = .23
fabric.inputs['Sheen Weight'].default_value = .48
fabric.inputs['Sheen Roughness'].default_value = .58
fabric.inputs['Sheen Tint'].default_value = (.31, .23, .25, 1)
dye = silk.node_tree.nodes.new('ShaderNodeTexImage')
dye.image = base
silk.node_tree.links.new(dye.outputs['Color'], fabric.inputs['Base Color'])
cloth_slot = len(me.materials)
me.materials.append(silk)
for face in me.polygons:
    if labels[face.index].value == CLOAK:
        face.material_index = cloth_slot

# ---------- 4. экспорт ----------
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)

if TEST:
    sys.exit(0)

bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_image_format='WEBP', export_image_quality=97,
    export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
    export_yup=True, export_apply=False, export_skins=True,
)
print("EXPORTED", OUT, os.path.getsize(OUT) / 1e6, "MB")
