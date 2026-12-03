// Players and ball: canvas-drawn faces and kit textures, low-poly humanoid rigs with simple animation.
import * as THREE from '../../vendor/three.module.min.js';

const texCache = new Map();

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Draws facial features centred on (cx, cy). u = scale in pixels per face unit.
export function drawFeatures(ctx, f, cx, cy, u) {
  const eyeY = cy - 8 * u;
  const eyeX = 17 * u * f.eyeGap;
  const er = 4.2 * u * f.eyeSize;
  // Eyes: white, iris, dark pupil.
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#fbfbf7';
    ctx.beginPath(); ctx.ellipse(cx + s * eyeX, eyeY, er * 1.35, er * 0.9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = f.eyeColor;
    ctx.beginPath(); ctx.arc(cx + s * eyeX, eyeY, er * 0.62, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(cx + s * eyeX, eyeY, er * 0.3, 0, Math.PI * 2); ctx.fill();
    // Brows.
    ctx.strokeStyle = 'rgba(30,20,15,0.9)';
    ctx.lineWidth = Math.max(1, 2.2 * u * f.browThick);
    ctx.beginPath();
    ctx.moveTo(cx + s * eyeX - er * 1.6, eyeY - er * 2.2);
    ctx.quadraticCurveTo(cx + s * eyeX, eyeY - er * 3.3, cx + s * eyeX + er * 1.6, eyeY - er * 2.0);
    ctx.stroke();
  }
  // Nose.
  ctx.strokeStyle = 'rgba(70,35,20,0.55)';
  ctx.lineWidth = Math.max(1, 1.6 * u);
  ctx.beginPath();
  ctx.moveTo(cx, eyeY + er * 0.5);
  ctx.quadraticCurveTo(cx + 3 * u * f.noseW, cy + 6 * u, cx + 2.5 * u * f.noseW, cy + 9 * u);
  ctx.quadraticCurveTo(cx, cy + 11 * u, cx - 2.5 * u * f.noseW, cy + 9 * u);
  ctx.stroke();
  // Mouth.
  const mY = cy + 26 * u, mW = 13 * u * f.mouthW;
  ctx.strokeStyle = '#5a2320';
  ctx.lineWidth = Math.max(1, 2 * u);
  ctx.beginPath();
  ctx.moveTo(cx - mW, mY);
  ctx.quadraticCurveTo(cx, mY + f.smile * 7 * u, cx + mW, mY);
  ctx.stroke();
  if (f.smile > 0) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(cx, mY + 2 * u, mW * 0.7, 2.2 * u, 0, 0, Math.PI); ctx.fill();
  }
  if (f.beard && f.beard !== 'none') {
    ctx.fillStyle = f.beardColor || f.hairColor;
    ctx.globalAlpha = f.beard === 'stubble' ? 0.45 : 0.9;
    if (f.beard === 'moustache') {
      ctx.beginPath(); ctx.ellipse(cx, mY - 5 * u, mW * 0.9, 3.2 * u, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - 24 * u, cy + 12 * u);
      ctx.quadraticCurveTo(cx, cy + (f.beard === 'goatee' ? 52 : 44) * u, cx + 24 * u, cy + 12 * u);
      ctx.quadraticCurveTo(cx + 18 * u, mY + 4 * u, cx, mY + 2 * u);
      ctx.quadraticCurveTo(cx - 18 * u, mY + 4 * u, cx - 24 * u, cy + 12 * u);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (f.freckles) {
    ctx.fillStyle = 'rgba(120,60,30,0.55)';
    for (let i = 0; i < 9; i++) {
      const fx = cx + (((i * 37) % 17) - 8) * u * 1.1, fy = cy + (((i * 23) % 9) - 1) * u * 1.1;
      ctx.beginPath(); ctx.arc(fx, fy, 1.2 * u, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (f.glasses) {
    ctx.strokeStyle = '#222';
    ctx.lineWidth = Math.max(1, 1.6 * u);
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.arc(cx + s * eyeX, eyeY, er * 1.9, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(cx - eyeX + er * 1.9, eyeY); ctx.lineTo(cx + eyeX - er * 1.9, eyeY); ctx.stroke();
  }
}

// Head texture for a sphere. Front of the sphere is at u=0.25, so features sit at x=64 of 256.
function headCanvas(face) {
  const c = canvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = face.skin;
  ctx.fillRect(0, 0, 256, 256);
  // Shade the sides a little so the head looks round.
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.12)'); g.addColorStop(0.5, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = face.hairColor;
  if (face.hairStyle === 'afro') { ctx.beginPath(); ctx.ellipse(128, 40, 150, 90, 0, 0, Math.PI * 2); ctx.fill(); }
  else if (face.hairStyle === 'bald') { ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(0, 0, 256, 44); }
  else if (face.hairStyle === 'long') { ctx.fillRect(0, 0, 256, 70); ctx.fillRect(0, 0, 42, 150); ctx.fillRect(214, 0, 42, 150); }
  else if (face.hairStyle === 'mohawk') { ctx.fillRect(100, 0, 56, 80); }
  else if (face.hairStyle === 'curly') { ctx.beginPath(); ctx.ellipse(128, 30, 140, 60, 0, 0, Math.PI * 2); ctx.fill(); }
  else { ctx.fillRect(0, 0, 256, face.hairStyle === 'buzz' ? 52 : 66); }
  drawFeatures(ctx, face, 64, 120, 1.25);
  return c;
}

// GLB head (Head, Eyes, HairCap meshes) shared by every player. Null until setHeadModel succeeds;
// the sphere head is the fallback.
export const HEAD_SCALE = 1.5;
let headGeos = null;
let frontBox = null;

// Moves the three parts into one shared frame (head centre at the origin, face towards +z).
export function setHeadModel(geos) {
  if (headGeos) return true;
  if (!geos || !geos.Head || !geos.Eyes || !geos.HairCap) return false;
  for (const k of ['Head', 'Eyes', 'HairCap']) geos[k].translate(0, 0.0237, -0.00935);
  headGeos = geos;
  frontBox = frontUvBox(geos.Head);
  return true;
}

export function hasHeadModel() {
  return !!headGeos;
}

// Bounds of the front of the head (normal facing +z): model x/y range and the matching UV range.
function frontUvBox(geo) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
  const b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, u0: 1e9, u1: -1e9, v0: 1e9, v1: -1e9 };
  for (let i = 0; i < pos.count; i++) {
    if (nor.getZ(i) < 0.8) continue;
    const x = pos.getX(i), y = pos.getY(i), u = uv.getX(i), v = uv.getY(i);
    b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x);
    b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
    b.u0 = Math.min(b.u0, u); b.u1 = Math.max(b.u1, u);
    b.v0 = Math.min(b.v0, v); b.v1 = Math.max(b.v1, v);
  }
  return b;
}

// Skin texture for the GLB head: paints brows, nose, mouth, beard and freckles into the front UV area.
function headFaceCanvas(face) {
  const W = 512;
  const c = canvas(W, W);
  const ctx = c.getContext('2d');
  const b = frontBox;
  const s = (b.u1 - b.u0) * W / (b.x1 - b.x0); // pixels per model unit
  const px = (x) => b.u0 * W + (x - b.x0) * s;
  const py = (y) => (1 - b.v0) * W - (y - b.y0) * (b.v1 - b.v0) * W / (b.y1 - b.y0);
  ctx.fillStyle = face.skin;
  ctx.fillRect(0, 0, W, W);
  const eyeY = 0.052, eyeX = 0.027, mY = eyeY - 0.1;
  if (face.beard && face.beard !== 'none') {
    ctx.fillStyle = face.beardColor || face.hairColor;
    ctx.globalAlpha = face.beard === 'stubble' ? 0.4 : 0.92;
    ctx.beginPath();
    if (face.beard === 'moustache') {
      ctx.ellipse(px(0), py(mY + 0.018), 0.03 * s, 0.008 * s, 0, 0, Math.PI * 2);
    } else {
      const chin = face.beard === 'goatee' ? -0.15 : -0.128;
      ctx.moveTo(px(-0.05), py(eyeY - 0.03));
      ctx.quadraticCurveTo(px(0), py(chin), px(0.05), py(eyeY - 0.03));
      ctx.quadraticCurveTo(px(0.03), py(mY + 0.01), px(0), py(mY + 0.012));
      ctx.quadraticCurveTo(px(-0.03), py(mY + 0.01), px(-0.05), py(eyeY - 0.03));
    }
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = 'rgba(30,20,15,0.9)';
  ctx.lineWidth = Math.max(2, 0.009 * s * face.browThick);
  for (const sg of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(px(sg * eyeX - 0.02), py(eyeY + 0.03));
    ctx.quadraticCurveTo(px(sg * eyeX), py(eyeY + 0.052), px(sg * eyeX + 0.02), py(eyeY + 0.036));
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(70,35,20,0.45)';
  ctx.lineWidth = Math.max(1.5, 0.004 * s);
  ctx.beginPath();
  ctx.moveTo(px(0), py(eyeY - 0.02));
  ctx.quadraticCurveTo(px(0.006 * face.noseW), py(eyeY - 0.06), px(0.009 * face.noseW), py(eyeY - 0.068));
  ctx.quadraticCurveTo(px(0), py(eyeY - 0.074), px(-0.009 * face.noseW), py(eyeY - 0.068));
  ctx.stroke();
  ctx.strokeStyle = '#5a2320';
  ctx.lineWidth = Math.max(2, 0.006 * s);
  ctx.beginPath();
  const mW = 0.03 * face.mouthW;
  ctx.moveTo(px(-mW), py(mY));
  ctx.quadraticCurveTo(px(0), py(mY - face.smile * 0.012), px(mW), py(mY));
  ctx.stroke();
  if (face.freckles) {
    ctx.fillStyle = 'rgba(120,60,30,0.55)';
    for (let i = 0; i < 9; i++) {
      const fx = (((i * 37) % 17) - 8) * 0.0045, fy = eyeY - 0.03 + (((i * 23) % 9) - 1) * 0.0045;
      ctx.beginPath(); ctx.arc(px(fx), py(fy), 0.0035 * s, 0, Math.PI * 2); ctx.fill();
    }
  }
  return c;
}

const skinMats = new WeakMap();
function skinMaterial(tex) {
  if (!skinMats.has(tex)) skinMats.set(tex, new THREE.MeshLambertMaterial({ map: tex }));
  return skinMats.get(tex);
}

export function faceTexture(face) {
  const key = (headGeos ? 'glb:' : 'sphere:') + JSON.stringify(face);
  if (texCache.has(key)) return texCache.get(key);
  const t = new THREE.CanvasTexture(headGeos ? headFaceCanvas(face) : headCanvas(face));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 2;
  texCache.set(key, t);
  return t;
}

// Shirt, shorts and socks texture. Number is printed on the body; the pattern follows the kit.
function kitCanvas(kit, number) {
  const c = canvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = kit.shirt;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = kit.trim;
  if (kit.pattern === 'stripes') { for (let x = 0; x < 256; x += 64) ctx.fillRect(x + 16, 0, 28, 256); }
  if (kit.pattern === 'halves') ctx.fillRect(0, 0, 128, 256);
  if (kit.pattern === 'hoops') { for (let y = 40; y < 256; y += 72) ctx.fillRect(0, y, 256, 24); }
  // Big number with an outline in the trim colour so it reads at phone size.
  const txt = String(number);
  const size = txt.length > 1 ? 150 : 200;
  ctx.font = 'bold ' + size + 'px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.12;
  ctx.strokeStyle = kit.trim === kit.number ? kit.shirt : kit.trim;
  ctx.strokeText(txt, 128, 136);
  ctx.fillStyle = kit.number;
  ctx.fillText(txt, 128, 136);
  return c;
}

export function kitTexture(kit, number) {
  const key = 'kit:' + kit.shirt + kit.trim + kit.pattern + kit.number + number;
  if (texCache.has(key)) return texCache.get(key);
  const t = new THREE.CanvasTexture(kitCanvas(kit, number));
  t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t);
  return t;
}

// Badge portrait for lists and lineups: circle with the kit colours and the face.
export function portraitCanvas(face, kit, size = 160) {
  const c = canvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = kit.shirt;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = kit.trim;
  ctx.fillRect(0, size * 0.78, size, size * 0.22);
  ctx.fillStyle = face.skin;
  ctx.beginPath(); ctx.ellipse(size / 2, size * 0.44, size * 0.27, size * 0.31, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = face.hairColor;
  if (face.hairStyle === 'afro') { ctx.beginPath(); ctx.ellipse(size / 2, size * 0.27, size * 0.36, size * 0.26, 0, 0, Math.PI * 2); ctx.fill(); }
  else if (face.hairStyle !== 'bald') { ctx.beginPath(); ctx.ellipse(size / 2, size * 0.3, size * 0.28, size * 0.16, 0, Math.PI, 0); ctx.fill(); }
  drawFeatures(ctx, face, size / 2, size * 0.46, size / 160 * 1.05);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = size * 0.04;
  ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - ctx.lineWidth, 0, Math.PI * 2); ctx.stroke();
  return c;
}

const mats = new Map();
function mat(color, extra) {
  const key = color + JSON.stringify(extra || {});
  if (!mats.has(key)) mats.set(key, new THREE.MeshLambertMaterial(Object.assign({ color }, extra || {})));
  return mats.get(key);
}

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const sphereGeo = new THREE.SphereGeometry(1, 16, 12);

function part(w, h, d, material, shadow = true) {
  const m = new THREE.Mesh(boxGeo, material);
  m.scale.set(w, h, d);
  m.castShadow = shadow;
  return m;
}

// Head group in body space: GLB parts (skin, eyes, hair, glasses) when loaded, else the sphere head.
export function buildHeadGroup(face, faceTex) {
  const g = new THREE.Group();
  if (!headGeos) {
    const head = new THREE.Mesh(sphereGeo, new THREE.MeshLambertMaterial({ map: faceTex }));
    head.scale.set(0.155, 0.17, 0.155);
    head.castShadow = true;
    g.add(head);
    g.position.set(0, 1.66, 0);
    return g;
  }
  g.position.set(0, 1.72, 0);
  g.scale.setScalar(HEAD_SCALE);
  g.add(new THREE.Mesh(headGeos.Head, skinMaterial(faceTex)));
  g.add(new THREE.Mesh(headGeos.Eyes, mat(face.eyeColor)));
  if (face.hairStyle !== 'bald') {
    const hair = new THREE.Mesh(headGeos.HairCap, mat(face.hairColor));
    if (face.hairStyle === 'afro' || face.hairStyle === 'curly') hair.scale.setScalar(1.14);
    g.add(hair);
  }
  if (face.glasses) {
    const rim = new THREE.TorusGeometry(0.02, 0.0035, 6, 16);
    for (const s of [-1, 1]) {
      const r = new THREE.Mesh(rim, mat('#202020'));
      r.position.set(s * 0.027, 0.052, 0.105);
      g.add(r);
    }
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

export const PLAYER_SCALE = 1.4;

// Build a humanoid rig for one player. kit is the team or goalkeeper kit.
export function buildHuman(p, kit, faceTex) {
  const root = new THREE.Group();
  const model = new THREE.Group();
  root.add(model);
  const kitTex = kitTexture(kit, p.data ? p.data.number : 1);
  // Players are drawn PLAYER_SCALE times bigger than the physics body so they read on a phone.
  model.scale.setScalar(PLAYER_SCALE);
  const shirt = new THREE.MeshLambertMaterial({ map: kitTex });
  const shorts = mat(kit.shorts);
  const socks = mat(kit.socks);
  const skin = mat(p.data.face.skin);
  const boot = mat('#151515');
  const head = buildHeadGroup(p.data.face, faceTex);
  model.add(head);
  const hips = new THREE.Group(); hips.position.set(0, 0.92, 0); model.add(hips);
  const pelvis = part(0.38, 0.22, 0.24, shorts); pelvis.position.set(0, 0.03, 0); hips.add(pelvis);
  const torso = part(0.42, 0.56, 0.26, shirt); torso.position.set(0, 0.42, 0); model.add(torso);
  const legs = {};
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * 0.1, 0.92, 0); model.add(hip);
    const thigh = part(0.16, 0.42, 0.17, shorts, false); thigh.position.set(0, -0.21, 0); hip.add(thigh);
    const knee = new THREE.Group(); knee.position.set(0, -0.42, 0); hip.add(knee);
    const shin = part(0.13, 0.4, 0.14, socks, false); shin.position.set(0, -0.2, 0); knee.add(shin);
    const bt = part(0.15, 0.1, 0.25, boot, false); bt.position.set(0, -0.44, 0.05); knee.add(bt);
    legs[s] = { hip, knee };
  }
  const arms = {};
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * 0.29, 1.38, 0); model.add(sh);
    const up = part(0.12, 0.34, 0.12, shirt, false); up.position.set(0, -0.17, 0); sh.add(up);
    const fa = new THREE.Group(); fa.position.set(0, -0.34, 0); sh.add(fa);
    const low = part(0.1, 0.3, 0.1, skin, false); low.position.set(0, -0.15, 0); fa.add(low);
    arms[s] = { sh, fa };
  }
  root.userData = { model, head, hips, torso, legs, arms, phase: Math.random() * 6, lastState: '', shirtMat: shirt, kitTex };
  root.traverse((o) => { if (o.isMesh && o.castShadow !== false) o.castShadow = true; });
  return root;
}

export function animateHuman(root, p, dt, time) {
  const u = root.userData;
  const { model, legs, arms } = u;
  const sp = Math.hypot(p.vx, p.vz);
  const st = p.state;
  let swing = 0;
  u.phase += dt * (2.4 + sp * 0.5);
  if (st === 'run' || st === 'setpiece' || st === 'stumble') {
    const amp = Math.min(0.95, sp * 0.11 + 0.04);
    swing = Math.sin(u.phase * 2.2) * amp;
  }
  const lerpTo = (o, k, v) => { o.rotation.x += (v - o.rotation.x) * Math.min(1, dt * k); };
  const kickSide = p.kickSide || 1;
  const sT = p.stateT || 0;
  if (st === 'kick') {
    const k = Math.min(1, sT / 0.12);
    lerpTo(legs[kickSide].hip, 40, -1.3 * k);
    lerpTo(legs[-kickSide].hip, 20, 0.2);
  } else {
    lerpTo(legs[1].hip, 14, swing);
    lerpTo(legs[-1].hip, 14, -swing);
    lerpTo(legs[1].knee, 14, Math.max(0, -swing) * 0.8);
    lerpTo(legs[-1].knee, 14, Math.max(0, swing) * 0.8);
  }
  const up = st === 'celebrate' ? -2.7 + Math.sin(time * 14 + u.phase) * 0.12 : null;
  for (const s of [-1, 1]) {
    if (up !== null) lerpTo(arms[s].sh, 10, up);
    else lerpTo(arms[s].sh, 10, -swing * 0.8 * s * -1 * 0.8);
    arms[s].sh.rotation.z += ((st === 'celebrate' ? 0.4 * s : 0.06 * s) - arms[s].sh.rotation.z) * Math.min(1, dt * 8);
    arms[s].fa.rotation.x += ((st === 'celebrate' ? 0 : -0.3) - arms[s].fa.rotation.x) * Math.min(1, dt * 8);
  }
  // Body poses.
  let rx = 0, rz = 0, y = 0;
  if (st === 'slide') { rx = 0.95; y = -0.5; }
  else if (st === 'tackle') { rx = 0.5; y = -0.2; }
  else if (st === 'fall') { rx = -1.45; y = -0.7; }
  else if (st === 'dive') {
    rz = (p.diveX || 0) * -1.05;
    rx = 0.1;
    y = -0.5;
    for (const s of [-1, 1]) lerpTo(arms[s].sh, 14, 0);
  } else if (st === 'celebrate') { y = Math.abs(Math.sin(time * 7 + u.phase)) * 0.08; }
  else if (st === 'stumble') { rx = 0.35; }
  model.rotation.x += (rx - model.rotation.x) * Math.min(1, dt * 10);
  model.rotation.z += (rz - model.rotation.z) * Math.min(1, dt * 10);
  model.position.y += (y - model.position.y) * Math.min(1, dt * 10);
  if (st === 'dive') {
    arms[1].sh.rotation.z = 2.6; arms[-1].sh.rotation.z = -2.6;
  }
  // Leaning into the run.
  u.hips.rotation.z = 0;
}

// Textured ball with black patches.
let ballTexture = null;
export function ballMesh() {
  if (!ballTexture) {
    const c = canvas(128, 128);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#f7f7f2';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#1b1b1b';
    const spots = [[20, 30], [64, 14], [106, 34], [40, 70], [88, 78], [20, 104], [106, 100], [64, 112]];
    for (const [x, y] of spots) { ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill(); }
    ballTexture = new THREE.CanvasTexture(c);
    ballTexture.colorSpace = THREE.SRGBColorSpace;
  }
  const geo = new THREE.SphereGeometry(0.3, 16, 12);
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: ballTexture }));
  m.castShadow = true;
  return m;
}
