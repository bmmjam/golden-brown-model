"""Author the standing pose and a planted, two-step walk on the knight's own rig."""
import math
import bpy
from mathutils import Matrix, Quaternion, Vector

UP = Vector((0, 0, 1))
FORWARD = Vector((0, -1, 0))
RIGHT = Vector((1, 0, 0))
STRIDE = 100.0  # armature units (cm), distance between successive contacts of one heel
STANCE = 0.60    # includes the double-support period
TAU = math.tau


def add_cape_bones(arm):
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for side, sign in [('Left', 1), ('Right', -1)]:
        bone = arm.data.edit_bones.new(side + 'Cape')
        bone.parent = arm.data.edit_bones['Spine']
        bone.head = (sign * 10, 4, 145)
        bone.tail = (sign * 10, 12, 42)
    bpy.ops.object.mode_set(mode='OBJECT')


def locomotion_clips(arm, fps):
    bones = arm.pose.bones
    animated = set()

    def turn(name, rotation):
        # Rotation in armature rest axes. Keep the original joint roll and plate alignment.
        bone = bones[name]
        basis = bone.bone.matrix_local.to_quaternion()
        bone.rotation_quaternion = basis.inverted() @ rotation @ basis
        animated.add(name)

    def pose_leg(side, phase, walking, hip_offset):
        thigh, shin, foot = [bones[side + n].bone for n in ('UpLeg', 'Leg', 'Foot')]
        hip, knee, ankle = [b.head_local.copy() for b in (thigh, shin, foot)]
        # During support the foot moves backwards exactly as far as the root advances.
        # The swing starts and ends with the same velocity as the support segment.
        travel = lift = roll = 0.0
        if walking:
            travel = STRIDE * (STANCE / 2 - phase)
            if phase < 0.12:
                roll = -7 * (1 + math.cos(math.pi * phase / 0.12)) / 2
            elif 0.43 < phase <= STANCE:
                u = (phase - 0.43) / (STANCE - 0.43)
                roll = 14 * (1 - math.cos(math.pi * u)) / 2
            elif phase > STANCE:
                u = (phase - STANCE) / (1 - STANCE)
                travel += STRIDE * u * u * (3 - 2 * u)
                lift = 5.2 * math.sin(math.pi * u) ** 2
                roll = 3.5 + 10.5 * math.cos(math.pi * u)
        foot_rotation = Quaternion(RIGHT, math.radians(roll))
        # Rock around the heel or ball on the ground, not around the ankle in mid-air.
        pivot = Vector((0, -16 if roll > 0 else 6, -ankle.z))
        target = ankle + FORWARD * travel + UP * lift + pivot - foot_rotation @ pivot
        target.x *= 0.77
        start = hip + hip_offset
        axis = (target - start).normalized()
        a, b = (knee - hip).length, (ankle - knee).length
        d = min((target - start).length, a + b - 0.001)
        along = (a * a - b * b + d * d) / (2 * d)
        pole = (FORWARD - axis * FORWARD.dot(axis)).normalized()
        joint = start + axis * along + pole * math.sqrt(max(0, a * a - along * along))
        upper = (knee - hip).rotation_difference(joint - start)
        lower = (ankle - knee).rotation_difference(start + axis * d - joint)
        turn(thigh.name, upper)
        turn(shin.name, upper.inverted() @ lower)
        turn(foot.name, lower.inverted() @ foot_rotation)
        return travel

    def frame(phase, walking):
        offset = Vector((0, 0, -1.0))
        if walking:
            offset.x = 1.5 * math.cos(TAU * (phase - STANCE / 2))
            # The pelvis rises over the planted boot, settles through double support.
            offset.z = -4.1 + 1.9 * math.cos(2 * TAU * (phase - STANCE / 2))
        bones['Hips'].location = bones['Hips'].bone.matrix_local.to_quaternion().inverted() @ offset
        swing = math.cos(TAU * phase) if walking else 0
        turn('Spine', Quaternion(UP, math.radians(2) * swing))
        for side, sign, p in [('Left', 1, phase), ('Right', -1, (phase + .5) % 1)]:
            travel = pose_leg(side, p, walking, offset)
            turn(side + 'Arm', Quaternion(RIGHT, math.radians(sign * 7 * swing - 2))
                 @ Quaternion((0, 1, 0), sign * math.radians(6)))
            # A relaxed elbow leads the gauntlet slightly forward through the swing.
            elbow = 5 if not walking else 15 - sign * 3 * math.cos(TAU * phase - .35)
            # Keep the wrist near the elbow's path. Open the return arc a
            # few degrees so the relaxed gauntlet clears the hip and sheath.
            inset = 14 - 1.6 * (1 + sign * swing) if walking else 14
            turn(side + 'ForeArm', Quaternion(RIGHT, math.radians(-elbow))
                 @ Quaternion((0, 1, 0), sign * math.radians(inset)))
            # The original sculpt hangs from the collar. Each half yields to its trailing boot.
            drape = 2 if not walking else 4 + 0.38 * max(0, -travel)
            turn(side + 'Cape', Quaternion(RIGHT, math.radians(drape)))

    clips = []
    for name, count, duration in [('Idle', 1, 1), ('Walk', 48, 1.45)]:
        arm.animation_data.action = None
        for bone in bones:
            bone.location = (0, 0, 0)
            bone.rotation_mode = 'QUATERNION'
            bone.rotation_quaternion = (1, 0, 0, 0)
            bone.scale = (1, 1, 1)
        for i in range(count + 1):
            frame((i % count) / count, name == 'Walk')
            t = i / count * round(duration * fps)
            for n in sorted(animated):
                bones[n].keyframe_insert('rotation_quaternion', frame=t, group=n)
            bones['Hips'].keyframe_insert('location', frame=t, group='Hips')
        action = arm.animation_data.action
        action.name = name
        clips.append(action)
    arm.animation_data.action = None
    for bone in bones:
        bone.matrix_basis = Matrix.Identity(4)
    return clips
