// Picks an XI for a formation by role, and the bench from the rest of the squad.
import { FORMATIONS } from '../data/teams.js';

export function pickLineup(squad, formationName) {
  const form = FORMATIONS[formationName] || FORMATIONS['4-4-2'];
  const pool = { GK: [], DF: [], MF: [], FW: [] };
  for (const p of squad) pool[p.pos].push(p);
  const xi = [];
  for (const [role] of form) {
    const list = pool[role];
    if (list && list.length) xi.push(list.shift());
    else {
      // Fall back to any remaining outfield player if a role runs out.
      const any = pool.DF.length ? pool.DF : pool.MF.length ? pool.MF : pool.FW;
      xi.push(any.shift());
    }
  }
  const bench = [];
  for (const k of ['GK', 'DF', 'MF', 'FW']) bench.push(...pool[k]);
  return { xi, bench };
}
