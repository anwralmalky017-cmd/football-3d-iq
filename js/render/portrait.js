// Close-up face cards: a small offscreen 3D render of the player's head and shoulders (GLB head),
// cached per face and kit. Falls back to the drawn portrait when the 3D head or WebGL is not available.
import * as THREE from '../../vendor/three.module.min.js';
import { buildHeadGroup, faceTexture, hasHeadModel, portraitCanvas } from './people.js';

const cache = new Map();
let renderer = null;
let scene = null;
let camera = null;
let glCanvas = null;
let broken = false;

function setup() {
  glCanvas = document.createElement('canvas');
  glCanvas.width = 256;
  glCanvas.height = 256;
  renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(256, 256, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(0.5, 1.2, 1.5);
  scene.add(key);
  camera = new THREE.PerspectiveCamera(26, 1, 0.05, 10);
  camera.position.set(0, 1.72, 1.25);
  camera.lookAt(0, 1.66, 0);
}

function clone(src, size) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  c.getContext('2d').drawImage(src, 0, 0, size, size);
  return c;
}

function render3d(face, kit, size) {
  if (!renderer) setup();
  const group = new THREE.Group();
  const head = buildHeadGroup(face, faceTexture(face));
  group.add(head);
  const shirt = new THREE.MeshLambertMaterial({ color: kit.shirt });
  const trim = new THREE.MeshLambertMaterial({ color: kit.trim });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.28), shirt);
  body.position.set(0, 1.25, 0);
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.2), trim);
  collar.position.set(0, 1.5, 0);
  group.add(body, collar);
  scene.add(group);
  renderer.render(scene, camera);
  const out = document.createElement('canvas');
  out.width = size; out.height = size;
  const ctx = out.getContext('2d');
  // Round badge background in the kit colours, then the 3D figure on top.
  ctx.fillStyle = kit.shirt;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = kit.trim;
  ctx.fillRect(0, size * 0.8, size, size * 0.2);
  ctx.drawImage(glCanvas, 0, 0, size, size);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = size * 0.04;
  ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - ctx.lineWidth, 0, Math.PI * 2); ctx.stroke();
  scene.remove(group);
  shirt.dispose(); trim.dispose();
  return out;
}

// Returns a new canvas (size x size) with the face card for this player.
export function portrait(face, kit, size = 160) {
  if (!hasHeadModel() || broken) return portraitCanvas(face, kit, size);
  const key = JSON.stringify([face, kit.shirt, kit.trim, kit.pattern, size]);
  if (!cache.has(key)) {
    try {
      cache.set(key, render3d(face, kit, size));
    } catch (err) {
      broken = true;
      return portraitCanvas(face, kit, size);
    }
  }
  return clone(cache.get(key), size);
}
