// Pitch, markings, goals with nets, stands with crowd, floodlights and sky. Built once per match.
import * as THREE from '../../vendor/three.module.min.js';
import { HL, HW, GOAL_W, GOAL_H, BOX_X, BOX_Z, SIX_X, SIX_Z, PEN_X, CIRCLE_R } from '../sim/constants.js';

function cv(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function pitchCanvas(W, H, quality) {
  const c = cv(W, H);
  const ctx = c.getContext('2d');
  const stripes = 14;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 ? '#3f9a3c' : '#3a8f36';
    ctx.fillRect(0, (i * H) / stripes, W, H / stripes + 1);
  }
  const X = (x) => ((x + HL) / (2 * HL)) * W;
  const Y = (z) => ((z + HW) / (2 * HW)) * H;
  const sx = W / (2 * HL);
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = Math.max(2, W / 330);
  ctx.strokeRect(X(-HL), Y(-HW), X(HL) - X(-HL), Y(HW) - Y(-HW));
  ctx.beginPath(); ctx.moveTo(X(0), Y(-HW)); ctx.lineTo(X(0), Y(HW)); ctx.stroke();
  ctx.beginPath(); ctx.arc(X(0), Y(0), CIRCLE_R * sx, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(X(0), Y(0), 0.35 * sx * 2, 0, Math.PI * 2); ctx.fill();
  for (const side of [-1, 1]) {
    const gx = side * HL;
    // Penalty and six-yard boxes.
    ctx.strokeRect(Math.min(X(gx), X(side * BOX_X)), Y(-BOX_Z), Math.abs(X(side * BOX_X) - X(gx)), (2 * BOX_Z) * (H / (2 * HW)));
    ctx.strokeRect(Math.min(X(gx), X(side * SIX_X)), Y(-SIX_Z), Math.abs(X(side * SIX_X) - X(gx)), (2 * SIX_Z) * (H / (2 * HW)));
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(X(side * PEN_X), Y(0), 2.4 * sx * 0.5 + 2, 0, Math.PI * 2); ctx.fill();
    // Penalty arc outside the box.
    ctx.beginPath();
    ctx.arc(X(side * PEN_X), Y(0), CIRCLE_R * sx, side > 0 ? Math.PI * 0.62 : -Math.PI * 0.38, side > 0 ? Math.PI * 1.38 : Math.PI * 0.38);
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.stroke();
  }
  // Corner arcs.
  for (const [sx2, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    ctx.beginPath();
    const cx = X(sx2 * HL), cy = Y(sz * HW);
    ctx.arc(cx, cy, 1.0 * sx, 0, Math.PI * 2);
    ctx.stroke();
  }
  return c;
}

function netCanvas() {
  const c = cv(128, 128);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 128; i += 16) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 128); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(128, i); ctx.stroke();
  }
  return c;
}

function crowdCanvas() {
  const c = cv(512, 256);
  const ctx = c.getContext('2d');
  const cols = ['#d62828', '#f77f00', '#fcbf49', '#003049', '#eae2b7', '#2a9d8f', '#ffffff', '#6a4c93', '#1d3557'];
  ctx.fillStyle = '#2b2d42';
  ctx.fillRect(0, 0, 512, 256);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = cols[Math.floor(rnd() * cols.length)];
    const x = rnd() * 512, y = rnd() * 256;
    ctx.beginPath(); ctx.arc(x, y, 2 + rnd() * 2.2, 0, Math.PI * 2); ctx.fill();
  }
  return c;
}

function skyCanvas() {
  const c = cv(4, 256);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#2a5f9e');
  g.addColorStop(0.55, '#8fc3ea');
  g.addColorStop(1, '#d9ecf8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  return c;
}

function tex(canvas, repeat) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

// Merge static meshes that share a material and shadow flags into one draw call each.
// The pitch is kept separate (it has its own texture and is the only large mesh).
function mergeStatic(group, keep) {
  group.updateMatrixWorld(true);
  const buckets = new Map();
  for (const child of [...group.children]) {
    if (!child.isMesh || child === keep) continue;
    const key = child.material.uuid + '|' + child.castShadow + '|' + child.receiveShadow;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(child);
  }
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const pos = [], nrm = [], uv = [], index = [];
    let base = 0;
    for (const mesh of list) {
      const g = mesh.geometry.clone();
      g.applyMatrix4(mesh.matrixWorld);
      const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv;
      for (let i = 0; i < p.count; i++) {
        pos.push(p.getX(i), p.getY(i), p.getZ(i));
        if (n) nrm.push(n.getX(i), n.getY(i), n.getZ(i));
        if (t) uv.push(t.getX(i), t.getY(i));
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) index.push(g.index.getX(i) + base);
      else for (let i = 0; i < p.count; i++) index.push(base + i);
      base += p.count;
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (nrm.length) geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    if (uv.length) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(base < 65536 ? new THREE.Uint16BufferAttribute(index, 1) : new THREE.Uint32BufferAttribute(index, 1));
    const first = list[0];
    const merged = new THREE.Mesh(geo, first.material);
    merged.castShadow = first.castShadow;
    merged.receiveShadow = first.receiveShadow;
    for (const mesh of list) { group.remove(mesh); mesh.geometry.dispose(); }
    group.add(merged);
  }
}

// Build the stadium into the scene. quality: { shadows, pitchRes }.
export function buildStadium(scene, quality) {
  const group = new THREE.Group();
  scene.background = tex(skyCanvas());
  scene.background.wrapS = scene.background.wrapT = THREE.ClampToEdgeWrapping;
  const W = quality.pitchRes === 'high' ? 2048 : 1024;
  const H = Math.round(W * (2 * HW) / (2 * HL));
  const pitchTex = tex(pitchCanvas(W, H, quality));
  const pitch = new THREE.Mesh(
    new THREE.PlaneGeometry(2 * HL, 2 * HW),
    new THREE.MeshLambertMaterial({ map: pitchTex })
  );
  pitch.rotation.x = -Math.PI / 2;
  pitch.receiveShadow = true;
  group.add(pitch);

  // Surround and ground.
  const surround = new THREE.Mesh(new THREE.PlaneGeometry(220, 160), new THREE.MeshLambertMaterial({ color: 0x2f6b2c }));
  surround.rotation.x = -Math.PI / 2; surround.position.y = -0.01;
  group.add(surround);

  // Goals with nets.
  const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const netMat = new THREE.MeshBasicMaterial({ map: tex(netCanvas(), [4, 2]), transparent: true, side: THREE.DoubleSide, depthWrite: false });
  for (const side of [-1, 1]) {
    const gx = side * HL;
    const back = gx + side * 2.0;
    const postGeo = new THREE.CylinderGeometry(0.06, 0.06, GOAL_H, 8);
    for (const z of [-GOAL_W / 2, GOAL_W / 2]) {
      const post = new THREE.Mesh(postGeo, white);
      post.position.set(gx, GOAL_H / 2, z); post.castShadow = true; group.add(post);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, GOAL_W, 8), white);
    bar.rotation.x = Math.PI / 2; bar.position.set(gx, GOAL_H, 0); group.add(bar);
    // Back net, roof net, side nets.
    const back_ = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_W, GOAL_H), netMat);
    back_.position.set(back, GOAL_H / 2, 0); back_.rotation.y = Math.PI / 2; group.add(back_);
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(2.0, GOAL_W), netMat);
    roof.rotation.x = -Math.PI / 2; roof.position.set(gx + side, GOAL_H, 0); group.add(roof);
    for (const z of [-GOAL_W / 2, GOAL_W / 2]) {
      const sideNet = new THREE.Mesh(new THREE.PlaneGeometry(2.0, GOAL_H), netMat);
      sideNet.position.set(gx + side, GOAL_H / 2, z); sideNet.rotation.y = 0; group.add(sideNet);
    }
  }

  // Stands on four sides, stepped.
  const crowd = tex(crowdCanvas(), [6, 2]);
  const standMat = new THREE.MeshLambertMaterial({ map: crowd });
  const stepMat = new THREE.MeshLambertMaterial({ color: 0x6d7585 });
  const tiers = 4;
  // Explicit positions: long sides at z = +-(HW + 8), ends at x = +-(HL + 8).
  const standRows = [
    { len: 120, pos: [0, 0, -(HW + 7)], rot: 0 },
    { len: 120, pos: [0, 0, HW + 7], rot: 0 },
    { len: 78, pos: [-(HL + 7), 0, 0], rot: Math.PI / 2 },
    { len: 78, pos: [HL + 7, 0, 0], rot: Math.PI / 2 },
  ];
  for (const r of standRows) {
    for (let i = 0; i < tiers; i++) {
      const h = 1.2 + i * 1.6;
      const d = 4.2;
      const out = i * d;
      const isZ = r.rot === 0;
      const sign = r.pos[2] !== 0 ? Math.sign(r.pos[2]) : Math.sign(r.pos[0]);
      const m = new THREE.Mesh(new THREE.BoxGeometry(isZ ? r.len : d, h, isZ ? d : r.len), i === tiers - 1 ? standMat : stepMat);
      m.position.set(
        isZ ? 0 : r.pos[0] + sign * out,
        h / 2,
        isZ ? r.pos[2] + sign * out : 0
      );
      m.receiveShadow = true;
      m.castShadow = quality.shadows;
      group.add(m);
    }
  }
  // Roof-free floodlight towers at the corners.
  const towerMat = new THREE.MeshLambertMaterial({ color: 0x9aa3b0 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff7d6 });
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 34, 8), towerMat);
    tower.position.set(x * (HL + 22), 17, z * (HW + 20));
    tower.castShadow = true;
    group.add(tower);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(5, 2.4, 1.2), lampMat);
    lamp.position.set(x * (HL + 22), 35, z * (HW + 20));
    group.add(lamp);
  }
  mergeStatic(group, pitch);
  scene.add(group);
  return { group, pitch };
}
