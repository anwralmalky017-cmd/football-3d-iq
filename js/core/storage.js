// Saved progress and settings. Uses localStorage when it works; falls back to memory (e.g. private mode).
const KEY = 'football3d-iq:v1';
const DEFAULT = {
  settings: { difficulty: 'normal', formation: '4-4-2', quality: 'auto', sound: true, halfLength: 180, camera: 'broadcast' },
  coins: 0,
  levels: {},
  record: { played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0 },
  team: 'shatt',
};

let memory = null;

function backend() {
  try {
    const t = '__probe__';
    window.localStorage.setItem(t, '1');
    window.localStorage.removeItem(t);
    return window.localStorage;
  } catch (e) {
    return null;
  }
}

function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

export function loadState() {
  let data = null;
  const ls = backend();
  try {
    if (ls) {
      const raw = ls.getItem(KEY);
      if (raw) data = JSON.parse(raw);
    } else if (memory) {
      data = memory;
    }
  } catch (e) {
    data = null;
  }
  const base = clone(DEFAULT);
  if (data && typeof data === 'object') {
    Object.assign(base.settings, data.settings || {});
    base.coins = Number.isFinite(data.coins) ? data.coins : base.coins;
    base.levels = data.levels && typeof data.levels === 'object' ? data.levels : {};
    Object.assign(base.record, data.record || {});
    base.team = typeof data.team === 'string' ? data.team : base.team;
  }
  return base;
}

export function saveState(state) {
  const text = JSON.stringify(state);
  memory = JSON.parse(text);
  const ls = backend();
  if (!ls) return false;
  try {
    ls.setItem(KEY, text);
    return true;
  } catch (e) {
    return false;
  }
}
