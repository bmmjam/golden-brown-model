import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { createLandscape, heightAt, sunDirection, walkRadius } from './landscape.js';
import { makeFooting } from './footing.js';
import { makeMantle } from './mantle.js';
import { unlockSound, footstep, armourShift } from './movement-audio.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ============================================================
//  Рендерер, сцена, камера
// ============================================================
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.74;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, .1, 11000);
const valley = await createLandscape(scene, renderer, camera);
const pmrem = new THREE.PMREMGenerator(renderer);
const wind = {value:0};

// ============================================================
//  Постобработка: bloom + тёплый грейд, виньетка, зерно
// ============================================================
const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(renderer.getPixelRatio());
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.15, 0.52, 1.16);
composer.addPass(bloom);
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: wind, uRes: { value: new THREE.Vector2(innerWidth, innerHeight) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
    float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + uTime) * 43758.5453); }
    void main(){
      vec2 d = vUv - 0.5;
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // тёплый грейд: тени чуть в коричневый, света в золото
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(c, c * vec3(1.06, 0.98, 0.86), 0.34);
      c += vec3(0.005, 0.006, 0.009) * (1.0 - l);
      c = mix(vec3(l), c, 0.98);
      float v = (1.0 - smoothstep(0.25, 0.95, length(d * vec2(1.0, 0.85))));
      c *= mix(0.83, 1.0, v);
      c += (rnd(vUv * uRes) - 0.5) * 0.004;
      gl_FragColor = vec4(c, 1.0);
    }`,
});
composer.addPass(grade);
composer.addPass(new OutputPass());

// ============================================================
//  Рыцарь и анимации, меч в ножнах
// ============================================================
const loadingEl = document.getElementById('loading');
const startEl = document.getElementById('start');
const overlay = document.getElementById('overlay');
const draco = new DRACOLoader().setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
const loader = new GLTFLoader().setDRACOLoader(draco);

const reviewing=new URLSearchParams(location.search).has('motion');
let locomotion;
const KNIGHT_SCALE = 1.1;
// Distance covered by one full two-step cycle of the exported Walk clip.
const STRIDE = 1.0 * KNIGHT_SCALE;
const player = {
  root: new THREE.Group(), mixer: null, actions: {}, ready: false,
  pos: new THREE.Vector3(0, heightAt(0, 0), 0), vel: new THREE.Vector3(), yaw: Math.PI, walkSpeed: 0,
};
scene.add(player.root);
if(reviewing){
  player.pos.set(-28,heightAt(-28,-142),-142);
  player.yaw = 0;
  // A clear view of both soles is important for comparing contact and toe-off.
  scene.getObjectByName('Flowering meadow').visible=false;
}

// Spruit Sunrise, Greg Zaal / Poly Haven (CC0). Use the measured outdoor light
// on the steel, with a subtler fill on the surrounding terrain and stone.
const armourEnvironment = import('three/addons/loaders/RGBELoader.js')
  .then(({ RGBELoader }) => new RGBELoader().loadAsync('./assets/spruit-sunrise.hdr'))
  .then(panorama => {
    const reflection = pmrem.fromEquirectangular(panorama).texture;
    reflection.name = 'Low sun over grassland';
    scene.environment = reflection;
    scene.environmentIntensity = .48;
    panorama.dispose();
    return reflection;
  })
  .catch(() => null);
const sunriseYaw = THREE.MathUtils.degToRad(35.5) - Math.atan2(sunDirection.z, sunDirection.x);
const textureAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

loader.load('./assets/knight.glb?v=travel-grip', async (gltf) => {
  const model = gltf.scene;
  model.traverse((o) => {
    if (o.name === 'Sword') o.visible = false; // меч остаётся в ножнах на бедре
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true;
      const m = o.material;
      armourEnvironment.then(reflection => {
        if (!reflection || !m.isMeshStandardMaterial) return;
        m.envMap = reflection;
        m.envMapRotation.y = sunriseYaw;
        m.envMapIntensity = m.name === 'Mantle silk' ? .68 : 1.25;
        m.needsUpdate = true;
      });
      for (const map of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap]) {
        if (map) map.anisotropy = textureAnisotropy;
      }
      o.frustumCulled = false;
    }
  });
  model.scale.multiplyScalar(KNIGHT_SCALE); // рыцарь крупнее: ~2 м
  player.root.add(model);
  player.mixer = new THREE.AnimationMixer(model);
  for (const name of ['Idle', 'Walk']) {
    const clip = THREE.AnimationClip.findByName(gltf.animations, name);
    player.actions[name] = player.mixer.clipAction(clip).play();
  }
  player.actions.Walk.setEffectiveWeight(0);
  player.walkSpeed = STRIDE / player.actions.Walk.getClip().duration;
  player.mixer.update(0);
  player.root.position.copy(player.pos); player.root.rotation.y = player.yaw;
  player.root.updateMatrixWorld(true);
  let armour, cloth;
  model.traverse(o => {
    if (o.isSkinnedMesh && o.material.name === 'Material_0') armour = o;
    if (o.isSkinnedMesh && o.material.name === 'Mantle silk') cloth = o;
  });
  player.footing = makeFooting(armour, heightAt, player.root);
  player.mantle = makeMantle(cloth, model, armour);
  try {
    const { makeLocomotion } = await import('./motion-review.js?v=walking-only');
    locomotion = await makeLocomotion(player, KNIGHT_SCALE, reviewing);
  } catch (error) {
    console.error('Ошибка загрузки записей движения', error);
    if (reviewing) {
      loadingEl.textContent = 'Не удалось загрузить варианты движения. Обновите страницу.';
      return;
    }
  }
  if (reviewing) {
    camYaw = 1.38; camPitch = .055; camDist = 4.1;
    document.querySelector('#normal-link').hidden = false;
    document.querySelector('#motion-link').hidden = true;
  }
  player.ready = true;
  loadingEl.textContent = '';
  startEl.textContent = 'нажмите, чтобы начать';
}, (xhr) => {
  if (xhr.total) loadingEl.textContent = `рыцарь ${Math.round(xhr.loaded / xhr.total * 100)}%`;
}, (err) => { loadingEl.textContent = 'ошибка загрузки модели'; console.error(err); });

// ============================================================
//  Управление: WASD + мышь
// ============================================================
const keys = {};
const CAM_MIN = 1.3, CAM_MAX = 7.5;
let camYaw = 0, camPitch = 0.09, camDist = 5.5, started = false, debug = false, stepPhase = 0;
addEventListener('keydown', (e) => { keys[e.code] = true; });
addEventListener('keyup', (e) => { keys[e.code] = false; });
overlay.addEventListener('click', (e) => { if (e.target.closest('a')) return; if (player.ready) { unlockSound(); renderer.domElement.requestPointerLock(); } });
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === renderer.domElement;
  overlay.classList.toggle('hidden', locked);
  started = locked;
  if (!locked) for (const key of Object.keys(keys)) delete keys[key];
});
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  camYaw -= e.movementX * 0.0022; camPitch = THREE.MathUtils.clamp(camPitch + e.movementY * 0.0018, -0.45, 0.95);
});
addEventListener('wheel', (e) => { camDist = THREE.MathUtils.clamp(camDist * (1 + e.deltaY * 0.0012), CAM_MIN, CAM_MAX); });
function inputDir() {
  const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  return new THREE.Vector3(r, 0, -f).normalize();
}

// ============================================================
//  Цикл
// ============================================================
const clock = new THREE.Clock();
let sceneTime = 0;
const camPos = new THREE.Vector3(), camTarget = new THREE.Vector3(), tmp = new THREE.Vector3();
function updatePlayer(dt) {
  if (!player.ready) return;
  const dir = started || debug ? inputDir() : new THREE.Vector3();
  const moving = dir.lengthSq() > 0;
  const previousSpeed = player.vel.length();
  let turn = 0, headingError = 0;
  if (moving) {
    const target = Math.atan2(dir.x, dir.z);
    const difference = target - player.yaw;
    headingError = Math.atan2(Math.sin(difference), Math.cos(difference));
    // Take shorter turning steps at speed. As the back foot unloads, the
    // character can pivot quickly enough to respond to a reversed input.
    const turnRate = THREE.MathUtils.lerp(7.5, 3.6, THREE.MathUtils.smoothstep(previousSpeed, .8, 3.4));
    turn = THREE.MathUtils.clamp(headingError, -turnRate * dt, turnRate * dt);
    player.yaw += turn;
  }
  const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
  const grade = (heightAt(player.pos.x + .45 * fx, player.pos.z + .45 * fz)
    - heightAt(player.pos.x - .45 * fx, player.pos.z - .45 * fz)) / .9;
  const strideScale = 1 - .40 * THREE.MathUtils.smoothstep(Math.abs(grade), .035, .86);
  const travelSpeed = (locomotion?.speed() ?? player.walkSpeed) * strideScale;
  const alignment = THREE.MathUtils.smoothstep(Math.cos(headingError - turn), -.25, .92);
  const targetSpeed = moving ? travelSpeed * alignment : 0;
  const acceleration = targetSpeed < previousSpeed ? 10.5 : 6.8;
  const change = THREE.MathUtils.clamp(targetSpeed - previousSpeed, -acceleration * dt, acceleration * dt);
  player.vel.set(fx, 0, fz).multiplyScalar(previousSpeed + change);
  const oldX = player.pos.x, oldZ = player.pos.z;
  player.pos.addScaledVector(player.vel, dt);
  valley.collide(player.pos);
  const r = Math.hypot(player.pos.x, player.pos.z);
  if (r > walkRadius) { player.pos.x *= walkRadius / r; player.pos.z *= walkRadius / r; }
  player.pos.y = heightAt(player.pos.x, player.pos.z);
  player.root.position.copy(player.pos);
  player.root.rotation.y = player.yaw;
  const distance = Math.hypot(player.pos.x - oldX, player.pos.z - oldZ);
  const speed = dt > 0 ? distance / dt : 0;
  const walk = player.actions.Walk;
  let weight;
  // The boots also cover an arc under the hips while pivoting on the spot.
  const stepDistance = Math.hypot(distance / strideScale, .15 * turn);
  const sample = locomotion?.sample(dt, dt > 0 ? stepDistance / dt : 0, stepDistance);
  if(sample)weight=sample.weight;
  else{
    weight=THREE.MathUtils.smoothstep(speed/player.walkSpeed,0,.8);
    walk.setEffectiveWeight(weight).setEffectiveTimeScale(speed/player.walkSpeed);
    player.actions.Idle.setEffectiveWeight(1-weight);
    if(!moving&&speed===0)walk.time=0;
  }
  player.footing.restore();
  player.mixer.update(dt);
  const legReach = stepDistance > 0 ? Math.min(strideScale, distance / stepDistance) : strideScale;
  player.footing.fit(player.pos.y, sample, legReach, grade, dt);
  const phase = sample?.phase ?? walk.time / walk.getClip().duration;
  // The heel comes down at .45/.95 of Walk. The opposite arm passes the
  // torso earlier in each half-stride, while its overlapping plates slide.
  if ((started || debug) && weight>.30) {
    const strength=THREE.MathUtils.clamp(speed/player.walkSpeed,0,1);
    const pan=.19*Math.cos(player.yaw-camYaw);
    const contact=Math.floor((phase+.05)*2)%2;
    if (contact!==Math.floor((stepPhase+.05)*2)%2) {
      footstep(.50+.50*strength,contact?-pan:pan);
      player.steps=(player.steps||0)+1;
    }
    const swing=Math.floor((phase+.28)*2)%2;
    if (swing!==Math.floor((stepPhase+.28)*2)%2) armourShift(strength,swing?pan:-pan);
  }
  stepPhase = phase;
}
// Камера: колесо плавно приближает от общего плана до крупного «через плечо»
let camDistSmooth = camDist;
function updateCamera(dt) {
  camDistSmooth += (camDist - camDistSmooth) * (1 - Math.exp(-dt * 6));
  const z = THREE.MathUtils.clamp((camDistSmooth - CAM_MIN) / (CAM_MAX - CAM_MIN), 0, 1); // 0 — вплотную, 1 — далеко
  const H = KNIGHT_SCALE * 1.85;
  const focusY = reviewing ? H * .52 : THREE.MathUtils.lerp(H * 0.86, H * 0.74, z);     // вблизи — уровень плеч и шлема
  const shoulder = THREE.MathUtils.lerp(0.62, 0.35, z) * KNIGHT_SCALE;
  camera.fov = THREE.MathUtils.lerp(38, 46, z); camera.updateProjectionMatrix();
  const head = tmp.copy(player.pos).add(new THREE.Vector3(0, focusY, 0));
  const yaw = camYaw, pitch = camPitch;
  const back = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const desired = head.clone().addScaledVector(back, camDistSmooth).addScaledVector(right, shoulder);
  const gy = heightAt(desired.x, desired.z) + 0.3;
  if (desired.y < gy) desired.y = gy;
  const lookAt = head.clone().addScaledVector(right, shoulder * 0.85);
  // лёгкое покачивание камеры в такт шагам
  const bob = Math.sin(stepPhase * Math.PI * 2) * 0.005 * player.vel.length();
  const k = 1 - Math.exp(-dt * 9);
  if (camPos.lengthSq() === 0) { camPos.copy(desired); camTarget.copy(lookAt); }
  camPos.lerp(desired, k); camTarget.lerp(lookAt, k);
  camera.position.copy(camPos); camera.position.y += bob; camera.lookAt(camTarget);
}
function updateWorld(dt) {
  sceneTime += dt;
  const t = sceneTime;
  wind.value = t;
  if (player.ready) player.mantle(dt, t, player);
  valley.update(player.pos, t);
}
function frame() {
  const dt = Math.min(clock.getDelta(), 1 / 20);
  updatePlayer(dt);
  updateCamera(dt);
  updateWorld(dt);
  composer.render(dt);
  requestAnimationFrame(frame);
}
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  grade.uniforms.uRes.value.set(innerWidth, innerHeight);
});
window.__game = { player, camera, renderer, composer, scene, setView(y, p, d) { camYaw = y; camPitch = p; camDist = d; }, debugStart() { debug = true; },
  tick(dt, n = 1) { for (let i = 0; i < n; i++) { updatePlayer(dt); updateCamera(dt); updateWorld(dt); } composer.render(dt); } };
frame();
