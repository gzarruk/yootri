/* Races. One may be the main race, a 70.3 or an IRONMAN, and it alone shapes the
   season. Every other race is part of the training: it gets a taper week and
   its own day, and no period is ever built towards it. */

import { parseISO, toISO } from './dates.js';

export const MAIN_TYPES = ['70.3', 'ironman'];
export const RACE_TYPES = ['sprint', 'olympic', 'swimrun', ...MAIN_TYPES];
const LABELS = { sprint: 'Sprint', olympic: 'Olympic', swimrun: 'Swim-run', 70.3: '70.3', ironman: 'IRONMAN' };
export const raceLabel = (type) => LABELS[type] ?? String(type ?? '');

const MAIN_ONLY = 'yootri builds a season for a 70.3 or an IRONMAN. A shorter race is training on the way to one: add it as a training race and it gets a taper week.';

/** What is wrong with a race somebody is adding, in a sentence, or null. */
export function raceProblem(raw) {
  if (!RACE_TYPES.includes(raw?.type)) return `The race must be one of: ${RACE_TYPES.map(raceLabel).join(', ')}.`;
  if (toISO(parseISO(raw.date)) !== raw.date) return 'The race needs a real date, written YYYY-MM-DD.';
  if (raw.main && !MAIN_TYPES.includes(raw.type)) return MAIN_ONLY;
  return null;
}

/** Stored races, cleaned. Total: at most one main race, and never a short one. */
export function normalizeEvents(raw) {
  const seen = new Set();
  let main = false;
  return (Array.isArray(raw) ? raw : []).flatMap((e) => {
    if (!e || typeof e.id !== 'string' || !e.id || seen.has(e.id) || raceProblem({ ...e, main: false })) return [];
    seen.add(e.id);
    const isMain = e.main === true && !main && MAIN_TYPES.includes(e.type);
    main ||= isMain;
    const minutes = Number.isFinite(e.expectedMinutes) && e.expectedMinutes >= 20 && e.expectedMinutes <= 1200 ? Math.round(e.expectedMinutes) : null;
    const name = typeof e.name === 'string' ? e.name.trim().slice(0, 80) : '';
    return [{ id: e.id, name: name || raceLabel(e.type), date: e.date, type: e.type, main: isMain, ...(minutes ? { expectedMinutes: minutes } : {}) }];
  }).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export const mainRace = (events) => events.find((e) => e.main) ?? null;
