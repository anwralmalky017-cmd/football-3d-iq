// On-screen controls for touch (joystick, action buttons) plus keyboard for desktop testing.
// onButton(name, down) receives pass | shoot | tackle | switch. Sprint is read from state.sprint.
const KEYS = {
  KeyE: 'pass', Space: 'shoot', KeyF: 'tackle', KeyQ: 'switch',
};

export function createControls(root, onButton) {
  const state = { mx: 0, mz: 0, sprint: false };
  const held = new Set();

  // Joystick: fixed base at the bottom-left, knob follows the thumb.
  const zone = document.createElement('div');
  zone.className = 'stick-zone';
  const base = document.createElement('div');
  base.className = 'stick-base';
  const knob = document.createElement('div');
  knob.className = 'stick-knob';
  base.appendChild(knob);
  zone.appendChild(base);
  root.appendChild(zone);
  const R = 56;
  const DEAD = 0.16;
  let pid = null, ox = 0, oy = 0;
  const setKnob = (dx, dy) => { knob.style.transform = `translate(${dx}px, ${dy}px)`; };
  const moveTo = (x, y) => {
    let dx = x - ox, dy = y - oy;
    const len = Math.hypot(dx, dy);
    if (len > R) { dx = (dx / len) * R; dy = (dy / len) * R; }
    setKnob(dx, dy);
    // Radial dead zone: a small thumb wobble gives no movement, and the rest is rescaled to 0..1
    // so diagonals feel the same as straight directions.
    const r = Math.hypot(dx, dy) / R;
    if (r < DEAD) { state.mx = 0; state.mz = 0; return; }
    const k = (r - DEAD) / (1 - DEAD) / r;
    state.mx = (dx / R) * k;
    state.mz = (dy / R) * k;
  };
  const stickEnd = (e) => {
    if (e.pointerId !== pid) return;
    pid = null; state.mx = 0; state.mz = 0; setKnob(0, 0);
  };
  zone.addEventListener('pointerdown', (e) => {
    pid = e.pointerId;
    zone.setPointerCapture(pid);
    const r = base.getBoundingClientRect();
    ox = r.left + r.width / 2; oy = r.top + r.height / 2;
    moveTo(e.clientX, e.clientY);
    e.preventDefault();
  });
  zone.addEventListener('pointermove', (e) => { if (e.pointerId === pid) moveTo(e.clientX, e.clientY); });
  zone.addEventListener('pointerup', stickEnd);
  zone.addEventListener('pointercancel', stickEnd);

  // Action buttons. Sprint is a hold button that only sets state.sprint.
  const buttons = [];
  const makeButton = (name, label, cls) => {
    const b = document.createElement('button');
    b.className = 'act ' + cls;
    b.textContent = label;
    b.setAttribute('aria-label', label);
    const down = (e) => {
      e.preventDefault();
      b.classList.add('on');
      if (name === 'sprint') state.sprint = true;
      else onButton(name, true);
    };
    const up = (e) => {
      if (e) e.preventDefault();
      b.classList.remove('on');
      if (name === 'sprint') state.sprint = false;
      else onButton(name, false);
    };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointerleave', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    root.appendChild(b);
    buttons.push(b);
    return b;
  };
  makeButton('shoot', 'تسديد', 'shoot');
  makeButton('pass', 'تمرير', 'pass');
  makeButton('tackle', 'استلام', 'tackle');
  makeButton('switch', 'تبديل لاعب', 'switch');
  makeButton('sprint', 'ركض', 'sprint');

  // Keyboard fallback: arrows or WASD to move, Space shoot, E pass, F tackle, Q switch, Shift sprint.
  const onKeyDown = (e) => {
    if (e.target && e.target.tagName === 'INPUT') return;
    const moveKeys = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] };
    if (moveKeys[e.code]) { held.add(e.code); recalcKeys(); e.preventDefault(); return; }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { state.sprint = true; return; }
    const name = KEYS[e.code];
    if (name && !e.repeat) { onButton(name, true); e.preventDefault(); }
  };
  const onKeyUp = (e) => {
    if (held.has(e.code)) { held.delete(e.code); recalcKeys(); }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') state.sprint = false;
    const name = KEYS[e.code];
    if (name) onButton(name, false);
  };
  function recalcKeys() {
    let x = 0, z = 0;
    const map = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] };
    for (const k of held) { x += map[k][0]; z += map[k][1]; }
    if (!held.size) { if (!pid) { state.mx = 0; state.mz = 0; } return; }
    state.mx = Math.max(-1, Math.min(1, x));
    state.mz = Math.max(-1, Math.min(1, z));
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  return {
    state,
    show(on) {
      zone.style.display = on ? '' : 'none';
      for (const b of buttons) b.style.display = on ? '' : 'none';
    },
    destroy() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      zone.remove();
      for (const b of buttons) b.remove();
    },
  };
}
