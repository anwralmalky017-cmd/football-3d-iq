// Three.js view of a Match: scene wiring, broadcast camera, player and ball meshes, quality auto-adapt.
import * as THREE from '../../vendor/three.module.min.js';
import { HL, HW } from '../sim/constants.js';
import { buildStadium } from './stadium.js';

const _v = new THREE.Vector3();
import { buildHuman, animateHuman, faceTexture, ballMesh } from './people.js';

const QUALITY = {
  high: { pixel: 1.75, shadows: true, shadowSize: 2048, pitchRes: 'high', aa: true },
  mid: { pixel: 1.5, shadows: true, shadowSize: 1024, pitchRes: 'low', aa: false },
  low: { pixel: 1, shadows: false, shadowSize: 512, pitchRes: 'low', aa: false },
};
const ORDER = ['low', 'mid', 'high'];

export function createView(canvas, opts = {}) {
  const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  let level = opts.quality || 'mid';
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: QUALITY[level].aa,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x9fcdea, 160, 320);
  const camera = new THREE.PerspectiveCamera(42, 2, 0.5, 600);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x3c6e37, 1.05);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff4e0, 1.25);
  sun.position.set(-40, 70, -30);
  sun.castShadow = true;
  sun.shadow.camera.left = -80; sun.shadow.camera.right = 80;
  sun.shadow.camera.top = 60; sun.shadow.camera.bottom = -60;
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 220;
  sun.shadow.bias = -0.0006;
  scene.add(sun);
  scene.add(sun.target);

  const stadium = buildStadium(scene, { shadows: QUALITY[level].shadows, pitchRes: QUALITY[level].pitchRes });
  const ball = ballMesh();
  scene.add(ball);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.75, 24),
    new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.9, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.visible = false;
  scene.add(ring);

  let rigs = [];
  let match = null;
  let camX = 0, camZ = 0, camTarget = new THREE.Vector3();
  let frameAvg = 16, slowT = 0, fastT = 0, lastW = 0, lastH = 0;
  let camMode = opts.camera === 'close' ? 'close' : 'broadcast';

  function applyQuality() {
    const q = QUALITY[level];
    renderer.setPixelRatio(Math.min(dpr, q.pixel));
    renderer.shadowMap.enabled = q.shadows;
    sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    scene.traverse((o) => {
      if (o.material) o.material.needsUpdate = true;
      if (o.isMesh) { o.castShadow = q.shadows && o.userData.castOk !== false; o.receiveShadow = q.shadows; }
    });
  }

  function resize() {
    const w = canvas.clientWidth || 844, h = canvas.clientHeight || 390;
    if (w === lastW && h === lastH) return;
    lastW = w; lastH = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function clearRigs() {
    for (const r of rigs) scene.remove(r.root);
    rigs = [];
  }

  // Build meshes for the match's players. teams: [teamDef0, teamDef1].
  function setMatch(m, teams) {
    match = m;
    clearRigs();
    for (const p of m.players) {
      const team = teams[p.team];
      const kit = p.role === 'GK' ? team.gk : team.kit;
      const root = buildHuman(p, kit, faceTexture(p.data.face));
      scene.add(root);
      rigs.push({ p, root });
    }
    applyQuality();
    camX = 0; camZ = 0;
  }

  function setQuality(q) {
    if (!QUALITY[q]) return;
    level = q;
    applyQuality();
  }

  // Frame pacing: step quality down when frames are slow, up when fast.
  function adapt(dtMs) {
    frameAvg = frameAvg * 0.95 + dtMs * 0.05;
    if (frameAvg > 26) { slowT += dtMs; fastT = 0; }
    else if (frameAvg < 15) { fastT += dtMs; slowT = 0; }
    else { slowT = 0; fastT = 0; }
    const idx = ORDER.indexOf(level);
    if (slowT > 3500 && idx > 0) { level = ORDER[idx - 1]; slowT = 0; frameAvg = 16; applyQuality(); }
    if (fastT > 15000 && idx < ORDER.length - 1 && opts.allowUp !== false) { level = ORDER[idx + 1]; fastT = 0; frameAvg = 16; applyQuality(); }
  }

  function updateCamera(dt) {
    if (!match) return;
    const b = match.ball;
    // Look-ahead: aim a little in front of the ball's direction of travel so the play has room to develop.
    const ahead = camMode === 'close' ? 0.25 : 0.7;
    const tx = Math.max(-HL + 12, Math.min(HL - 12, b.x * 0.8 + b.vx * ahead));
    const tz = Math.max(-HW + 4, Math.min(HW - 4, b.z * (camMode === 'close' ? 0.9 : 0.4) + b.vz * ahead * 0.6));
    // Smoothed follow: position eases a little slower than the look target so the shot does not jerk.
    const k = 1 - Math.exp(-dt * 2.2);
    camX += (tx - camX) * k;
    camZ += (tz - camZ) * k;
    if (camMode === 'close') {
      // Close camera: low dolly behind the ball from the near touchline, so faces are readable.
      camera.position.set(camX, 4.2, camZ + 9.5);
      camTarget.set(camX, 1.3, camZ - 1);
    } else {
      // Broadcast: lower and closer than before, with a shallower downward angle (less top-down tilt).
      // Narrower lens and a stand-side position: the players are drawn at roughly twice the size of the old view.
      camera.position.set(camX * 0.9, 7.5 + Math.abs(camX) * 0.02, (HW + 5) - Math.abs(camZ) * 0.05);
      camTarget.set(camX, 1.2, camZ);
    }
    const fovWant = camMode === 'close' ? 42 : 34;
    if (camera.fov !== fovWant) { camera.fov = fovWant; camera.updateProjectionMatrix(); }
    camera.lookAt(camTarget);
  }

  // World point to CSS pixels on the canvas, for HTML labels over players.
  function project(x, y, z, out) {
    camera.updateMatrixWorld();
    _v.set(x, y, z).project(camera);
    const w = canvas.clientWidth || 844, h = canvas.clientHeight || 390;
    const o = out || { x: 0, y: 0, visible: false };
    o.x = (_v.x * 0.5 + 0.5) * w;
    o.y = (-_v.y * 0.5 + 0.5) * h;
    o.visible = _v.z > -1 && _v.z < 1;
    return o;
  }

  function setCamera(mode) {
    camMode = mode === 'close' ? 'close' : 'broadcast';
  }

  // Draw one frame. m: match. dt: seconds since last frame. t: total seconds.
  function render(m, dt, t) {
    if (m !== match) setMatch(m, opts.teams);
    resize();
    adapt(dt * 1000);
    for (const r of rigs) {
      const p = r.p;
      r.root.visible = !p.removed;
      r.root.position.set(p.x, 0, p.z);
      r.root.rotation.y = p.facing;
      animateHuman(r.root, p, dt, t);
    }
    ball.position.set(match.ball.x, Math.max(0.3, match.ball.y), match.ball.z);
    const spin = Math.hypot(match.ball.vx, match.ball.vz) * dt * 3;
    ball.rotation.x += spin;
    const hp = match.humanIdx >= 0 ? match.players[match.humanIdx] : null;
    ring.visible = !!hp && !hp.removed;
    if (hp) ring.position.set(hp.x, 0.03, hp.z);
    updateCamera(dt);
    renderer.render(scene, camera);
  }

  return {
    render, setMatch, setQuality, setCamera, resize, scene, camera, project,
    get quality() { return level; },
    dispose() { clearRigs(); renderer.dispose(); },
    stadium,
  };
}
