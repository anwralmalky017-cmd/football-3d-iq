// Menu screens in Arabic (RTL): home, team and settings, lineup, result. Each screen is built into #app.
import { TEAM_DEFS, FORMATION_NAMES, DIFFICULTY, squadFor } from '../data/teams.js';
import { pickLineup } from '../game/lineup.js';
import { portrait } from '../render/portrait.js';
import { el, button, clear } from './dom.js';

const DIFF_LABEL = { easy: 'سهل', normal: 'متوسط', hard: 'صعب' };
const QUALITY_LABEL = { auto: 'تلقائي', high: 'عالية', mid: 'متوسطة', low: 'منخفضة' };
const STAT_LABEL = [
  ['shots', 'التسديدات'], ['onTarget', 'على المرمى'], ['passes', 'التمريرات'], ['passOk', 'تمرير ناجح'],
  ['tackles', 'الاستلامات'], ['fouls', 'الأخطاء'], ['corners', 'الركنيات'], ['saves', 'التصديات'],
];

function badge(team, size = 96) {
  const squad = squadFor(team.id);
  const p = squad.find((x) => x.pos === 'FW') || squad[0];
  const c = portrait(p.face, team.kit, size);
  c.className = 'badge';
  return c;
}

function teamCard(team, selected, onPick) {
  const card = el('button', 'team-card' + (selected ? ' sel' : ''));
  card.appendChild(badge(team, 88));
  card.appendChild(el('span', 'team-name', team.name));
  card.appendChild(el('span', 'team-nick', team.nick));
  card.addEventListener('click', onPick);
  return card;
}

export function homeScreen(app, ctx) {
  clear(app);
  const s = ctx.state;
  const box = el('div', 'home');
  box.appendChild(el('h1', 'title', 'كرة القدم ثلاثية الأبعاد'));
  box.appendChild(el('p', 'subtitle', 'تشتغل بدون انترنت بعد أول فتحة'));
  const stats = el('div', 'home-stats');
  stats.appendChild(el('span', '', `العملات: ${s.coins}`));
  stats.appendChild(el('span', '', `مباريات: ${s.record.played}`));
  stats.appendChild(el('span', '', `فوز: ${s.record.won}`));
  box.appendChild(stats);
  const row = el('div', 'menu');
  row.appendChild(button('مباراة سريعة', () => ctx.go('team'), 'big primary'));
  row.appendChild(button('الإعدادات', () => ctx.go('settings'), 'big'));
  row.appendChild(button('الدوري والكأس والتدريب', () => ctx.toast('قريباً في التحديث القادم'), 'big soon'));
  box.appendChild(row);
  app.appendChild(box);
}

export function teamScreen(app, ctx) {
  clear(app);
  const s = ctx.state;
  const sel = ctx.draft;
  const box = el('div', 'pick');
  box.appendChild(el('h2', 'screen-title', 'اختر فريقك'));
  const grid = el('div', 'team-grid');
  for (const t of TEAM_DEFS) {
    grid.appendChild(teamCard(t, t.id === sel.teamId, () => { sel.teamId = t.id; teamScreen(app, ctx); }));
  }
  box.appendChild(grid);

  const opts = el('div', 'opts');
  const fGroup = el('div', 'opt-group');
  fGroup.appendChild(el('span', 'opt-label', 'التشكيلة'));
  for (const f of FORMATION_NAMES) {
    fGroup.appendChild(button(f, () => { sel.formation = f; teamScreen(app, ctx); }, sel.formation === f ? 'chip on' : 'chip'));
  }
  const dGroup = el('div', 'opt-group');
  dGroup.appendChild(el('span', 'opt-label', 'الصعوبة'));
  for (const d of Object.keys(DIFFICULTY)) {
    dGroup.appendChild(button(DIFF_LABEL[d], () => { sel.difficulty = d; teamScreen(app, ctx); }, sel.difficulty === d ? 'chip on' : 'chip'));
  }
  opts.append(fGroup, dGroup);
  box.appendChild(opts);

  const row = el('div', 'menu');
  row.appendChild(button('رجوع', () => ctx.go('home')));
  row.appendChild(button('ابدأ المباراة', () => ctx.startQuick(sel), 'big primary'));
  box.appendChild(row);
  void s;
  app.appendChild(box);
}

// Lineup preview with face badges for the human team and the opponent name.
export function lineupPreview(app, ctx, human, opp, formation) {
  clear(app);
  const box = el('div', 'lineup');
  box.appendChild(el('h2', 'screen-title', `${human.name} ضد ${opp.name}`));
  const xi = pickLineup(squadFor(human.id), formation).xi;
  const grid = el('div', 'xi');
  for (const p of xi) {
    const cell = el('div', 'xi-cell');
    const c = portrait(p.face, human.kit, 56);
    cell.appendChild(c);
    cell.appendChild(el('span', '', `${p.number} ${p.name}`));
    grid.appendChild(cell);
  }
  box.appendChild(grid);
  const row = el('div', 'menu');
  row.appendChild(button('رجوع', () => ctx.go('team')));
  row.appendChild(button('ابدأ', () => ctx.startQuick(ctx.draft, true), 'big primary'));
  box.appendChild(row);
  app.appendChild(box);
}

export function settingsScreen(app, ctx) {
  clear(app);
  const st = ctx.state.settings;
  const box = el('div', 'pick');
  box.appendChild(el('h2', 'screen-title', 'الإعدادات'));
  const opts = el('div', 'opts');
  const groups = [
    ['الصعوبة', Object.keys(DIFFICULTY), (v) => DIFF_LABEL[v], 'difficulty'],
    ['الصوت', ['on', 'off'], (v) => (v === 'on' ? 'تشغيل' : 'إيقاف'), 'sound'],
    ['الجودة', ['auto', 'high', 'mid', 'low'], (v) => QUALITY_LABEL[v], 'quality'],
    ['الكاميرا', ['broadcast', 'close'], (v) => (v === 'close' ? 'قريبة' : 'عامة'), 'camera'],
    ['مدة الشوط', ['120', '180', '240'], (v) => `${v / 60} دقيقة`, 'halfLength'],
  ];
  for (const [label, values, fmt, key] of groups) {
    const g = el('div', 'opt-group');
    g.appendChild(el('span', 'opt-label', label));
    for (const v of values) {
      const cur = key === 'sound' ? (st.sound ? 'on' : 'off') : key === 'halfLength' ? String(st.halfLength) : st[key];
      const val = key === 'halfLength' ? v : v;
      g.appendChild(button(fmt(key === 'halfLength' ? Number(v) : v), () => {
        if (key === 'sound') st.sound = v === 'on';
        else if (key === 'halfLength') st.halfLength = Number(v);
        else st[key] = v;
        ctx.save();
        settingsScreen(app, ctx);
      }, (cur === val) ? 'chip on' : 'chip'));
    }
    opts.appendChild(g);
  }
  box.appendChild(opts);
  const row = el('div', 'menu');
  row.appendChild(button('رجوع', () => ctx.go('home')));
  box.appendChild(row);
  app.appendChild(box);
}

export function resultScreen(app, ctx, r, reward) {
  clear(app);
  const box = el('div', 'result');
  box.appendChild(el('h2', 'screen-title', 'نهاية المباراة'));
  const h = r.humanTeam >= 0 ? r.humanTeam : 0;
  const verdict = r.winner === -1 ? 'تعادل' : r.humanTeam < 0 ? (r.winner === 0 ? 'فاز الفريق الأول' : 'فاز الفريق الثاني') : r.winner === h ? 'فزت!' : 'خسرت هذه المرة';
  box.appendChild(el('p', 'result-verdict', verdict));
  const sc = el('p', 'result-score', `${r.teams[0]}  ${r.score[0]} - ${r.score[1]}  ${r.teams[1]}`);
  box.appendChild(sc);
  if (r.pens) box.appendChild(el('p', 'result-pens', `ركلات الترجيح: ${r.pens[0]} - ${r.pens[1]}`));
  const table = el('table', 'stats');
  for (const [k, label] of STAT_LABEL) {
    const tr = el('tr');
    tr.appendChild(el('td', '', label));
    tr.appendChild(el('td', '', String(r.stats[0][k] ?? 0)));
    tr.appendChild(el('td', '', String(r.stats[1][k] ?? 0)));
    table.appendChild(tr);
  }
  box.appendChild(table);
  box.appendChild(el('p', 'reward', `ربحت ${reward} عملة`));
  const row = el('div', 'menu');
  row.appendChild(button('مباراة جديدة', () => ctx.go('team'), 'primary'));
  row.appendChild(button('الرئيسية', () => ctx.go('home')));
  box.appendChild(row);
  app.appendChild(box);
}
