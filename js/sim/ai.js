// AI brain for non-human players: positioning, pressing, passing, shooting, tackling, goalkeeping and restart choices.
import { HL, HW, POST_Z, BOX_X, BOX_Z } from './constants.js';
import { clamp } from '../core/util.js';

// Target per player for this frame, plus simple decisions. Runs inside Match.updatePlayers.
export function aiThink(m, dt) {
  const b = m.ball;
  const owner = b.owner >= 0 ? m.players[b.owner] : null;
  for (let t = 0; t < 2; t++) {
    const human = t === m.humanTeam;
    // Pick up to two chasers per team for loose balls: the nearest outfield players.
    let chasers = [];
    if (!owner || owner.team !== t) {
      const cands = [];
      for (let s = 1; s < 11; s++) {
        const p = m.players[t * 11 + s];
        if (p.removed || p.state === 'tackle' || p.state === 'slide') continue;
        cands.push({ p, d: Math.hypot(p.x - b.x, p.z - b.z) });
      }
      cands.sort((u, v) => u.d - v.d);
      const n = owner ? 1 : 2;
      chasers = cands.slice(0, n).map((c) => c.p.idx);
    }
    for (let s = 0; s < 11; s++) {
      const p = m.players[t * 11 + s];
      if (p.removed || p.human) continue;
      if (s === 0) { aiKeeper(m, p, owner, dt); continue; }
      p.decideT -= dt;
      const ph = m.phase;
      const oppOwner = owner && owner.team !== t;
      if (p.state === 'celebrate' || p.state === 'fall' || p.state === 'slide' || p.state === 'tackle' || p.state === 'kick' || p.state === 'setpiece') continue;
      if (ph === 'restart' && m.restart && m.restart.taker !== p.idx) {
        // Restart: hold a formation spot, outside the restart circle (enforced by Match).
        const pos = m.basePos(t, s, 0, depthOfBall(m), b.z);
        p.tx = pos.x; p.tz = pos.z; p.wantSprint = false;
        continue;
      }
      if (ph === 'restart' && m.restart && m.restart.taker === p.idx) continue;
      if (owner && owner.idx === p.idx) {
        aiOnBall(m, p, dt);
        continue;
      }
      if (chasers.includes(p.idx)) {
        // Press the ball, or the carrier.
        const tx = owner ? owner.x : b.x;
        const tz = owner ? owner.z : b.z;
        const lead = owner ? owner.vx * 0.3 : b.vx * 0.2;
        const leadZ = owner ? owner.vz * 0.3 : b.vz * 0.2;
        p.tx = tx + lead; p.tz = tz + leadZ;
        p.wantSprint = true;
        if (!owner && Math.hypot(p.x - b.x, p.z - b.z) < 1.6 && b.y < 0.6) p.wantSprint = true;
        if (oppOwner || !owner) {
          const d = Math.hypot(p.x - tx, p.z - tz);
          if (d < 1.5 && p.tackleCD <= 0 && owner) tryTackle(m, p, owner);
        }
        continue;
      }
      // Team shape: formation position moved by the ball and by whether we have possession.
      const depth = m.depthOf(t, b.x);
      const hasBall = owner && owner.team === t;
      const shift = hasBall ? 0.08 : oppOwner ? -0.06 : 0;
      const pos = m.basePos(t, s, shift, depth, b.z);
      p.tx = pos.x; p.tz = pos.z;
      p.wantSprint = false;
      if (hasBall && (p.role === 'FW' || p.role === 'MF') && Math.hypot(p.x - pos.x, p.z - pos.z) > 2) p.wantSprint = true;
      if (!hasBall && oppOwner) {
        // Defend the space between the carrier and our goal.
        const gx = -m.att(t) * HL;
        const dx = gx - owner.x, dz = 0 - owner.z;
        const l = Math.hypot(dx, dz) || 1;
        const cover = s === 0 ? 0 : 0.0;
        void cover;
        const gap = Math.min(6, l * 0.35);
        const mx = owner.x + dx / l * gap, mz = owner.z + dz / l * gap;
        const w = 0.6 * pos.z + 0.4 * mz;
        p.tx = clamp(pos.x * 0.65 + mx * 0.35, -HL + 1, HL - 1);
        p.tz = clamp(w, -HW + 1, HW - 1);
      }
      if (!hasBall && !oppOwner && b.owner < 0 && ph === 'play' && b.y < 0.7 && (p.role === 'DF' || p.role === 'MF' || p.role === 'FW')) {
        // Loose ball near: a second chaser may move up.
        if (Math.hypot(p.x - b.x, p.z - b.z) < 10) { p.tx = b.x; p.tz = b.z; p.wantSprint = false; }
      }
    }
    void human;
  }
}

function depthOfBall(m) {
  return m.depthOf(0, m.ball.x);
}

// Keeper: track the ball's lateral position on the goal line, and dive at close shots.
function aiKeeper(m, p, owner, dt) {
  const b = m.ball;
  const a = m.att(p.team);
  const goalX = -a * HL;
  let tz = clamp(b.z * 0.4, -POST_Z, POST_Z);
  let tx = goalX + a * 1.0;
  if (owner && owner.team === p.team) {
    // The keeper has the ball: kick it out (handled as a pass target when it's an AI owner).
    if (owner.idx === p.idx) {
      aiOnBall(m, p, dt);
      return;
    }
  }
  // Come off the line to a loose ball near the box.
  const d = Math.hypot(b.x - goalX, b.z);
  if (b.owner < 0 && d < 20 && Math.abs(b.x - goalX) < 19 && b.y < 1.0) {
    tx = clamp(b.x, goalX + a * 1.0, goalX + a * 16);
    tz = clamp(b.z, -POST_Z, POST_Z);
    if (Math.hypot(p.x - b.x, p.z - b.z) < 2.0 && owner === null) { /* keeper collects via pickup */ }
  }
  p.tx = tx; p.tz = tz; p.wantSprint = false;
  void dt;
}

// Ball carrier decides: shoot if close and clear, pass to a free team-mate, or dribble forward.
function aiOnBall(m, p, dt) {
  p.decideT -= dt;
  if (p.decideT > 0) {
    // Keep dribbling forward toward goal, slowly.
    const a = m.att(p.team);
    const goalX = a * HL;
    const dx = goalX - p.x, dz = -p.z * 0.5;
    const l = Math.hypot(dx, dz) || 1;
    p.tx = p.x + dx / l * 3; p.tz = p.z + dz / l * 3;
    p.wantSprint = false;
    return;
  }
  p.decideT = 0.6 + m.rand() * 0.6;
  const a = m.att(p.team);
  const goalX = a * HL;
  const dGoal = Math.hypot(goalX - p.x, p.z);
  const diffAggr = m.diff.aiAggr;
  const pressure = pressureOn(m, p);
  if (dGoal < 24 && Math.abs(p.z) < 26 && (m.rand() < 0.4 + diffAggr * 0.15 || pressure > 1.4)) {
    const aimZ = clamp((m.rand() - 0.5) * (POST_Z * 1.5), -POST_Z + 0.5, POST_Z - 0.5);
    const power = clamp(0.6 + m.rand() * 0.35 + (p.attrs.shot / 100) * 0.15, 0.55, 1);
    const y = 0.35 + m.rand() * 0.4;
    m.takeShot(p, goalX, aimZ, power, y);
    return;
  }
  // Pass when pressed or when a team-mate is clearly further forward.
  const best = bestPassTarget(m, p);
  if (best && (pressure > 0.9 || best.score > 0.35 || m.rand() < 0.12)) {
    const dist = Math.hypot(best.x - p.x, best.z - p.z);
    m.kickBall(p, best.x + best.vx * 0.35, best.z + best.vz * 0.35, { kind: dist > 24 ? 'cross' : 'pass', lofted: dist > 24, power: 0.8 });
    return;
  }
  // Clear when deep in own half under pressure.
  if (m.depthOf(p.team, p.x) < 0.2 && pressure > 0.9) {
    m.kickBall(p, p.x + a * 22, clamp(-p.z * 0.5, -HW, HW), { kind: 'clear' });
    return;
  }
  // Otherwise carry the ball forward.
  p.tx = p.x + a * 4; p.tz = p.z;
  p.wantSprint = true;
}

function pressureOn(m, p) {
  let n = 0;
  for (let s = 0; s < 11; s++) {
    const q = m.players[(1 - p.team) * 11 + s];
    if (q.removed) continue;
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < 4) n += (4 - d) / 2;
  }
  return n;
}

function bestPassTarget(m, p) {
  let best = null, bs = -1e9;
  const a = m.att(p.team);
  for (let s = 0; s < 11; s++) {
    const q = m.players[p.team * 11 + s];
    if (q.removed || q.idx === p.idx || q.role === 'GK') continue;
    const dx = q.x - p.x, dz = q.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 4 || d > 45) continue;
    let open = 0;
    for (let k = 0; k < 11; k++) {
      const o = m.players[(1 - p.team) * 11 + k];
      if (o.removed) continue;
      const od = Math.hypot(o.x - q.x, o.z - q.z);
      if (od < 4) open -= (4 - od) / 4;
    }
    const forward = (a * dx) / 20;
    const score = forward * 0.5 + open * 0.4 - Math.abs(d - 14) * 0.01 + (q.offside ? -2 : 0);
    if (score > bs) { bs = score; best = { x: q.x, z: q.z, vx: q.vx, vz: q.vz, idx: q.idx, score }; }
  }
  return best;
}

// Attempt a tackle when close to an opponent in possession. Probability depends on difficulty.
function tryTackle(m, p, owner) {
  if (p.tackleCD > 0 || p.state === 'tackle') return;
  if (m.rand() > 0.05 * m.diff.aiAggr * 4) return;
  p.state = 'tackle';
  p.stateT = 0;
  p.tackleCD = 1.4;
  const dx = owner.x - p.x, dz = owner.z - p.z;
  const l = Math.hypot(dx, dz) || 1;
  p.facing = Math.atan2(dx, dz);
  p.tackleDirX = dx / l;
  p.tackleDirZ = dz / l;
}

// Restart kicks for AI takers. Returns { kind, power, x, z, lofted } or { shot:true, goalX, z, power, y }.
export function aiRestartKick(m, r, taker) {
  const t = taker.team;
  const a = m.att(t);
  const opts = [];
  for (let s = 1; s < 11; s++) {
    const q = m.players[t * 11 + s];
    if (q.removed || q.idx === taker.idx) continue;
    const near = 1 - Math.min(1, Math.hypot(q.x - r.x, q.z - r.z) / 40);
    const forward = (a * (q.x - r.x)) / 30;
    opts.push({ q, score: near * 0.6 + forward * 0.5 + m.rand() * 0.3 });
  }
  opts.sort((u, v) => v.score - u.score);
  const pick = opts[0] ? opts[0].q : null;
  if (r.type === 'kickoff') {
    if (pick) return { kind: 'pass', power: 0.8, x: pick.x, z: pick.z, lofted: false };
    return { kind: 'pass', power: 0.8, x: 0, z: 0, lofted: false };
  }
  if (r.type === 'goalkick') {
    return { kind: 'clear', power: 1, x: r.x + a * 30, z: clamp(-r.z * 0.4 + (m.rand() - 0.5) * 16, -HW + 2, HW - 2), lofted: true };
  }
  if (r.type === 'throwin') {
    if (pick) return { kind: 'throw', power: 0.7, x: pick.x, z: pick.z, lofted: false };
    return { kind: 'throw', power: 0.7, x: r.x, z: r.z - Math.sign(r.z) * 10, lofted: false };
  }
  if (r.type === 'corner') {
    return { kind: 'cross', power: 1, x: a * (HL - 8), z: (m.rand() - 0.5) * 8, lofted: true };
  }
  // Free kick: shoot when in range and the wall is not too tight.
  const goalX = a * HL;
  const dGoal = Math.hypot(goalX - r.x, r.z);
  if (dGoal < 26 && m.rand() < 0.35 + m.diff.aiAggr * 0.1) {
    return { shot: true, goalX, z: (m.rand() - 0.5) * POST_Z * 1.5, power: 0.75, y: 0.5 };
  }
  if (pick) return { kind: 'pass', power: 0.8, x: pick.x, z: pick.z, lofted: dGoal < 40 && m.rand() < 0.3 };
  return { kind: 'clear', power: 0.9, x: r.x + a * 16, z: r.z, lofted: true };
}

// Penalty aim for the AI taker: a corner away from the keeper's likely guess, with some error.
export function aiPenaltyAim(m, taker) {
  const z = (m.rand() < 0.5 ? -1 : 1) * (2.4 + m.rand() * 1.0);
  return { z, power: 0.75 + m.rand() * 0.15, y: 0.5 + m.rand() * 0.6 };
}
void BOX_X; void BOX_Z;
