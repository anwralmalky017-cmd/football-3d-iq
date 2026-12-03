// Runs one match: fixed 60 Hz simulation loop, rendering, HUD, pause and substitutions,
// half-time, extra time and penalty shoot-out flow, and the final result.
import { Match } from '../sim/match.js';
import { createView } from '../render/view.js';
import { createControls } from '../input/controls.js';
import { lineFor } from '../sim/commentary.js';
import { sfx, crowd, stopCrowd, unlock } from '../core/audio.js';
import { el, button, panel, clear } from '../ui/dom.js';
import { portrait } from '../render/portrait.js';

const DT = 1 / 60;

export class MatchController {
  // opts: { canvas, root, cfg, quality, sound, onFinish(result), onExit() }
  constructor(opts) {
    this.opts = opts;
    this.cfg = opts.cfg;
    this.teams = opts.cfg.teams;
    this.match = new Match(opts.cfg);
    this.view = createView(opts.canvas, { quality: opts.quality, teams: this.teams, camera: opts.camera });
    this.view.setMatch(this.match, this.teams);
    this.root = opts.root;
    this.sound = opts.sound !== false;
    this.state = 'live'; // live | pause | interval | shootout | end
    this.acc = 0;
    this.last = performance.now();
    this.waitT = 0;
    this.waitCb = null;
    this.banner = { text: '', t: 0 };
    this.shootout = false;
    this.pens = [0, 0];
    this.kicks = [0, 0];
    this.shootTaken = 0;
    this.order = null;
    this.regScore = null;
    this.panelEl = null;
    this.crowdT = 0;
    this.buildHud();
    this.controls = createControls(this.root, (name, down) => this.onButton(name, down));
    this.onVis = () => { if (document.hidden && this.state === 'live') this.pause(); };
    document.addEventListener('visibilitychange', this.onVis);
    unlock();
    if (this.sound) crowd(0.4);
    this.rafId = requestAnimationFrame((t) => this.frame(t));
    this.running = true;
    this.say(this.match.humanTeam >= 0 ? 'ابدأ المباراة' : 'بداية المباراة');
  }

  buildHud() {
    const h = el('div', 'hud');
    this.hudScore = el('div', 'hud-score');
    this.hudClock = el('div', 'hud-clock');
    this.hudBanner = el('div', 'hud-banner');
    this.hudComm = el('div', 'hud-comm');
    this.pauseBtn = button('إيقاف', () => this.pause(), 'hud-pause');
    h.append(this.hudScore, this.hudClock, this.hudBanner, this.hudComm, this.pauseBtn);
    this.root.appendChild(h);
    this.hud = h;
    this.goalCard = el('div', 'goal-card');
    this.goalCardT = 0;
    this.root.appendChild(this.goalCard);
  }

  // Close-up card for the scorer: face, name and team, shown for a few seconds.
  showGoalCard(idx) {
    const p = idx >= 0 ? this.match.players[idx] : null;
    if (!p || !p.data) return;
    const team = this.teams[p.team];
    const kit = p.role === 'GK' ? team.gk : team.kit;
    clear(this.goalCard);
    this.goalCard.appendChild(portrait(p.data.face, kit, 112));
    const info = el('div', 'goal-info');
    info.appendChild(el('span', 'goal-name', `${p.data.number} ${p.data.name}`));
    info.appendChild(el('span', 'goal-team', team.name));
    this.goalCard.appendChild(info);
    this.goalCardT = 3.2;
    this.goalCard.classList.add('show');
  }

  say(text) {
    if (!text) return;
    this.hudComm.textContent = text;
    this.hudComm.classList.remove('flash');
    void this.hudComm.offsetWidth;
    this.hudComm.classList.add('flash');
  }

  showBanner(text, secs = 1.8) {
    this.banner = { text, t: secs };
  }

  wait(secs, cb) {
    this.waitT = secs;
    this.waitCb = cb;
  }

  frame(now) {
    if (!this.running) return;
    this.rafId = requestAnimationFrame((t) => this.frame(t));
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!(dt >= 0)) dt = 0;
    dt = Math.min(dt, 0.1);
    if (this.state === 'live' || this.state === 'shootout') {
      this.acc += dt;
      while (this.acc >= DT && (this.state === 'live' || this.state === 'shootout')) {
        this.tick(DT);
        this.acc -= DT;
      }
    } else {
      this.acc = 0;
    }
    this.view.render(this.match, dt, now / 1000);
    this.updateHud(dt);
  }

  tick(dt) {
    if (this.waitT > 0) {
      this.waitT -= dt;
      if (this.waitT <= 0) {
        this.waitT = 0;
        const cb = this.waitCb;
        this.waitCb = null;
        if (cb) cb();
      }
      return;
    }
    const c = this.controls.state;
    this.match.setInput(c.mx, c.mz, c.sprint);
    this.match.step(dt);
    const events = this.match.drainEvents();
    for (const e of events) {
      this.handleEvent(e);
      if (this.state !== 'live' && this.state !== 'shootout') break;
    }
  }

  name(idx) {
    const p = idx >= 0 ? this.match.players[idx] : null;
    return p && p.data ? p.data.name : '';
  }

  teamName(t) {
    return this.teams[t] ? this.teams[t].name : '';
  }

  handleEvent(e) {
    const m = this.match;
    switch (e.type) {
      case 'restart':
        if (e.kind === 'penalty') { sfx.whistle(); this.say(lineFor('penalty')); }
        else if (e.kind === 'freeKick') { sfx.whistle(); this.say(lineFor('restart', { kind: 'freeKick' })); }
        else if (e.kind && e.kind !== 'kickoff') this.say(lineFor('restart', { kind: e.kind, team: this.teamName(e.team) }));
        break;
      case 'kickoffHalf':
        sfx.whistle();
        this.say(lineFor('kickoff'));
        break;
      case 'shot':
        this.say(lineFor('shot', { scorer: this.name(e.player ?? e.shooter) }));
        break;
      case 'goal': {
        sfx.goal();
        if (this.state === 'shootout') this.wait(1.6, () => this.nextPenalty());
        if (this.sound) crowd(1);
        this.crowdT = 4;
        this.showBanner(e.ownGoal ? 'هدف بالخطأ' : 'هدف!', 2.2);
        this.showGoalCard(e.scorer ?? e.player);
        this.say(lineFor('goal', { scorer: this.name(e.scorer ?? e.player), team: this.teamName(e.team), ownGoal: e.ownGoal, penalty: e.penalty }));
        break;
      }
      case 'save':
        sfx.save();
        this.say(lineFor('save'));
        break;
      case 'post':
        sfx.post();
        this.say(lineFor('post'));
        break;
      case 'miss':
        this.say(lineFor('miss', { scorer: this.name(e.player) }));
        break;
      case 'offside':
        this.say(lineFor('offside'));
        break;
      case 'foul':
        sfx.whistle();
        this.say(lineFor('foul', { scorer: this.name(e.player ?? e.victim) }));
        break;
      case 'card':
        sfx.card();
        this.say(lineFor('card', { card: e.color, scorer: this.name(e.player) }));
        break;
      case 'tackle':
        sfx.tackle();
        break;
      case 'sub':
        this.say(lineFor('sub', { scorer: this.name(e.player) }));
        break;
      case 'penalty':
        if (this.state === 'shootout') {
          this.kicks[e.team]++;
          if (e.outcome === 'goal') this.pens[e.team]++;
          this.shootTaken++;
          this.showBanner(e.outcome === 'goal' ? 'تسجيل' : e.outcome === 'save' ? 'تصدي' : 'ضاعت', 1.4);
        }
        break;
      case 'penEnd':
        if (this.state === 'shootout') this.wait(1.2, () => this.nextPenalty());
        break;
      case 'halftime':
        this.openInterval();
        break;
      case 'fulltime':
        this.onFullTime();
        break;
      default:
        break;
    }
    void m;
  }

  onFullTime() {
    const m = this.match;
    const tied = m.score[0] === m.score[1];
    this.say(lineFor('fulltime'));
    if (m.knockout && tied && m.half === 2) {
      this.showBanner('وقت إضافي', 2.5);
      this.wait(2.5, () => { this.say('الوقت الإضافي يبدأ'); m.startExtraTime(); });
      return;
    }
    if (m.knockout && tied && m.half === 3) {
      this.showBanner('ركلات الترجيح', 2.5);
      this.wait(2.5, () => this.startShootout());
      return;
    }
    this.showBanner('انتهت المباراة', 2.5);
    this.wait(2.8, () => this.finish());
  }

  // ---- half time, pause and substitutions ----------------------------------------------

  openInterval() {
    this.state = 'interval';
    this.stopPanel();
    const m = this.match;
    const body = [el('p', 'panel-text', `النتيجة: ${this.teamName(0)} ${m.score[0]} - ${m.score[1]} ${this.teamName(1)}`)];
    const bench = m.humanTeam >= 0 ? this.subsButton() : null;
    const buttons = [{ text: 'الشوط الثاني', cls: 'primary', onClick: () => this.resumeFrom(() => m.startHalf(2, this.cfg.halfSeconds)) }];
    if (bench) buttons.push(bench);
    this.panelEl = panel(this.root, 'استراحة', body, buttons);
  }

  resumeFrom(fn) {
    this.stopPanel();
    this.state = 'live';
    fn();
  }

  stopPanel() {
    if (this.panelEl) { this.panelEl.remove(); this.panelEl = null; }
  }

  pause() {
    if (this.state !== 'live') return;
    this.state = 'pause';
    this.openPauseMenu();
  }

  openPauseMenu() {
    this.stopPanel();
    this.panelEl = panel(this.root, 'إيقاف مؤقت', [], [
      { text: 'متابعة', cls: 'primary', onClick: () => this.resumeFrom(() => {}) },
      this.subsButton(),
      { text: 'الخروج من المباراة', cls: 'danger', onClick: () => this.quit() },
    ]);
  }

  subsButton() {
    const m = this.match;
    if (m.humanTeam < 0) return null;
    return { text: 'تبديلات', onClick: () => this.openSubs() };
  }

  openSubs() {
    const m = this.match;
    const t = m.humanTeam;
    this.stopPanel();
    const benchList = m.bench[t] || [];
    const body = [];
    const wrap = el('div', 'subs');
    body.push(wrap);
    const showBench = () => {
      clear(wrap);
      wrap.appendChild(el('p', 'panel-text', 'اختر لاعب من الاحتياط'));
      benchList.forEach((p, i) => {
        wrap.appendChild(button(`${p.name} (${p.number})`, () => showField(i), 'sub-btn'));
      });
    };
    const showField = (benchIdx) => {
      clear(wrap);
      wrap.appendChild(el('p', 'panel-text', 'اختر لاعب يخرج من الملعب'));
      for (let s = 0; s < 11; s++) {
        const p = m.players[t * 11 + s];
        if (p.removed || p.role === 'GK') continue;
        wrap.appendChild(button(`${p.data.name} (${p.data.number})`, () => {
          if (m.substitute(t, s, benchIdx)) this.say('تبديل جديد');
          this.openPauseOrInterval();
        }, 'sub-btn'));
      }
      wrap.appendChild(button('رجوع', () => this.openPauseOrInterval(), 'sub-btn'));
    };
    showBench();
    this.panelEl = panel(this.root, 'التبديلات', body, [
      { text: 'رجوع', onClick: () => this.openPauseOrInterval() },
    ]);
  }

  openPauseOrInterval() {
    if (this.match.phase === 'interval') this.openInterval();
    else this.openPauseMenu();
  }

  // ---- penalty shoot-out ---------------------------------------------------------------

  takerOrder(t) {
    const m = this.match;
    const slots = [];
    for (let s = 1; s < 11; s++) slots.push(s);
    slots.sort((a, b) => m.players[t * 11 + b].attrs.shot - m.players[t * 11 + a].attrs.shot);
    return slots;
  }

  startShootout() {
    this.state = 'shootout';
    this.shootout = true;
    this.stopPanel();
    this.regScore = this.match.score.slice();
    this.pens = [0, 0];
    this.kicks = [0, 0];
    this.shootTaken = 0;
    this.order = [this.takerOrder(0), this.takerOrder(1)];
    this.say('ركلات الترجيح');
    this.nextPenalty();
  }

  shootoutDecided() {
    const [a, b] = this.kicks;
    const [pa, pb] = this.pens;
    const ra = Math.max(0, 5 - a);
    const rb = Math.max(0, 5 - b);
    if (a >= 5 && b >= 5 && a === b && pa !== pb) return true;
    if (pa > pb + rb) return true;
    if (pb > pa + ra) return true;
    return false;
  }

  nextPenalty() {
    if (this.shootoutDecided()) return this.finish();
    const team = this.shootTaken % 2;
    const round = Math.floor(this.shootTaken / 2);
    const order = this.order[team];
    const slot = order[round % order.length];
    this.match.setupPenalty(team, slot);
  }

  // ---- input, HUD and finish -----------------------------------------------------------

  onButton(name, down) {
    if (this.state !== 'live' && this.state !== 'shootout') return;
    if (down) this.match.buttonDown(name);
    else this.match.buttonUp(name);
  }

  updateHud(dt) {
    const m = this.match;
    const a = this.teamName(0), b = this.teamName(1);
    if (this.shootout) {
      this.hudScore.textContent = `${a} ${this.regScore[0]} - ${this.regScore[1]} ${b}   |   الترجيح ${this.pens[0]} - ${this.pens[1]}`;
      this.hudClock.textContent = 'ركلات الترجيح';
    } else {
      this.hudScore.textContent = `${a}  ${m.score[0]} - ${m.score[1]}  ${b}`;
      this.hudClock.textContent = m.mode === 'match' ? `${m.displayMinute()}'` : '';
    }
    this.pauseBtn.style.display = this.shootout || this.state !== 'live' ? 'none' : '';
    if (this.banner.t > 0) {
      this.banner.t -= dt;
      this.hudBanner.textContent = this.banner.text;
      this.hudBanner.classList.toggle('show', this.banner.t > 0);
    } else {
      this.hudBanner.classList.remove('show');
    }
    if (this.goalCardT > 0) {
      this.goalCardT -= dt;
      if (this.goalCardT <= 0) this.goalCard.classList.remove('show');
    }
    this.controls.show(this.state === 'live' || this.state === 'shootout');
    this.hud.classList.toggle('hidden', this.state === 'end');
    this.crowdT = Math.max(0, this.crowdT - dt);
    if (this.sound) {
      this.crowdLevelT = (this.crowdLevelT || 0) - dt;
      if (this.crowdLevelT <= 0) {
        this.crowdLevelT = 1;
        crowd(this.crowdT > 0 ? 1 : 0.4);
      }
    }
  }

  finish() {
    if (this.state === 'end') return;
    const m = this.match;
    this.state = 'end';
    this.stopPanel();
    stopCrowd();
    const regular = this.regScore || m.score.slice();
    let winner = -1;
    if (this.shootout) winner = this.pens[0] > this.pens[1] ? 0 : 1;
    else if (regular[0] !== regular[1]) winner = regular[0] > regular[1] ? 0 : 1;
    this.opts.onFinish({
      teams: [this.teamName(0), this.teamName(1)],
      score: regular,
      pens: this.shootout ? this.pens.slice() : null,
      winner,
      stats: m.stats,
      humanTeam: m.humanTeam,
      knockout: m.knockout,
      minutes: m.displayMinute(),
    });
  }

  quit() {
    this.stopPanel();
    this.destroy();
    if (this.opts.onExit) this.opts.onExit();
  }

  destroy() {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    document.removeEventListener('visibilitychange', this.onVis);
    this.controls.destroy();
    this.hud.remove();
    this.stopPanel();
    stopCrowd();
    this.view.dispose();
  }
}
