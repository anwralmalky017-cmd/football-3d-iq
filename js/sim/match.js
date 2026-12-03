// Match engine: physics, rules, restarts, fouls, offside, penalties and the clock.
// Pure logic (no DOM, no three.js) so it can be tested in Node. Renderer and UI read its state and events.

import { HL, HW, GOAL_W, GOAL_H, POST_Z, BALL_R, CIRCLE_R, BOX_X, BOX_Z, SIX_X, PEN_X, GRAVITY, ROLL_DECEL, KICKOFF_CD, PICKUP_R } from './constants.js';
import { mulberry32, clamp, randomGauss } from '../core/util.js';
import { FORMATIONS, DIFFICULTY } from '../data/teams.js';
import { aiThink, aiRestartKick, aiPenaltyAim } from './ai.js';

const STAT_KEYS = ['shots', 'onTarget', 'passes', 'passOk', 'fouls', 'tackles', 'corners', 'yellow', 'red', 'goals', 'possession', 'saves'];

function newStats() {
  const s = {};
  for (const k of STAT_KEYS) s[k] = 0;
  return s;
}

export class Match {
  // cfg: { seed, halfSeconds, extraSeconds, knockout, humanTeam (0|1|-1), difficulty, mode ('match'|'shoot'|'pass'),
  //        teams: [{id,name,kit}], lineups: [[11 players],[11 players]], benches: [[...],[...]],
  //        formations: ['4-4-2','4-4-2'], tactics: [{press:'medium', line:'mid'}, ...] }
  constructor(cfg) {
    this.cfg = cfg;
    this.rng = mulberry32((cfg.seed >>> 0) || 1);
    this.mode = cfg.mode || 'match';
    this.humanTeam = cfg.humanTeam === undefined ? 0 : cfg.humanTeam;
    this.diff = DIFFICULTY[cfg.difficulty] || DIFFICULTY.normal;
    this.halfSeconds = cfg.halfSeconds || 180;
    this.extraSeconds = cfg.extraSeconds || 60;
    this.knockout = !!cfg.knockout;
    this.time = 0;
    this.half = 1;
    this.clock = this.halfSeconds;
    this.score = [0, 0];
    this.atk0 = 1;
    this.phase = 'restart';
    this.phaseT = 0;
    this.restart = null;
    this.endPending = false;
    this.shootoutMode = false;
    this.penLive = null;
    this.events = [];
    this.actions = [];
    this.holds = { pass: null, shoot: null, tackle: null, switch: null };
    this.input = { mx: 0, mz: 0, sprint: false };
    this.stats = [newStats(), newStats()];
    this.pstats = [];
    this.lastKickTeam = -1;
    this.offsideFlagged = false;
    this.targetZone = null;
    this.trainingScore = 0;
    this.trainingLeft = 0;
    this.players = [];
    this.ball = {
      x: 0, y: BALL_R, z: 0, vx: 0, vy: 0, vz: 0,
      owner: -1, lastTouch: -1, prevTouch: -1, lastTouchTeam: -1, kickT: -10,
    };
    this.formations = [cfg.formations[0], cfg.formations[1]];
    this.tactics = cfg.tactics || [{ press: 'medium', line: 'mid' }, { press: 'medium', line: 'mid' }];
    this.buildPlayers(cfg);
    this.kickoffTeam = 0;
    if (this.mode === 'match') {
      this.setRestart('kickoff', 0);
    } else {
      this.setupTraining();
    }
  }

  // ---- setup -------------------------------------------------------------------------

  buildPlayers(cfg) {
    for (let t = 0; t < 2; t++) {
      const lineup = cfg.lineups[t];
      const bench = (cfg.benches && cfg.benches[t]) || [];
      this.pstats.push([]);
      const form = FORMATIONS[this.formations[t]] || FORMATIONS['4-4-2'];
      for (let s = 0; s < 11; s++) {
        const data = lineup[s];
        this.players.push(this.makePlayer(t, s, form[s][0], data, false));
      }
      this.bench = this.bench || [[], []];
      this.bench[t] = bench.slice();
    }
    this.humanIdx = -1;
    if (this.humanTeam >= 0) this.humanIdx = this.humanTeam * 11 + 9;
    if (this.humanIdx >= 0) this.players[this.humanIdx].human = true;
  }

  makePlayer(team, slot, role, data, human) {
    const idx = team * 11 + slot;
    return {
      idx, team, slot, role, data,
      attrs: data.attrs,
      x: 0, z: 0, vx: 0, vz: 0, facing: team === 0 ? Math.PI / 2 : -Math.PI / 2,
      tx: 0, tz: 0, state: 'run', stateT: 0, kickCD: 0, tackleCD: 0, decideT: 0,
      passCD: 0, shotCD: 0, stamina: 100, sprint: false, removed: false, human,
      offside: false, cardCount: 0, carryT: 0, diveX: 0, diveZ: 0, animSeed: this.rand(),
      pressing: false, lastSeenBall: 0,
    };
  }

  rand() {
    return this.rng();
  }

  // Attack sign for team t in the current half (+1 attacks towards +x).
  att(t) {
    return t === 0 ? this.atk0 : -this.atk0;
  }

  setupTraining() {
    this.phase = 'play';
    this.clock = this.halfSeconds;
    // Only the human side plays. The opponent keeps a goalkeeper in shoot mode.
    for (const p of this.players) {
      if (this.mode === 'shoot') {
        p.removed = p.team === 0 ? p.slot !== 9 : p.slot !== 0;
      } else {
        p.removed = p.team === 1;
      }
    }
    this.humanIdx = this.mode === 'shoot' ? 9 : 9;
    this.players[this.humanIdx].human = true;
    this.trainingLeft = this.halfSeconds;
    this.placeTrainingBall();
  }

  placeTrainingBall() {
    const x = this.mode === 'shoot' ? 28 + this.rand() * 14 : 0;
    const z = this.mode === 'shoot' ? (this.rand() - 0.5) * 26 : (this.rand() - 0.5) * 40;
    const hp = this.players[this.humanIdx];
    hp.x = this.mode === 'shoot' ? x - 4 : -10 + this.rand() * 4;
    hp.z = this.mode === 'shoot' ? z : (this.rand() - 0.5) * 16;
    hp.vx = 0; hp.vz = 0;
    this.ball.owner = this.humanIdx;
    this.ball.lastTouch = this.humanIdx;
    this.ball.lastTouchTeam = 0;
    if (this.mode === 'pass') {
      this.targetZone = { x: (this.rand() < 0.5 ? -1 : 1) * (14 + this.rand() * 12), z: (this.rand() - 0.5) * 36, r: 3.2 };
      this.events.push({ type: 'target', t: this.time, x: this.targetZone.x, z: this.targetZone.z });
    }
    // Opposition keeper placed on their line in shoot mode.
    if (this.mode === 'shoot') {
      const gk = this.players[11];
      gk.x = HL - 1; gk.z = 0; gk.facing = -Math.PI / 2;
      gk.removed = false;
      this.ball.x = hp.x + 0.5; this.ball.z = hp.z;
    }
    this.ball.y = BALL_R;
    this.ball.vx = this.ball.vy = this.ball.vz = 0;
    this.phase = 'play';
  }

  // Formation base position for a slot in world coordinates, given attack direction and shape shift.
  basePos(team, slot, shift = 0, ballDepth = 0.5, ballZ = 0) {
    const f = FORMATIONS[this.formations[team]] || FORMATIONS['4-4-2'];
    const [role, d0, w0] = f[slot];
    const a = this.att(team);
    let d = d0;
    if (role !== 'GK') {
      d += shift;
      const pull = role === 'FW' ? 0.2 : role === 'MF' ? 0.14 : 0.08;
      d += (ballDepth - 0.5) * pull;
    } else {
      d = 0.03;
    }
    const pullW = role === 'GK' ? 0 : 0.22;
    const w = w0 + (ballZ / HW - w0) * pullW;
    const x = a * (d * 2 * HL - HL);
    const z = clamp(w, -1, 1) * HW * 0.86;
    return { x, z };
  }

  // Own-half depth of a world x for a team (0 own goal, 1 opponent goal).
  depthOf(team, x) {
    const a = this.att(team);
    return clamp((a * x + HL) / (2 * HL), 0, 1);
  }

  // ---- public inputs -----------------------------------------------------------------

  setInput(mx, mz, sprint) {
    this.input.mx = mx;
    this.input.mz = mz;
    this.input.sprint = !!sprint;
  }

  buttonDown(name) {
    if (this.holds[name] !== undefined && this.holds[name] === null) this.holds[name] = this.time;
    if (name === 'tackle' || name === 'switch') this.actions.push({ name, dur: 0 });
  }

  buttonUp(name) {
    if (this.holds[name] === undefined || this.holds[name] === null) return;
    const dur = this.time - this.holds[name];
    this.holds[name] = null;
    if (name === 'pass' || name === 'shoot') this.actions.push({ name, dur });
  }

  holdTime(name) {
    if (this.holds[name] === undefined || this.holds[name] === null) return 0;
    return this.time - this.holds[name];
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  emit(type, data) {
    this.events.push(Object.assign({ type, t: this.time }, data || {}));
  }

  // ---- restarts ----------------------------------------------------------------------

  pickTaker(type, team, x, z) {
    const base = team * 11;
    if (type === 'goalkick') return base + 0;
    if (type === 'kickoff') {
      // Striker nearest the centre spot.
      let best = base + 9, bd = 1e9;
      for (const s of [9, 10, 8]) {
        const p = this.players[base + s];
        if (p.removed) continue;
        const d = Math.hypot(p.x, p.z);
        if (d < bd) { bd = d; best = base + s; }
      }
      return best;
    }
    if (type === 'penalty') {
      let best = base + 9, bd = -1;
      for (let s = 1; s < 11; s++) {
        const p = this.players[base + s];
        if (p.removed) continue;
        const sc = p.attrs.shot + this.rand() * 5;
        if (sc > bd) { bd = sc; best = base + s; }
      }
      return best;
    }
    let best = -1, bd = 1e9;
    for (let s = 1; s < 11; s++) {
      const p = this.players[base + s];
      if (p.removed) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) { bd = d; best = p.idx; }
    }
    return best >= 0 ? best : base + 9;
  }

  setRestart(type, team, x, z) {
    if (x === undefined) {
      if (type === 'kickoff') { x = 0; z = 0; }
    }
    if (type === 'kickoff') {
      this.placeFormation(team, true);
      this.kickoffTeam = team;
    }
    const isHuman = team === this.humanTeam;
    let spotX = x, spotZ = z;
    if (type === 'goalkick') {
      spotX = -this.att(team) * SIX_X;
      spotZ = 0;
    } else if (type === 'kickoff') {
      spotX = 0; spotZ = 0;
    }
    const taker = this.pickTaker(type, team, spotX, spotZ);
    this.phase = 'restart';
    this.phaseT = 0;
    this.restart = {
      type, team, x: spotX, z: spotZ, taker, timer: 0,
      limit: type === 'kickoff' ? 1.2 : (isHuman ? 7 : 1.4),
      done: false, penalty: type === 'penalty',
    };
    this.ball.x = spotX; this.ball.z = spotZ; this.ball.y = BALL_R;
    this.ball.vx = this.ball.vy = this.ball.vz = 0;
    this.ball.owner = -1;
    this.ball.lastTouch = -1;
    this.ball.lastTouchTeam = -1;
    if (type === 'kickoff') this.ball.lastTouchTeam = team;
    for (const p of this.players) {
      p.offside = false;
      if (p.state !== 'fall') p.state = 'run';
    }
    if (type === 'kickoff') this.placeFormation(team, true);
    this.placeRestartTaker(taker, spotX, spotZ, type, team);
    if (isHuman && this.players[taker].team === this.humanTeam) this.humanIdx = taker;
    if (this.humanIdx >= 0) this.players[this.humanIdx].human = true;
    this.emit('restart', { kind: type, team, taker });
  }

  placeRestartTaker(taker, x, z, type, team) {
    const p = this.players[taker];
    const a = this.att(team);
    // Taker stands just behind the ball, facing the play.
    const off = type === 'goalkick' ? 0.8 : 1.0;
    p.x = x - a * off * (type === 'penalty' ? 0 : 1);
    p.z = z;
    if (type === 'penalty') p.x = x - a * 1.2;
    if (type === 'kickoff') { p.x = 0; p.z = -0.9; }
    p.vx = p.vz = 0;
    p.facing = Math.atan2(x - p.x, z - p.z) || (team === 0 ? Math.PI / 2 : -Math.PI / 2);
    if (type === 'kickoff') p.facing = team === 0 ? Math.PI / 2 : -Math.PI / 2;
    p.state = 'setpiece';
    p.stateT = 0;
  }

  // Put players in their formation positions for kick-offs and restarts. Opponents are then pushed out by enforceZones.
  placeFormation(kickTeam, kickoff) {
    for (let t = 0; t < 2; t++) {
      for (let s = 0; s < 11; s++) {
        const p = this.players[t * 11 + s];
        if (p.removed) continue;
        let shift = 0;
        if (kickoff && t === kickTeam) shift = 0;
        const pos = this.basePos(t, s, shift, 0.5, 0);
        let px = pos.x, pz = pos.z;
        if (kickoff && s >= 9 && t === kickTeam) { px = this.att(t) * -1.5; pz = s === 9 ? -1.8 : 1.8; }
        if (kickoff && t !== kickTeam && p.role !== 'GK') {
          // Opponents start in their own half.
          const a = this.att(t);
          px = Math.min(Math.abs(px), HL * 0.4) * (a > 0 ? -1 : 1) * -1;
          px = a * Math.max(-HL * 0.8, Math.min(-6, a * px));
        }
        p.x = px; p.z = pz;
        p.vx = p.vz = 0;
        p.state = 'run';
        p.stateT = 0;
        p.facing = t === 0 ? Math.PI / 2 : -Math.PI / 2;
      }
    }
  }

  // Keep opponents out of the restart zone (free kick and corner distance, penalty box, kick-off half).
  enforceZones() {
    const r = this.restart;
    if (!r || !this.isZoneActive()) return;
    for (const p of this.players) {
      if (p.removed || p.team === r.team || p.idx === r.taker) continue;
      if (r.type === 'penalty') {
        // Only the keeper stays in the area; everyone else stays outside the box.
        if (p.role === 'GK') continue;
        const a = this.att(r.team);
        const inBox = Math.abs(p.x) > BOX_X && Math.abs(p.z) < BOX_Z;
        if (inBox) p.x = (BOX_X - 1.2) * Math.sign(p.x || a);
        continue;
      }
      if (r.type === 'goalkick') {
        const goalX = -this.att(r.team) * HL;
        const near = Math.abs(p.x - goalX) < 16.5 && Math.abs(p.z) < BOX_Z;
        if (near) p.x = goalX + Math.sign(p.x - goalX || 1) * 17;
        continue;
      }
      if (r.type === 'throwin') {
        const d = Math.hypot(p.x - r.x, p.z - r.z);
        if (d < 2.5) {
          const s = Math.atan2(p.z - r.z, p.x - r.x);
          p.x = r.x + Math.cos(s) * 2.6; p.z = r.z + Math.sin(s) * 2.6;
        }
        continue;
      }
      if (r.type === 'kickoff') {
        // Opponents of the kick-off team stay outside the centre circle and on their own half.
        const d = Math.hypot(p.x, p.z);
        if (d < CIRCLE_R) {
          const s = d > 0.01 ? Math.atan2(p.z, p.x) : 0;
          p.x = Math.cos(s) * CIRCLE_R; p.z = Math.sin(s) * CIRCLE_R;
        }
        const a = this.att(p.team);
        if (a * p.x > -0.8) p.x = -a * 0.8 - 0.5;
        continue;
      }
      const d = Math.hypot(p.x - r.x, p.z - r.z);
      if (d < CIRCLE_R) {
        const s = Math.atan2(p.z - r.z, p.x - r.x);
        p.x = r.x + Math.cos(s) * (CIRCLE_R + 0.2);
        p.z = clamp(r.z + Math.sin(s) * (CIRCLE_R + 0.2), -HW + 0.5, HW - 0.5);
      }
    }
  }

  isZoneActive() {
    return this.restart && this.phase === 'restart';
  }

  // Human or AI restart kick. aim is in world coordinates.
  executeRestart(kind, power, aimX, aimZ, lofted) {
    const r = this.restart;
    if (!r) return;
    const taker = this.players[r.taker];
    if (!taker || taker.removed) {
      this.restart = null;
      this.phase = 'play';
      return;
    }
    this.restart = null;
    this.phase = 'play';
    this.phaseT = 0;
    const ptype = r.type;
    if (ptype === 'penalty') {
      // Handled by the penalty flow below.
      return;
    }
    this.kickBall(taker, aimX, aimZ, { kind, power, lofted, takerRestart: true });
    this.ball.x = r.x; this.ball.z = r.z;
    if (kind === 'pass' || kind === 'cross' || kind === 'throw') this.ball.lastKickTeam = taker.team;
  }

  // ---- kicking -----------------------------------------------------------------------

  // Kick the ball from player p towards (tx, tz). kind: 'pass' | 'shot' | 'cross' | 'clear' | 'throw'.
  // opts.power 0..1, opts.lofted, opts.aimY for shots, opts.inaccuracy, opts.noError
  kickBall(p, tx, tz, opts = {}) {
    const b = this.ball;
    const isHuman = p.human && p.team === this.humanTeam;
    const acc = (p.attrs.pass + p.attrs.shot) / 2 / 100;
    const aiAcc = p.team === this.humanTeam ? 1 : this.diff.aiAcc;
    let sx = b.x, sz = b.z;
    if (opts.fromPlayer) { sx = p.x; sz = p.z; }
    let dx = tx - sx, dz = tz - sz;
    let dist = Math.hypot(dx, dz) || 0.01;
    let err = (1 - acc) * 0.12 * aiAcc / Math.max(0.2, this.diff.humanAim && isHuman ? this.diff.humanAim : 1);
    if (opts.noError) err = 0;
    if (opts.inaccuracy !== undefined) err = opts.inaccuracy;
    const ang = Math.atan2(dz, dx) + randomGauss(this.rng) * err;
    const ux = Math.cos(ang), uz = Math.sin(ang);
    const D = dist;
    b.owner = -1;
    b.kickT = this.time;
    b.prevTouch = b.lastTouch;
    b.lastTouch = p.idx;
    b.lastTouchTeam = p.team;
    p.kickCD = KICKOFF_CD;
    p.state = 'kick';
    p.stateT = 0;
    p.passCD = 0.6;
    let vx, vy, vz;
    const kind = opts.kind || 'pass';
    if (kind === 'shot') {
      const power = clamp(opts.power === undefined ? 0.7 : opts.power, 0.25, 1);
      const hv = 17 + power * 12 * (0.9 + (p.attrs.shot / 100) * 0.2);
      const t = D / hv;
      const aimY = opts.aimY === undefined ? 0.8 : opts.aimY;
      vx = ux * hv; vz = uz * hv;
      vy = (aimY - b.y + 0.5 * GRAVITY * t * t) / t;
    } else if (kind === 'cross' || (opts.lofted && kind !== 'shot')) {
      const t = clamp(0.9 + D * 0.05, 1.1, 2.6);
      vx = ux * (D / t); vz = uz * (D / t);
      vy = GRAVITY * t / 2;
    } else {
      // Ground pass: speed chosen so the ball rolls to the target and stops there.
      let s = Math.sqrt(2 * ROLL_DECEL * D * 1.05) * (0.9 + 0.1 * (opts.power === undefined ? 1 : opts.power));
      s = clamp(s, 5, 26);
      vx = ux * s; vz = uz * s; vy = 0;
      if (kind === 'clear') { vy = 3; vx *= 1.2; vz *= 1.2; }
      if (kind === 'throw') { vy = 1.4; }
    }
    b.vx = vx; b.vy = vy; b.vz = vz;
    b.y = Math.max(b.y, BALL_R);
    if (kind === 'shot') {
      this.stats[p.team].shots++;
      this.pstats[p.team][p.slot] = this.pstats[p.team][p.slot] || {};
      this.lastShooter = p.idx;
      this.emit('shot', { team: p.team, player: p.idx });
    } else if (kind === 'pass' || kind === 'cross' || kind === 'throw') {
      this.stats[p.team].passes++;
      this.lastPasser = p.idx;
      this.lastPassTeam = p.team;
      this.passTarget = { tx, tz };
      this.emit('pass', { team: p.team, player: p.idx });
      this.setOffsideFlags(p.team);
    } else {
      this.setOffsideFlags(p.team);
    }
    if (kind === 'cross') this.stats[p.team].corners++;
    this.lastKickTeam = p.team;
    if (opts.takerRestart) this.emit('kick', { team: p.team, player: p.idx, kind });
  }

  // Offside is decided at the moment of a teammate's pass: the attacker is ahead of the ball and of the second-last defender.
  setOffsideFlags(team) {
    const a = this.att(team);
    const opp = 1 - team;
    const xs = [];
    for (let s = 0; s < 11; s++) {
      const q = this.players[opp * 11 + s];
      if (!q.removed) xs.push(q.x * a);
    }
    xs.sort((u, v) => v - u);
    const secondLast = xs.length > 1 ? xs[1] : (xs[0] || 0);
    for (let s = 0; s < 11; s++) {
      const q = this.players[team * 11 + s];
      if (q.removed) continue;
      q.offside = false;
      if (q.role === 'GK') continue;
      const ahead = (q.x - this.ball.x) * a > 0.9;
      const inOpp = q.x * a > 0;
      if (ahead && inOpp && q.x * a > secondLast) q.offside = true;
    }
    for (let s = 0; s < 11; s++) {
      const q = this.players[opp * 11 + s];
      q.offside = false;
    }
    this.offsideSet = team;
  }

  // ---- actions from the human controller --------------------------------------------

  processActions() {
    const acts = this.actions;
    if (!acts.length) return;
    this.actions = [];
    for (const act of acts) {
      if (act.name === 'switch') this.switchControl();
      else if (act.name === 'tackle') this.humanTackle();
      else if (act.name === 'pass') this.humanKick('pass', act.dur);
      else if (act.name === 'shoot') this.humanKick('shoot', act.dur);
    }
  }

  humanKick(kind, dur) {
    if (this.humanIdx < 0) return;
    const hp = this.players[this.humanIdx];
    if (this.phase === 'restart' && this.restart && this.restart.taker === hp.idx && !this.restart.penalty) {
      this.humanRestartKick(kind, dur);
      return;
    }
    if (this.phase === 'restart' && this.restart && this.restart.penalty && this.restart.taker === hp.idx) {
      this.humanPenaltyKick(dur);
      return;
    }
    if (this.ball.owner !== hp.idx) return;
    const goalX = this.att(hp.team) * HL;
    const mx = this.input.mx, mz = this.input.mz;
    if (kind === 'pass') {
      const lofted = dur > 0.4;
      const target = this.findPassTarget(hp, mx, mz);
      if (target) this.kickBall(hp, target.x, target.z, { kind: lofted ? 'cross' : 'pass', lofted, noError: false });
      else {
        const aimx = hp.x + this.att(hp.team) * 12 + mx * 6, aimz = hp.z + mz * 6;
        this.kickBall(hp, aimx, aimz, { kind: 'pass', lofted, noError: false });
      }
    } else {
      const power = clamp(0.35 + Math.min(1, dur / 1.1) * 0.65, 0.35, 1);
      const dGoal = Math.hypot(goalX - hp.x, hp.z);
      let aimZ = clamp(mz * 3.4, -POST_Z + 0.4, POST_Z - 0.4);
      if (Math.abs(mz) < 0.1) aimZ = (this.rand() - 0.5) * 2;
      let aimY = 0.35 + this.rand() * 0.4;
      if (dGoal > 22) aimY = 0.5;
      if (dGoal < 10) aimY = 0.45;
      this.takeShot(hp, goalX, aimZ, power, aimY);
    }
  }

  takeShot(p, goalX, aimZ, power, aimY) {
    const tx = goalX, tz = aimZ;
    const dGoal = Math.hypot(goalX - p.x, aimZ - p.z);
    this.kickBall(p, tx, tz, { kind: 'shot', power, aimY, inaccuracy: undefined });
    // A very long shot skews off-target by the kicker's skill.
    void dGoal;
  }

  findPassTarget(p, mx, mz) {
    let best = null, bestScore = -1e9;
    const hasDir = Math.hypot(mx, mz) > 0.3;
    for (let s = 0; s < 11; s++) {
      const q = this.players[p.team * 11 + s];
      if (q.idx === p.idx || q.removed || q.role === 'GK') continue;
      const dx = q.x - p.x, dz = q.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 3 || d > 60) continue;
      let score = -Math.abs(d - 18) * 0.04;
      if (hasDir) {
        const len = Math.hypot(mx, mz);
        const cos = (dx * mx + dz * mz) / (d * len);
        score += cos * 2.5;
      } else {
        score += (this.att(p.team) * dx) * 0.03;
      }
      if (q.offside) score -= 2;
      if (score > bestScore) { bestScore = score; best = q; }
    }
    if (!best) return null;
    if (hasDir && bestScore < -0.2) return null;
    return { x: best.x + best.vx * 0.5, z: best.z + best.vz * 0.5 };
  }

  humanRestartKick(kind, dur) {
    const r = this.restart;
    const taker = this.players[r.taker];
    const mx = this.input.mx, mz = this.input.mz;
    if (r.type === 'freekick' || r.type === 'corner') {
      if (kind === 'shoot' && r.type === 'freekick') {
        const goalX = this.att(taker.team) * HL;
        const dGoal = Math.hypot(goalX - r.x, r.z);
        if (dGoal < 40) {
          this.executeRestartShot(goalX, clamp(mz * 3.4, -POST_Z + 0.4, POST_Z - 0.4), clamp(0.35 + Math.min(1, dur / 1.0) * 0.65, 0.35, 1), 0.5);
          return;
        }
      }
    }
    if (r.type === 'corner' && kind === 'pass') {
      const a = this.att(taker.team);
      const tx = a * (HL - 9) + mx * -4, tz = mz * 7 + (this.rand() - 0.5) * 4;
      this.executeRestart('cross', 1, tx, tz, true);
      return;
    }
    if (r.type === 'corner' && kind === 'shoot') {
      const a = this.att(taker.team);
      this.executeRestart('cross', 1, a * (HL - 12) + (this.rand() - 0.5) * 4, (this.rand() - 0.5) * 8, true);
      return;
    }
    const target = this.findPassTarget(taker, mx, mz);
    if (target) {
      this.executeRestart(r.type === 'corner' ? 'cross' : 'pass', 1, target.x, target.z, kind === 'shoot' || dur > 0.4);
    } else {
      const a = this.att(taker.team);
      const ex = r.x + a * 14 + mx * 6, ez = r.z + mz * 6;
      this.executeRestart(kind === 'shoot' ? 'clear' : 'pass', 1, ex, ez, dur > 0.4);
    }
  }

  // Free kick shot (direct) from the restart spot, used by the human and by AI.
  executeRestartShot(goalX, aimZ, power, aimY) {
    const r = this.restart;
    const taker = this.players[r.taker];
    this.restart = null;
    this.phase = 'play';
    this.ball.x = r.x; this.ball.z = r.z;
    this.takeShot(taker, goalX, aimZ, power, aimY);
    this.stats[taker.team].shots++;
  }

  switchControl() {
    if (this.humanTeam < 0) return;
    const cur = this.players[this.humanIdx];
    let best = null, bd = 1e9;
    for (let s = 0; s < 11; s++) {
      const q = this.players[this.humanTeam * 11 + s];
      if (q.removed || q.idx === this.humanIdx || q.role === 'GK') continue;
      const d = Math.hypot(q.x - this.ball.x, q.z - this.ball.z);
      if (d < bd) { bd = d; best = q; }
    }
    if (!best) return;
    if (cur) cur.human = false;
    this.humanIdx = best.idx;
    best.human = true;
    this.emit('switch', { player: best.idx });
  }

  humanTackle() {
    if (this.humanIdx < 0) return;
    const hp = this.players[this.humanIdx];
    if (hp.state === 'tackle' || hp.state === 'fall' || hp.state === 'slide') return;
    if (hp.role === 'GK') {
      if (this.ball.owner < 0) {
        hp.state = 'dive'; hp.stateT = 0;
        hp.diveX = this.ball.x - hp.x; hp.diveZ = this.ball.z - hp.z;
        const l = Math.hypot(hp.diveX, hp.diveZ) || 1;
        hp.diveX /= l; hp.diveZ /= l;
        hp.facing = Math.atan2(hp.diveX, hp.diveZ);
      }
      return;
    }
    if (this.ball.owner === hp.idx) return;
    hp.state = 'tackle';
    hp.stateT = 0;
    const dx = this.ball.x - hp.x, dz = this.ball.z - hp.z;
    const l = Math.hypot(dx, dz) || 1;
    hp.facing = Math.atan2(dx, dz);
    hp.tackleDirX = dx / l;
    hp.tackleDirZ = dz / l;
    hp.tackleCD = 1.0;
    hp.tackleHuman = true;
  }

  // ---- penalties ---------------------------------------------------------------------

  // Sets up a penalty for team (their attacking goal is +att). Called for matches and shoot-outs.
  setupPenalty(team, takerSlot) {
    const a = this.att(team);
    const spotX = a * PEN_X;
    this.restart = { type: 'penalty', team, x: spotX, z: 0, taker: team * 11 + takerSlot, timer: 0, limit: 999, done: false, penalty: true };
    this.phase = 'restart';
    this.phaseT = 0;
    this.ball.x = spotX; this.ball.z = 0; this.ball.y = BALL_R;
    this.ball.vx = this.ball.vy = this.ball.vz = 0;
    this.ball.owner = -1;
    this.ball.lastTouch = -1;
    this.ball.lastTouchTeam = team;
    for (const p of this.players) {
      if (p.removed) continue;
      p.offside = false;
      p.state = 'run';
      p.stateT = 0;
      const t = p.team;
      if (p.role === 'GK') {
        p.x = -this.att(t) * HL + this.att(t) * 0.6; p.z = 0;
        p.facing = this.att(t) * Math.PI / 2;
      } else {
        const pos = this.basePos(t, p.slot, 0.0, 0.5, 0);
        p.x = pos.x; p.z = pos.z;
        p.facing = t === 0 ? Math.PI / 2 : -Math.PI / 2;
      }
    }
    const taker = this.players[this.restart.taker];
    this.placeRestartTaker(taker.idx, spotX, 0, 'penalty', team);
    this.enforcePenaltyBox();
    this.humanIdx = this.humanTeam === team ? taker.idx : this.humanIdx;
    if (this.humanIdx >= 0) this.players[this.humanIdx].human = true;
    this.penLive = null;
    this.emit('restart', { kind: 'penalty', team, taker: taker.idx });
  }

  enforcePenaltyBox() {
    for (const p of this.players) {
      if (p.removed || p.role === 'GK' || p.idx === this.restart.taker) continue;
      const inBoxX = Math.abs(p.x) > BOX_X;
      if (inBoxX && Math.abs(p.z) < BOX_Z) {
        p.x = Math.sign(p.x) * (BOX_X - 1.2);
      }
    }
  }

  humanPenaltyKick(dur) {
    const r = this.restart;
    const taker = this.players[r.taker];
    const mz = this.input.mz;
    const aimZ = clamp(mz * 3.4 + (Math.abs(mz) < 0.05 ? (this.rand() - 0.5) * 3 : 0), -3.6, 3.6);
    const power = clamp(0.5 + Math.min(1, dur / 1.0) * 0.4, 0.5, 0.92);
    this.penaltyKick(taker, aimZ, power, 0.5 + this.rand() * 0.5);
  }

  // Penalty kick: outcome is chosen from the aim and the keeper's dive, then the ball flies there.
  penaltyKick(taker, aimZ, power, aimY) {
    const r = this.restart;
    const a = this.att(taker.team);
    const gkTeam = 1 - taker.team;
    const gk = this.players[gkTeam * 11];
    const skill = taker.attrs.shot / 100;
    const err = (1 - skill) * 0.9 * (taker.team === this.humanTeam ? 1 : this.diff.aiAcc);
    const z0 = aimZ + randomGauss(this.rng) * err * 0.6;
    const y0 = clamp(aimY + randomGauss(this.rng) * 0.25, 0.1, 2.2);
    const guess = this.rand() < 0.5 ? -1 : 1;
    const guessZ = (this.rand() < 0.2 ? 0 : guess * 2.7);
    const gkSkill = (gk.attrs.gk / 100) + this.diff.gkSave;
    const reach = 1.9 + gkSkill * 1.1;
    let outcome;
    const onGoal = Math.abs(z0) < POST_Z && y0 < GOAL_H;
    if (!onGoal) outcome = 'miss';
    else if (Math.abs(z0 - guessZ) < reach && this.rand() < 0.45 + gkSkill * 0.5) outcome = 'save';
    else outcome = 'goal';
    let tz = z0, ty = y0;
    if (outcome === 'save') { tz = clamp(guessZ + (this.rand() - 0.5) * 1.6, -POST_Z + 0.2, POST_Z - 0.2); ty = 0.8; }
    if (outcome === 'miss') { tz = (z0 >= 0 ? 1 : -1) * (POST_Z + 1.2 + this.rand()); }
    const goalX = a * HL;
    this.restart = null;
    this.phase = 'penlive';
    this.phaseT = 0;
    this.penLive = { outcome, team: taker.team, taker: taker.idx, timer: 0 };
    this.stats[taker.team].shots++;
    if (outcome !== 'miss') this.stats[taker.team].onTarget++;
    this.kickBall(taker, goalX, tz, { kind: 'shot', power, aimY: ty, noError: true });
    this.emit('penalty', { team: taker.team, player: taker.idx, outcome });
    void r;
  }

  finishPenalty() {
    const pl = this.penLive;
    if (!pl) return;
    this.penLive = null;
    const taker = this.players[pl.taker];
    if (pl.outcome === 'goal') {
      this.scoreGoal(pl.team, pl.taker, true);
      return;
    }
    if (pl.outcome === 'save') {
      const gk = this.players[(1 - pl.team) * 11];
      this.ball.owner = gk.idx;
      this.ball.lastTouch = gk.idx;
      this.ball.lastTouchTeam = gk.team;
      this.stats[gk.team].saves++;
      this.emit('save', { team: gk.team, player: gk.idx, shooter: taker.idx });
      this.phase = 'play';
      return;
    }
    this.emit('miss', { team: pl.team, player: taker.idx });
    this.phase = 'play';
  }

  // Shoot-out helper for the controller. Returns true if the kick scored (valid after the kick has finished).
  get lastPenScored() {
    return this._lastPenScored;
  }

  // ---- goals and restarts ------------------------------------------------------------

  scoreGoal(team, scorerIdx, penalty) {
    this.score[team]++;
    this.stats[team].goals++;
    const scorer = scorerIdx >= 0 ? this.players[scorerIdx] : null;
    const ownGoal = scorer && scorer.team !== team;
    const assistIdx = this.ball.prevTouch;
    let assist = -1;
    if (!penalty && !ownGoal && assistIdx >= 0 && this.players[assistIdx] && this.players[assistIdx].team === team && assistIdx !== scorerIdx) assist = assistIdx;
    if (scorer && !ownGoal) this.pstats[team][scorer.slot] = this.pstats[team][scorer.slot] || {};
    this._lastPenScored = !!penalty;
    this.emit('goal', { team, scorer: scorerIdx, assist, ownGoal: !!ownGoal, penalty: !!penalty });
    this.phase = 'goal';
    this.phaseT = 0;
    this.goalTeam = team;
    this.ball.owner = -1;
    this.celebrate(team, scorerIdx);
  }

  celebrate(team, scorerIdx) {
    for (const p of this.players) {
      if (p.removed) continue;
      if (p.team === team && p.idx === scorerIdx) { p.state = 'celebrate'; p.stateT = 0; }
      else if (p.team === team && p.role !== 'GK') { p.state = 'celebrate'; p.stateT = 0; }
      else { p.state = 'run'; p.stateT = 0; }
      p.vx = p.vz = 0;
    }
  }

  // ---- per-frame update --------------------------------------------------------------

  step(dt) {
    if (this.phase === 'interval' || this.phase === 'fulltime' || this.phase === 'pendone') return;
    this.time += dt;
    this.phaseT += dt;
    this.processActions();
    if (this.phase === 'penlive') {
      this.penLive.timer += dt;
      this.updatePlayers(dt);
      this.updateBall(dt, true);
      if (this.penLive && this.penLive.timer > 1.15) {
        this.finishPenalty();
        if (this.phase === 'play') this.phase = 'play';
        if (this.penLive === null && this.phase === 'play') this.emit('penEnd', {});
      }
      return;
    }
    if (this.phase === 'goal') {
      this.updatePlayers(dt);
      this.updateBall(dt, true);
      if (this.phaseT > 3.2 && this.phase === 'goal') {
        if (this.endPending) { this.endHalf(); return; }
        const conceding = 1 - this.goalTeam;
        this.placeFormation(conceding, true);
        this.setRestart('kickoff', conceding);
      }
      return;
    }
    // Clock runs during restarts and play.
    if (this.mode === 'match') {
      // The clock is frozen while a penalty restart is pending, so a penalty awarded at the final whistle is still taken.
      if (!this.shootoutMode && !(this.restart && this.restart.penalty)) {
        this.clock -= dt;
        if (this.clock <= 0) {
          this.clock = 0;
          if (this.phase === 'goal') this.endPending = true;
          else { this.endHalf(); return; }
        }
      }
    } else {
      this.trainingLeft -= dt;
      if (this.trainingLeft <= 0) { this.phase = 'fulltime'; this.emit('fulltime', {}); return; }
    }
    if (this.phase === 'restart') this.updateRestart(dt);
    if (this.phase === 'restart' || this.phase === 'play') {
      this.updateControl(dt);
    }
    this.updatePlayers(dt);
    this.updateBall(dt, false);
    this.enforceZones();
    this.updateStats(dt);
  }

  endHalf() {
    if (this.half === 1) {
      this.phase = 'interval';
      this.emit('halftime', { score: this.score.slice() });
    } else {
      this.phase = 'fulltime';
      this.emit('fulltime', { score: this.score.slice() });
    }
    this.endPending = false;
    this.restart = null;
  }

  // Penalty shootout after a tied knockout: the clock stays stopped for the rest of the match.
  beginShootout() {
    this.shootoutMode = true;
    this.clock = 0;
    this.restart = null;
  }

  // Called by controller after the interval (second half) or extra time.
  startHalf(half, length) {
    this.half = half;
    this.atk0 = half % 2 === 1 ? 1 : -1;
    this.clock = length || this.halfSeconds;
    this.endPending = false;
    this.phase = 'restart';
    this.kickoffTeam = half % 2 === 1 ? 0 : 1;
    this.setRestart('kickoff', this.kickoffTeam);
    this.emit('kickoffHalf', { half });
  }

  startExtraTime() {
    this.startHalf(3, this.extraSeconds);
  }

  updateRestart(dt) {
    const r = this.restart;
    if (!r) return;
    r.timer += dt;
    const taker = this.players[r.taker];
    const humanTaker = taker && taker.human && taker.team === this.humanTeam;
    if (r.type === 'kickoff') {
      if (r.timer >= r.limit && (!humanTaker || r.timer > 6)) {
        const k = aiRestartKick(this, r, taker);
        this.executeRestart(k.kind, k.power, k.x, k.z, k.lofted);
      }
      return;
    }
    if (r.type === 'penalty') {
      if (!humanTaker && r.timer > 1.4) {
        const aim = aiPenaltyAim(this, taker);
        this.penaltyKick(taker, aim.z, aim.power, aim.y);
      } else if (humanTaker && r.timer > 12) {
        const aim = aiPenaltyAim(this, taker);
        this.penaltyKick(taker, aim.z, aim.power, aim.y);
      }
      return;
    }
    if (!humanTaker && r.timer > r.limit) {
      const k = aiRestartKick(this, r, taker);
      if (k.shot) this.executeRestartShot(k.goalX, k.z, k.power, k.y);
      else this.executeRestart(k.kind, k.power, k.x, k.z, k.lofted);
    } else if (humanTaker && r.timer > r.limit) {
      const k = aiRestartKick(this, r, taker);
      if (k.shot) this.executeRestartShot(k.goalX, k.z, k.power, k.y);
      else this.executeRestart(k.kind, k.power, k.x, k.z, k.lofted);
    }
  }

  updateControl(dt) {
    // Auto-switch: possession by a team-mate moves control to them; a far-off human switches to the nearest team-mate when the ball is loose.
    if (this.humanTeam < 0 || this.humanIdx < 0) return;
    const b = this.ball;
    if (b.owner >= 0 && this.players[b.owner].team === this.humanTeam && b.owner !== this.humanIdx) {
      const cur = this.players[this.humanIdx];
      cur.human = false;
      this.humanIdx = b.owner;
      this.players[b.owner].human = true;
      return;
    }
    const cur = this.players[this.humanIdx];
    if (cur.removed) {
      this.switchControl();
      return;
    }
    this.controlTimer = (this.controlTimer || 0) + dt;
    if (this.controlTimer < 0.25) return;
    this.controlTimer = 0;
    if (b.owner < 0) {
      let best = null, bd = 1e9;
      for (let s = 0; s < 11; s++) {
        const q = this.players[this.humanTeam * 11 + s];
        if (q.removed || q.role === 'GK') continue;
        const d = Math.hypot(q.x - b.x, q.z - b.z);
        if (d < bd) { bd = d; best = q; }
      }
      const dc = Math.hypot(cur.x - b.x, cur.z - b.z);
      if (best && best.idx !== cur.idx && bd + 4 < dc) {
        cur.human = false;
        this.humanIdx = best.idx;
        best.human = true;
      }
    }
  }

  // Accelerate each player toward its target, or the human input for the controlled player.
  updatePlayers(dt) {
    const b = this.ball;
    if (this.phase === 'play' || this.phase === 'restart' || this.phase === 'penlive' || this.phase === 'goal') {
      if (this.phase !== 'goal' && this.phase !== 'penlive') aiThink(this, dt);
    }
    for (const p of this.players) {
      if (p.removed) continue;
      p.stateT += dt;
      p.kickCD = Math.max(0, p.kickCD - dt);
      p.tackleCD = Math.max(0, p.tackleCD - dt);
      p.passCD = Math.max(0, p.passCD - dt);
      p.shotCD = Math.max(0, p.shotCD - dt);
      if (p.state === 'tackle') {
        const d = Math.hypot(b.x - p.x, b.z - p.z);
        p.vx = p.tackleDirX * 7.2; p.vz = p.tackleDirZ * 7.2;
        const owner = b.owner >= 0 ? this.players[b.owner] : null;
        if (owner && owner.team !== p.team) {
          const dOwn = Math.hypot(owner.x - p.x, owner.z - p.z);
          if (dOwn < 1.25) { this.resolveTackle(p, owner); }
        }
        if (p.stateT > 0.55 || d > 14) { if (p.state === 'tackle') { p.state = 'slide'; p.stateT = 0; } }
        p.x += p.vx * dt; p.z += p.vz * dt;
        this.clampPlayer(p);
        continue;
      }
      if (p.state === 'slide') {
        p.vx *= 0.9; p.vz *= 0.9;
        p.x += p.vx * dt; p.z += p.vz * dt;
        if (p.stateT > 0.6) { p.state = 'run'; p.stateT = 0; }
        this.clampPlayer(p);
        continue;
      }
      if (p.state === 'fall' || p.state === 'stumble') {
        p.vx *= 0.85; p.vz *= 0.85;
        p.x += p.vx * dt; p.z += p.vz * dt;
        if (p.stateT > (p.state === 'fall' ? 1.25 : 0.4)) { p.state = 'run'; p.stateT = 0; }
        this.clampPlayer(p);
        continue;
      }
      if (p.state === 'dive') {
        p.vx = p.diveX * 8; p.vz = p.diveZ * 8;
        p.x += p.vx * dt; p.z += p.vz * dt;
        if (p.stateT > 0.8) { p.state = 'run'; p.stateT = 0; p.vx = p.vz = 0; }
        this.clampPlayer(p);
        continue;
      }
      if (p.state === 'kick' || p.state === 'setpiece') {
        p.vx *= 0.6; p.vz *= 0.6;
        if (p.state === 'kick' && p.stateT > 0.3) { p.state = 'run'; p.stateT = 0; }
        p.x += p.vx * dt; p.z += p.vz * dt;
        if (p.state === 'setpiece' && p.human) { /* taker waits on the spot */ }
        this.clampPlayer(p);
        continue;
      }
      if (p.state === 'celebrate') {
        p.vx = p.vz = 0;
        if (p.stateT > 3.2) { p.state = 'run'; p.stateT = 0; }
        continue;
      }
      // Normal movement.
      let dx = 0, dz = 0, speedTarget = 0;
      let sprinting = false;
      if (p.human && p.team === this.humanTeam) {
        const mx = this.input.mx, mz = this.input.mz;
        const mag = Math.min(1, Math.hypot(mx, mz));
        if (mag > 0.05) {
          dx = mx / (Math.hypot(mx, mz) || 1); dz = mz / (Math.hypot(mx, mz) || 1);
          speedTarget = mag * this.vmax(p, false);
          sprinting = this.input.sprint && p.stamina > 5;
          if (sprinting) speedTarget = this.vmax(p, true) * mag;
        }
      } else {
        const tx = p.tx - p.x, tz = p.tz - p.z;
        const d = Math.hypot(tx, tz);
        if (d > 0.25) {
          dx = tx / d; dz = tz / d;
          const run = this.vmax(p, false);
          speedTarget = Math.min(run, d * 2.2 + 0.4);
          if (p.wantSprint && p.stamina > 15) { speedTarget = this.vmax(p, true); sprinting = true; }
        }
      }
      const desVx = dx * speedTarget, desVz = dz * speedTarget;
      const ddx = desVx - p.vx, ddz = desVz - p.vz;
      const acc = p.state === 'stumble' ? 6 : 13;
      const dl = Math.hypot(ddx, ddz);
      const maxStep = acc * dt;
      if (dl > maxStep && dl > 0) { p.vx += ddx / dl * maxStep; p.vz += ddz / dl * maxStep; }
      else { p.vx = desVx; p.vz = desVz; }
      p.x += p.vx * dt; p.z += p.vz * dt;
      this.clampPlayer(p);
      const sp = Math.hypot(p.vx, p.vz);
      if (sp > 0.6) {
        const want = Math.atan2(p.vx, p.vz);
        let diff = want - p.facing;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        p.facing += diff * Math.min(1, dt * 11);
      }
      p.sprint = sprinting;
      if (sprinting && sp > 4) p.stamina = Math.max(0, p.stamina - 9 * dt);
      else p.stamina = Math.min(100, p.stamina + (sp < 3 ? 6 : 2) * dt);
    }
    void b;
    this.separate();
  }

  vmax(p, sprint) {
    const base = 5.6 + p.attrs.speed * 0.02;
    const aiMul = p.team === this.humanTeam ? 1 : this.diff.aiSpeed;
    let stamMul = p.stamina < 25 ? 0.86 : 1;
    let v = base * aiMul * stamMul;
    if (p.role === 'GK') v *= 0.9;
    if (sprint) v *= 1.35;
    return v;
  }

  clampPlayer(p) {
    p.x = clamp(p.x, -HL - 1.6, HL + 1.6);
    p.z = clamp(p.z, -HW - 1.6, HW + 1.6);
  }

  separate() {
    const ps = this.players;
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i];
      if (a.removed) continue;
      for (let j = i + 1; j < ps.length; j++) {
        const q = ps[j];
        if (q.removed) continue;
        const dx = q.x - a.x, dz = q.z - a.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 0.64 && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (0.8 - d) * 0.5;
          const ux = dx / d, uz = dz / d;
          a.x -= ux * push; a.z -= uz * push;
          q.x += ux * push; q.z += uz * push;
        }
      }
    }
  }

  // Tackle contact: decides ball possession, fouls, cards.
  resolveTackle(tackler, carrier) {
    tackler.state = 'slide';
    tackler.stateT = 0;
    tackler.tackleCD = 1.2;
    this.stats[tackler.team].tackles++;
    const from = Math.hypot(carrier.x - tackler.x, carrier.z - tackler.z);
    void from;
    const behind = Math.sign(carrier.facing ? (Math.sin(carrier.facing) * (tackler.x - carrier.x) + Math.cos(carrier.facing) * (tackler.z - carrier.z)) : 0);
    const humanAssist = tackler.human && tackler.team === this.humanTeam ? this.diff.humanTackle : 0;
    const skill = (tackler.attrs.tackle - carrier.attrs.speed * 0.3) / 100 + humanAssist + (this.diff.aiAggr - 1) * 0.2;
    const success = this.rand() < clamp(0.35 + skill, 0.15, 0.85);
    if (success) {
      this.ball.owner = tackler.idx;
      this.ball.lastTouch = tackler.idx;
      this.ball.prevTouch = this.ball.lastTouch;
      this.ball.lastTouchTeam = tackler.team;
      if (carrier.state !== 'fall') { carrier.state = 'stumble'; carrier.stateT = 0; }
      if (this.rand() < 0.3) {
        this.ball.owner = -1;
        const dx = tackler.x - carrier.x, dz = tackler.z - carrier.z;
        const l = Math.hypot(dx, dz) || 1;
        this.ball.vx = dx / l * 2.5; this.ball.vz = dz / l * 2.5; this.ball.vy = 0;
        this.ball.lastTouch = tackler.idx; this.ball.lastTouchTeam = tackler.team;
        tackler.kickCD = 0.3;
      }
      this.emit('tackle', { team: tackler.team, player: tackler.idx });
      return;
    }
    const foulChance = behind > 0.3 ? 0.42 : 0.14;
    if (this.rand() < foulChance) {
      this.foul(tackler, carrier, behind > 0.3);
    } else {
      this.emit('miss-tackle', { team: tackler.team, player: tackler.idx });
    }
  }

  foul(fouler, victim, fromBehind) {
    this.stats[fouler.team].fouls++;
    this.pstats[fouler.team][fouler.slot] = this.pstats[fouler.team][fouler.slot] || {};
    victim.state = 'fall'; victim.stateT = 0; victim.vx = victim.vz = 0;
    const x = victim.x, z = victim.z;
    const a = this.att(victim.team);
    const inBox = Math.abs(x) > BOX_X && Math.abs(z) < BOX_Z && (x * this.att(fouler.team)) > 0 && (x * this.att(fouler.team)) > 0;
    // Penalty when the foul happens in the box of the team that committed it.
    const defendX = -this.att(fouler.team) * HL;
    const inOwnBox = Math.abs(x - defendX) < 16.5 && Math.abs(z) < BOX_Z;
    let card = 'none';
    const r = this.rand();
    if (fromBehind && r < 0.1) card = 'yellow';
    else if (r < 0.16) card = 'yellow';
    if (card === 'yellow') {
      const prev = fouler.cardCount;
      fouler.cardCount = prev + 1;
      this.stats[fouler.team].yellow++;
      if (fouler.cardCount >= 2) {
        this.sendOff(fouler, 'second');
      } else {
        this.emit('card', { team: fouler.team, player: fouler.idx, color: 'yellow' });
      }
    } else if (fromBehind && this.rand() < 0.02) {
      this.sendOff(fouler, 'straight');
    }
    void inBox;
    if (inOwnBox && Math.abs(x) > BOX_X && (x * a) > 0) {
      void a;
    }
    this.emit('foul', { team: fouler.team, player: fouler.idx, victim: victim.idx, x, z, inBox: inOwnBox });
    if (inOwnBox) {
      const takerIdx = this.pickTaker('penalty', victim.team, 0, 0);
      this.setupPenalty(victim.team, takerIdx - victim.team * 11);
      return;
    }
    this.setRestart('freekick', victim.team, clamp(x, -HL + 1, HL - 1), clamp(z, -HW + 1, HW - 1));
  }

  sendOff(p, why) {
    p.removed = true;
    p.state = 'run';
    this.stats[p.team].red++;
    if (this.ball.owner === p.idx) this.ball.owner = -1;
    p.x = -HL - 30; p.z = -HW - 20 + p.team * 40;
    this.emit('card', { team: p.team, player: p.idx, color: 'red', why });
    if (p.idx === this.humanIdx) this.switchControl();
  }

  // Substitution: slot gets a player from the bench (index in bench list). Returns true on success.
  substitute(team, slot, benchIdx) {
    const bench = this.bench[team];
    if (!bench || !bench[benchIdx]) return false;
    const p = this.players[team * 11 + slot];
    const data = bench[benchIdx];
    bench[benchIdx] = p.data;
    p.data = data;
    p.attrs = data.attrs;
    p.stamina = 100;
    p.cardCount = p.cardCount || 0;
    this.emit('sub', { team, player: p.idx });
    return true;
  }

  // Ball physics, pickups, goals, out-of-play.
  updateBall(dt, frozenLines) {
    const b = this.ball;
    if (b.owner >= 0) {
      const p = this.players[b.owner];
      if (!p || p.removed) { b.owner = -1; }
      else {
        const sp = Math.hypot(p.vx, p.vz);
        let dx = Math.sin(p.facing), dz = Math.cos(p.facing);
        if (sp > 1.2) { dx = p.vx / sp; dz = p.vz / sp; }
        const off = p.state === 'setpiece' ? 0.55 : 0.6;
        b.x = p.x + dx * off;
        b.z = p.z + dz * off;
        b.y = BALL_R;
        b.vx = p.vx; b.vz = p.vz; b.vy = 0;
        p.carryT += dt;
        this.stats[p.team].possession += dt;
        if (this.phase === 'play' && p.team !== this.lastKickTeam) { /* keep */ }
        return;
      }
    }
    const prevX = b.x, prevZ = b.z, prevY = b.y;
    b.vy -= GRAVITY * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    if (b.y < BALL_R) {
      b.y = BALL_R;
      if (b.vy < -1.5) { b.vy = -b.vy * 0.45; b.vx *= 0.85; b.vz *= 0.85; }
      else b.vy = 0;
    }
    const sp = Math.hypot(b.vx, b.vz);
    if (b.y <= BALL_R + 0.01) {
      const ns = Math.max(0, sp - ROLL_DECEL * dt);
      if (sp > 1e-6) { b.vx *= ns / sp; b.vz *= ns / sp; }
    } else {
      b.vx *= Math.exp(-0.05 * dt); b.vz *= Math.exp(-0.05 * dt);
    }
    if (this.phase === 'penlive' || frozenLines) {
      // Goals are decided by the penalty flow; keep the ball on screen.
      this.pickupCheck(prevY);
      return;
    }
    // Goal line crossings.
    for (const s of [1, -1]) {
      const edge = s * HL;
      const crossed = (s > 0 && prevX < edge && b.x >= edge) || (s < 0 && prevX > edge && b.x <= edge);
      if (!crossed) continue;
      const f = (edge - prevX) / ((b.x - prevX) || 1e-6);
      const zc = prevZ + f * (b.z - prevZ);
      const yc = prevY + f * (b.y - prevY);
      const defTeam = this.att(0) * s > 0 ? 1 : 0; // team that defends this goal
      const attTeam = 1 - defTeam;
      if (Math.abs(zc) < POST_Z && yc < GOAL_H) {
        const gk = this.players[defTeam * 11];
        const shooterTeam = b.lastTouchTeam;
        if (shooterTeam === attTeam && this.phase === 'play') this.stats[attTeam].onTarget++;
        if (shooterTeam === attTeam && !gk.removed && this.phase === 'play') {
          const reach = 1.4 + gk.attrs.gk / 100 * 1.3 + (gk.human ? 0 : 0.2);
          const dGk = Math.hypot(gk.x - edge, gk.z - zc);
          const pSave = clamp(0.55 + gk.attrs.gk / 300 + this.diff.gkSave - (Math.hypot(b.vx, b.vz) - 20) * 0.004, 0.15, 0.92);
          if (dGk < reach && this.rand() < pSave) {
            b.x = edge - s * 0.5; b.z = zc; b.y = Math.min(Math.max(yc, BALL_R), 2.0);
            b.owner = gk.idx;
            b.lastTouch = gk.idx; b.prevTouch = b.lastTouch; b.lastTouchTeam = defTeam;
            this.stats[defTeam].saves++;
            gk.state = 'dive'; gk.stateT = 0;
            gk.diveX = (zc - gk.z) / (Math.hypot(zc - gk.z, 0.01)); gk.diveZ = 0;
            gk.facing = s > 0 ? Math.PI / 2 : -Math.PI / 2;
            gk.vx = gk.vz = 0;
            this.emit('save', { team: defTeam, player: gk.idx, shooter: b.lastTouch });
            this.emit('shotOnTarget', {});
            return;
          }
        }
        if (this.phase === 'play' || this.phase === 'restart') {
          this.emit('shotOnTarget', {});
          const scorer = b.lastTouch;
          this.scoreGoal(attTeam, scorer, false);
          b.x = edge + s * 1.0; b.z = zc; b.y = Math.min(yc, 1.8);
          return;
        }
      }
      if (Math.abs(zc) >= POST_Z && Math.abs(zc) < POST_Z + 0.6 && yc < GOAL_H && this.phase === 'play') {
        b.x = edge - s * 0.25;
        b.vx = -s * Math.abs(b.vx) * 0.4;
        this.emit('post', { team: attTeam });
        return;
      }
    }

    this.pickupCheck(prevY);
    if (this.phase !== 'play' || b.owner >= 0) return;
    this.outOfPlay();
  }

  pickupCheck(prevY) {
    const b = this.ball;
    if (b.owner >= 0) return;
    if (b.y > 1.4) return;
    const fast = Math.hypot(b.vx, b.vz) > 14;
    let best = null, bd = 1e9;
    for (const p of this.players) {
      if (p.removed || p.kickCD > 0) continue;
      if (this.restart && this.restart.taker !== p.idx && this.phase === 'restart') continue;
      if (this.penLive) continue;
      const d = Math.hypot(p.x - b.x, p.z - b.z);
      const r = fast ? PICKUP_R * 0.7 : PICKUP_R;
      if (d < r && d < bd) { bd = d; best = p; }
    }
    if (!best) return;
    if (fast && this.rand() < 0.5) return;
    const isOpp = best.team !== b.lastTouchTeam;
    const wasOffside = best.offside && this.phase === 'play' && b.lastTouchTeam === best.team;
    b.owner = best.idx;
    b.prevTouch = b.lastTouch;
    b.lastTouch = best.idx;
    b.lastTouchTeam = best.team;
    if (best.team !== this.lastKickTeam) { /* possession change; flags are reset on the next pass */ }
    if (this.restart && this.phase === 'restart') { /* taker picks up their own restart */ }
    if (this.humanTeam >= 0 && best.team === this.humanTeam && this.humanIdx !== best.idx) {
      const cur = this.players[this.humanIdx];
      if (cur) cur.human = false;
      this.humanIdx = best.idx;
      best.human = true;
    }
    if (wasOffside) {
      this.emit('offside', { team: best.team, player: best.idx });
      this.offsideRestart(best);
      return;
    }
    if (isOpp && this.phase === 'play') {
      for (const q of this.players) q.offside = false;
    }
    if (this.phase === 'play' && this.lastPassTeam === best.team && this.lastPasser !== best.idx) {
      this.stats[best.team].passOk++;
    }
    void prevY;
  }

  offsideRestart(p) {
    const defTeam = 1 - p.team;
    const x = clamp(p.x, -HL + 2, HL - 2), z = clamp(p.z, -HW + 1, HW - 1);
    this.setRestart('freekick', defTeam, x, z);
  }

  outOfPlay() {
    const b = this.ball;
    if (Math.abs(b.z) > HW) {
      const throwTeam = b.lastTouchTeam >= 0 ? 1 - b.lastTouchTeam : (this.rand() < 0.5 ? 0 : 1);
      const x = clamp(b.x, -HL + 0.5, HL - 0.5);
      const z = Math.sign(b.z) * (HW - 0.2);
      this.setRestart('throwin', throwTeam, x, z);
      return;
    }
    if (Math.abs(b.x) > HL) {
      const s = Math.sign(b.x);
      const defTeam = this.att(0) * s > 0 ? 1 : 0;
      if (b.lastTouchTeam === defTeam) {
        // Corner for the attacking team.
        const attTeam = 1 - defTeam;
        const z = Math.sign(b.z) || (this.rand() < 0.5 ? 1 : -1);
        this.stats[attTeam].corners++;
        this.setRestart('corner', attTeam, s * (HL - 0.2), z * (HW - 0.2));
      } else {
        this.setRestart('goalkick', defTeam, s * (HL - 5.5), 0);
      }
      return;
    }
    if (b.y > 30) b.y = 30;
  }

  updateStats(dt) {
    // Possession counted in updateBall. Nothing else per-frame yet.
    void dt;
  }

  // Shows the match minute for the HUD (0-90, 90+ for extra time).
  displayMinute() {
    const len = this.half <= 2 ? this.halfSeconds : this.extraSeconds;
    const frac = clamp(1 - this.clock / (len || 1), 0, 1);
    if (this.half === 1) return Math.floor(frac * 45);
    if (this.half === 2) return 45 + Math.floor(frac * 45);
    return 90 + Math.floor(frac * 15);
  }

  possessionTeam() {
    if (this.ball.owner >= 0) return this.players[this.ball.owner].team;
    return this.ball.lastTouchTeam;
  }
}

export { STAT_KEYS };
