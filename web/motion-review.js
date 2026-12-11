import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// These clips use the same skeleton, with the old glove and boot pivots.
function fitJointTracks(animations, sourceRig) {
  const locked = new Set();
  const wrists = new Map();
  for (const side of ['Left', 'Right']) {
    for (const joint of ['Hand', 'Foot', 'ToeBase']) locked.add(side + joint + '.position');
    const hand = sourceRig.getObjectByName(side + 'Hand');
    wrists.set(hand.name + '.quaternion', hand.quaternion);
  }
  const rotation = new THREE.Quaternion();
  for (const clip of animations) {
    // All translations on these six joints are fixed bind offsets. Use the
    // receiving skeleton's actual cuff centres, including during crossfades.
    clip.tracks = clip.tracks.filter(track => !locked.has(track.name));
    for (const track of clip.tracks) {
      const neutral = wrists.get(track.name);
      if (!neutral) continue;
      track.values = track.values.slice();
      for (let i = 0; i < track.values.length; i += 4) {
        rotation.fromArray(track.values, i);
        const angle = neutral.angleTo(rotation);
        if (angle < 1e-6) continue;
        const excursion = .23 * Math.tanh(.35 * angle / .23);
        rotation.slerp(neutral, 1 - excursion / angle).normalize().toArray(track.values, i);
      }
    }
  }
}

// Each stride is the travel between successive left-foot contacts in the take,
// scaled to this rig. Both clips start five percent past left heel contact.
export async function makeLocomotion(player, scale, reviewing) {
  const { animations, scene } = await new GLTFLoader().loadAsync('./assets/full-body-gaits.glb?v=walking-only');
  fitJointTracks(animations, scene);
  function action(name, moving = true) {
    const clip = THREE.AnimationClip.findByName(animations, name);
    const result = player.mixer.clipAction(clip).setEffectiveWeight(0).play();
    result.paused = moving;
    return result;
  }
  const styles = [
    { label: 'Походный шаг', walk: action('MeasuredWalk'), stride: 1.54 * scale },
    { label: 'Быстрый шаг', walk: action('FreeWalk'), stride: 1.49 * scale },
  ];
  const walkBlend = styles.map(() => 0);
  const idle = action('QuietIdle', false);
  player.actions.Idle.setEffectiveWeight(0);
  player.actions.Walk.setEffectiveWeight(0);
  let selected = 0, phase = 0;
  try { if (localStorage.getItem('golden-brown-travel-walk') === '2') selected = 1; } catch {}
  const mix = styles.map((_, i) => Number(i === selected));
  const panel = document.querySelector('#motion-review'), readout = panel.querySelector('output');
  if (reviewing) {
    const buttons = styles.map((s, i) => {
      const button = document.createElement('button');
      button.textContent = (i + 1) + ' · ' + s.label;
      button.setAttribute('aria-pressed', String(i === selected));
      button.onclick = () => select(i);
      panel.querySelector('nav').append(button);
      return button;
    });
    function select(i) {
      selected = i;
      buttons.forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
      try { localStorage.setItem('golden-brown-travel-walk', String(i + 1)); } catch {}
    }
    window.addEventListener('keydown', e => {
      if (!e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[12]$/.test(e.code)) select(Number(e.code.slice(-1)) - 1);
    });
    panel.hidden = false;
  }
  const walkSpeed = s => s.stride / s.walk.getClip().duration;
  return {
    speed() { return walkSpeed(styles[selected]); },
    sample(dt, speed, distance) {
      let stride = 0, movingWeight = 0;
      const ease = 1 - Math.exp(-dt * 9);
      for (const [i, s] of styles.entries()) {
        mix[i] += (Number(i === selected) - mix[i]) * ease;
        const pace = walkSpeed(s);
        // Turning from rest can reach walking cadence in a single frame.
        // Let the pose settle into and out of the stride independently of the
        // distance-driven footfalls and the response to directional input.
        const target = Math.min(1, speed / (.8 * pace));
        walkBlend[i] += THREE.MathUtils.clamp(target - walkBlend[i], -dt / .22, dt / .30);
        const moving = THREE.MathUtils.smoothstep(walkBlend[i], 0, 1);
        const weight = mix[i] * moving;
        s.walk.setEffectiveWeight(weight);
        stride += mix[i] * s.stride;
        movingWeight += weight;
      }
      idle.setEffectiveWeight(1 - movingWeight);
      phase = (phase + distance / stride) % 1;
      for (const s of styles) s.walk.time = phase * s.walk.getClip().duration;
      if (reviewing) {
        const state = movingWeight < .2 ? 'Стойка' : 'Шаг';
        if (readout.textContent !== state) readout.textContent = state;
      }
      return { phase, weight: movingWeight, stance: .60 };
    }
  };
}
