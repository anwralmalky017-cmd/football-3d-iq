// App entry: loads saved progress, shows the menus, starts matches and saves the results.
import { TEAM_DEFS, FORMATION_NAMES, squadFor, teamById } from './data/teams.js';
import { pickLineup } from './game/lineup.js';
import { MatchController } from './game/controller.js';
import { loadState, saveState } from './core/storage.js';
import { setEnabled } from './core/audio.js';
import { el, clear } from './ui/dom.js';
import { homeScreen, teamScreen, settingsScreen, resultScreen } from './ui/screens.js';
import { loadGlb } from './render/glb.js';
import { setHeadModel } from './render/people.js';

const appEl = document.getElementById('app');
const gameEl = document.getElementById('game');
const canvas = document.getElementById('cv');
const overlay = document.getElementById('overlay');

const state = loadState();
setEnabled(state.settings.sound);
// Face model for players and portraits; the game falls back to a plain head if it cannot load.
loadGlb('./models/head.glb').then((geos) => setHeadModel(geos)).catch(() => false);

const toastEl = el('div', 'toast hidden');
document.body.appendChild(toastEl);
let toastTimer = 0;

let controller = null;
const draft = {
  teamId: teamById(state.team) ? state.team : TEAM_DEFS[0].id,
  formation: FORMATION_NAMES.includes(state.settings.formation) ? state.settings.formation : '4-4-2',
  difficulty: state.settings.difficulty,
};

const ctx = {
  state,
  draft,
  save() { saveState(state); },
  go(name) {
    if (controller) return;
    setScreen(name);
  },
  toast(text) {
    toastEl.textContent = text;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2200);
  },
  startQuick(pick) {
    startMatch(pick);
  },
};

function setScreen(name) {
  appEl.classList.remove('hidden');
  gameEl.classList.add('hidden');
  if (name === 'home') homeScreen(appEl, ctx);
  else if (name === 'team') teamScreen(appEl, ctx);
  else if (name === 'settings') settingsScreen(appEl, ctx);
}

function pickOpponent(teamId) {
  const others = TEAM_DEFS.filter((t) => t.id !== teamId);
  return others[Math.floor(Math.random() * others.length)];
}

function startMatch(pick) {
  state.team = pick.teamId;
  state.settings.formation = pick.formation;
  state.settings.difficulty = pick.difficulty;
  ctx.save();
  const home = teamById(pick.teamId) || TEAM_DEFS[0];
  const away = pickOpponent(home.id);
  const formations = [pick.formation, FORMATION_NAMES[Math.floor(Math.random() * FORMATION_NAMES.length)]];
  const teams = [home, away].map((t) => ({ id: t.id, name: t.name, kit: t.kit, gk: t.gk }));
  const sides = [home, away].map((t, i) => pickLineup(squadFor(t.id), formations[i]));
  const cfg = {
    seed: (Math.random() * 0xffffffff) >>> 0,
    halfSeconds: state.settings.halfLength,
    knockout: false,
    humanTeam: 0,
    difficulty: pick.difficulty,
    mode: 'match',
    teams,
    lineups: sides.map((s) => s.xi),
    benches: sides.map((s) => s.bench),
    formations,
  };
  ctx.lastOpponent = away.name;
  appEl.classList.add('hidden');
  gameEl.classList.remove('hidden');
  setEnabled(state.settings.sound);
  try {
    controller = new MatchController({
      canvas,
      root: overlay,
      cfg,
      quality: state.settings.quality === 'auto' ? 'mid' : state.settings.quality,
      camera: state.settings.camera,
      sound: state.settings.sound,
      onFinish: (r) => finishMatch(r),
      onExit: () => endMatchUi(),
    });
  } catch (err) {
    controller = null;
    gameEl.classList.add('hidden');
    appEl.classList.remove('hidden');
    setScreen('team');
    ctx.toast('الجهاز ما يدعم عرض ثلاثي الأبعاد');
  }
}

function endMatchUi() {
  if (controller && controller.running) controller.destroy();
  controller = null;
  clear(overlay);
  gameEl.classList.add('hidden');
  appEl.classList.remove('hidden');
  setScreen('home');
}

function finishMatch(r) {
  if (controller) controller.destroy();
  controller = null;
  clear(overlay);
  const h = r.humanTeam >= 0 ? r.humanTeam : 0;
  const mine = r.score[h];
  const theirs = r.score[1 - h];
  const rec = state.record;
  rec.played += 1;
  rec.goalsFor += mine;
  rec.goalsAgainst += theirs;
  let reward = 10 + mine * 20;
  if (r.winner === h) { rec.won += 1; reward += 40; }
  else if (r.winner === -1) { rec.drawn += 1; reward += 15; }
  else rec.lost += 1;
  state.coins += reward;
  ctx.save();
  gameEl.classList.add('hidden');
  appEl.classList.remove('hidden');
  resultScreen(appEl, ctx, r, reward);
}

// Show the home screen; the app stays usable offline once the service worker has cached it.
setScreen('home');

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./service-worker.js').catch(() => {});
  });
}
