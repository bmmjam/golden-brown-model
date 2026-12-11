import * as THREE from 'three';

const up = new THREE.Vector3(0, 1, 0);

// Extract the support envelope of each rigid sabaton from the actual sculpt.
// Different edge points become the lowest point on a camber or during toe-off.
function shoeShape(mesh, foot, root) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const joint = mesh.skeleton.bones.indexOf(foot);
  const points = [];
  for (let i = 0; i < position.count; i++) {
    if (skinIndex.getX(i) === joint && skinWeight.getX(i) > .95) {
      points.push(mesh.localToWorld(mesh.getVertexPosition(i, new THREE.Vector3())));
    }
  }
  const picked = new Set();
  for (const grade of [0, .22, .55, 1, 2, 4]) {
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8;
      const gx = grade * Math.cos(angle), gz = grade * Math.sin(angle);
      let min = Infinity, bottom;
      for (const p of points) {
        const height = p.y - gx * p.x - gz * p.z;
        if (height < min) { min = height; bottom = p; }
      }
      picked.add(bottom);
    }
  }
  // The toe joint is angled differently from the sculpted toe cap. Measure the
  // heel-to-tip axis in the neutral shoe before applying the first terrain pose.
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(root.quaternion);
  points.sort((a, b) => a.dot(forward) - b.dot(forward));
  const axis = new THREE.Vector3();
  const count = Math.max(1, Math.round(points.length * .09));
  for (let i = 0; i < count; i++) axis.add(points[points.length - 1 - i]).sub(points[i]);
  const neutral = foot.getWorldQuaternion(new THREE.Quaternion()).invert();
  const level = axis.clone(); level.y = 0;
  level.normalize().applyQuaternion(neutral);
  axis.normalize().applyQuaternion(neutral);
  return { sole: [...picked].map(p => foot.worldToLocal(p.clone())), axis, level };
}

export function makeFooting(mesh, heightAt, root) {
  const skeleton = mesh.skeleton, hips = skeleton.getBoneByName('Hips');
  const forward = new THREE.Vector3(), lateral = new THREE.Vector3();
  const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3();
  const basis = new THREE.Matrix4();

  // Orient the shin's hinge across the leg. A shortest-arc correction to
  // an already twisted mocap shin leaves the greave spinning around its axis.
  function hingeFrame(along, across, result) {
    z.copy(along).normalize();
    x.copy(across).addScaledVector(z, -across.dot(z)).normalize();
    y.crossVectors(z, x);
    return result.setFromRotationMatrix(basis.makeBasis(x, y, z));
  }
  const bindMatrix = bone => skeleton.boneInverses[skeleton.bones.indexOf(bone)].clone().invert();
  const legs = ['Left', 'Right'].map(side => {
    const bone = name => skeleton.getBoneByName(side + name);
    const thigh = bone('UpLeg'), shin = bone('Leg'), foot = bone('Foot');
    const sign = side === 'Left' ? 1 : -1;
    const shape = shoeShape(mesh, foot, root);
    const neutral = foot.getWorldQuaternion(new THREE.Quaternion()).premultiply(root.quaternion.clone().invert());
    const toe = shape.axis.clone().applyQuaternion(neutral);
    neutral.premultiply(new THREE.Quaternion().setFromAxisAngle(up, sign * .05 - Math.atan2(toe.x, toe.z)));
    const shinBind = bindMatrix(shin), along = new THREE.Vector3().setFromMatrixPosition(bindMatrix(foot))
      .sub(new THREE.Vector3().setFromMatrixPosition(shinBind));
    const shinRotation = new THREE.Quaternion();
    shinBind.decompose(new THREE.Vector3(), shinRotation, new THREE.Vector3());
    const hingeToShin = hingeFrame(along, new THREE.Vector3(1, 0, 0), new THREE.Quaternion()).invert().multiply(shinRotation);
    return {
      thigh, shin, foot, ...shape, sign, neutral, hingeToShin,
      heading: new THREE.Vector3(), across: new THREE.Vector3(), scale: new THREE.Vector3(),
      anchor: new THREE.Vector3(), anchored: false,
      hip: new THREE.Vector3(), knee: new THREE.Vector3(), ankle: new THREE.Vector3(),
      target: new THREE.Vector3(), orientation: new THREE.Quaternion(),
      followers: [['Poleyn', shin, .50], ['TassetTop', thigh, .18],
        ['TassetUpper', thigh, .18], ['Tasset', thigh, .19],
        ['TassetLower', thigh, .19], ['TassetHem', thigh, .15]]
        .map(([name, driver, weight]) => ({ bone: bone(name), driver, weight })),
    };
  });
  const animated = new Map(), hipPosition = hips.position.clone();
  for (const leg of legs) {
    for (const bone of [leg.thigh, leg.shin, leg.foot, ...leg.followers.map(f => f.bone)]) {
      animated.set(bone, bone.quaternion.clone());
    }
  }
  const v = new THREE.Vector3(), direction = new THREE.Vector3(), pole = new THREE.Vector3();
  const joint = new THREE.Vector3(), normal = new THREE.Vector3();
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const q = new THREE.Quaternion(), parent = new THREE.Quaternion(), tilt = new THREE.Quaternion();
  const pitch = new THREE.Quaternion(), bank = new THREE.Quaternion();
  const start = new THREE.Vector3();
  let bodyOffset = 0;
  const fraction = new THREE.Quaternion();

  function aim(bone, from, to) {
    q.setFromUnitVectors(a.copy(from).normalize(), b.copy(to).normalize());
    bone.getWorldQuaternion(tilt);
    bone.parent.getWorldQuaternion(parent);
    bone.quaternion.copy(parent.invert()).multiply(q).multiply(tilt);
    bone.updateWorldMatrix(false, false);
  }
  function solveKnee(leg, drop) {
    start.copy(leg.hip); start.y += drop;
    direction.subVectors(leg.target, start);
    const d = THREE.MathUtils.clamp(direction.length(), Math.abs(leg.upper-leg.lower)+.0001, leg.upper+leg.lower-.0001);
    direction.normalize();
    // Keep knee flexion in the sagittal plane of the boot even on a camber.
    pole.crossVectors(direction, leg.across).normalize();
    const along = (leg.upper ** 2 - leg.lower ** 2 + d*d) / (2*d);
    joint.copy(start).addScaledVector(direction, along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, leg.upper ** 2 - along ** 2)));
  }

  function seatSole(leg) {
    const {target, orientation} = leg;
    const anklePitch = THREE.MathUtils.clamp(leg.groundPitch, leg.shinPitch - .53, leg.shinPitch + .53);
    // The heel may fold behind the knee in the air. When loaded, the shoe
    // rolls over the visible toe, with its bearing fixed in the hinge plane.
    const free = THREE.MathUtils.smoothstep(leg.clearance, .02, .13);
    const footPitch = THREE.MathUtils.clamp(anklePitch, -1.02 - free*.64, .61);
    orientation.copy(root.quaternion).multiply(leg.neutral);
    orientation.premultiply(pitch.setFromAxisAngle(leg.across, -footPitch));
    v.copy(leg.axis).applyQuaternion(orientation);
    orientation.premultiply(bank.setFromAxisAngle(v, leg.camber));
    let surface = -Infinity;
    for (const local of leg.sole) {
      v.copy(local).multiply(leg.scale).applyQuaternion(orientation);
      surface = Math.max(surface, heightAt(target.x+v.x, target.z+v.z)-v.y);
    }
    // On a steep bank, preserve room between the pelvis and a lifted
    // heel. Otherwise the two-bone knee plane becomes singular at the hip.
    const headroom = Math.max(.028, leg.hip.y + bodyOffset - .36*(leg.upper+leg.lower) - surface);
    target.y = surface + Math.min(leg.clearance, headroom) + .003;
    const reach = leg.upper + leg.lower - .004;
    const horizontal = (target.x - leg.hip.x) ** 2 + (target.z - leg.hip.z) ** 2;
    return target.y + Math.sqrt(Math.max(0, reach*reach-horizontal)) - leg.hip.y;
  }

  return {
    restore() {
      hips.position.copy(hipPosition);
      for (const [bone, rotation] of animated) bone.quaternion.copy(rotation);
    },
    fit(groundY, sample, strideScale, grade, dt) {
      hipPosition.copy(hips.position);
      for (const [bone, rotation] of animated) rotation.copy(bone.quaternion);
      root.updateMatrixWorld(true);
      forward.set(0, 0, 1).applyQuaternion(root.quaternion);
      lateral.set(forward.z, 0, -forward.x);
      // Anticipate the height of the next downhill contact instead of
      // dropping the whole body only when the leading leg runs out of reach.
      hips.getWorldPosition(v);
      const hipGround = heightAt(v.x, v.z) - groundY;
      const relaxedDrop = hipGround - Math.min(.18, Math.abs(grade) * .34 * strideScale);
      for (const [index, leg] of legs.entries()) {
        const { thigh, shin, foot, hip, knee, ankle, target, orientation } = leg;
        thigh.getWorldPosition(hip); shin.getWorldPosition(knee); foot.getWorldPosition(ankle);
        foot.getWorldQuaternion(orientation); foot.getWorldScale(leg.scale);
        const heading = v.copy(leg.level).applyQuaternion(orientation);
        const clipPitch = Math.asin(THREE.MathUtils.clamp(heading.y, -1, 1));
        const shank = v.subVectors(ankle, knee);
        leg.shinPitch = Math.atan2(shank.dot(forward), -shank.y);
        // Keep the captured heel roll but use a fixed toe heading. Projecting
        // yaw from a near-vertical swinging toe previously produced half-turns.
        leg.heading.copy(forward).applyAxisAngle(up, leg.sign * .05);
        leg.across.crossVectors(up, leg.heading);
        orientation.copy(root.quaternion).multiply(leg.neutral);
        orientation.premultiply(pitch.setFromAxisAngle(leg.across, -clipPitch));

        target.copy(ankle);
        const reachForward = v.subVectors(ankle, hip).dot(forward);
        target.addScaledVector(forward, reachForward * (strideScale - 1));
        const phase = ((sample?.phase ?? 0) + (index === 0 ? .05 : .55)) % 1;
        const support = sample ? phase / sample.stance : 0;
        // Hold the foot through loaded midstance. Let heel strike and toe-off
        // translate the ankle, and release a stale anchor during a sharp turn.
        const loaded = sample?.weight > .8 && support > .12 && support < .78;
        if (loaded) {
          if (!leg.anchored || Math.hypot(target.x-leg.anchor.x, target.z-leg.anchor.z) > .14) leg.anchor.copy(target);
          const lock = THREE.MathUtils.smoothstep(support, .12, .28) * (1 - THREE.MathUtils.smoothstep(support, .58, .78));
          target.x = THREE.MathUtils.lerp(target.x, leg.anchor.x, lock);
          target.z = THREE.MathUtils.lerp(target.z, leg.anchor.z, lock);
        }
        leg.anchored = loaded;

        const dx = (heightAt(target.x + .14, target.z) - heightAt(target.x - .14, target.z)) / .28;
        const dz = (heightAt(target.x, target.z + .14) - heightAt(target.x, target.z - .14)) / .28;
        const slope = dx * forward.x + dz * forward.z;
        const camber = dx * lateral.x + dz * lateral.z;
        const groundInfluence = 1 - .66 * THREE.MathUtils.smoothstep(Math.abs(clipPitch), .16, .80);
        leg.groundPitch = clipPitch + groundInfluence * Math.atan(slope);
        leg.camber = THREE.MathUtils.clamp(Math.atan(camber), -.12, .12);
        let flatBottom = Infinity;
        for (const local of leg.sole) {
          v.copy(local).multiply(leg.scale).applyQuaternion(orientation);
          flatBottom = Math.min(flatBottom, ankle.y + v.y);
        }
        const swing = sample ? (phase - sample.stance) / (1 - sample.stance) : .5;
        const free = THREE.MathUtils.smoothstep(swing, 0, .13) * (1 - THREE.MathUtils.smoothstep(swing, .87, 1));
        // A recorded toe can already be leaving the ground during the nominal
        // support window. Only draw a boot down if its sole is near the floor.
        const clearance = Math.max(0, flatBottom - groundY);
        const release = THREE.MathUtils.smoothstep(clearance, .035, .105);
        const lift = clearance * Math.max(free, release) * (.4 + .6 * strideScale);
        // Uphill terrain behind a descending runner already lifts the trailing
        // heel. Preserve clearance without adding the whole rise twice.
        const rearRise = Math.max(0, heightAt(target.x, target.z) - groundY);
        leg.clearance = Math.max(lift * .40, lift - rearRise * free);
        leg.upper = hip.distanceTo(knee); leg.lower = knee.distanceTo(ankle);
      }
      // The boot's pitch changes its ground contact, and that contact changes
      // the shin angle. Refine once against the posed shin before placing bones.
      let pelvisDrop;
      for (let pass = 0; pass < 2; pass++) {
        const reachLimit = Math.min(0, seatSole(legs[0]), seatSole(legs[1]));
        const desired = Math.min(relaxedDrop, reachLimit);
        pelvisDrop = Math.min(reachLimit, THREE.MathUtils.lerp(bodyOffset, desired, 1-Math.exp(-dt*16)));
        if (pass === 0) {
          for (const leg of legs) {
            solveKnee(leg, pelvisDrop);
            v.subVectors(leg.target, joint);
            leg.shinPitch = Math.atan2(v.dot(forward), -v.y);
          }
        }
      }
      bodyOffset = pelvisDrop;
      hips.getWorldPosition(v); v.y += pelvisDrop;
      hips.position.copy(hips.parent.worldToLocal(v));
      hips.updateWorldMatrix(false, false);
      for (const leg of legs) {
        const { thigh, shin, foot, hip, knee, target, orientation } = leg;
        solveKnee(leg, pelvisDrop);
        aim(thigh, v.subVectors(knee, hip), normal.subVectors(joint, start));
        shin.getWorldPosition(knee);
        hingeFrame(direction.subVectors(target, knee), leg.across, q).multiply(leg.hingeToShin);
        thigh.getWorldQuaternion(parent);
        shin.quaternion.copy(parent.invert()).multiply(q);
        shin.updateWorldMatrix(false, false);
        shin.getWorldQuaternion(parent);
        foot.quaternion.copy(parent.invert()).multiply(orientation);
        for (const { bone, driver, weight } of leg.followers) {
          q.copy(animated.get(driver)).invert().multiply(driver.quaternion);
          bone.quaternion.multiply(fraction.identity().slerp(q, weight));
        }
      }
    },
  };
}
