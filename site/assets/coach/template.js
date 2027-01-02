/* The training week: a list of slots the athlete sets once and the whole season
   repeats. A slot says what kind of session goes on which day and how short or
   long it may be; which workout fills it is decided per week.

   yootri plans half (70.3) and full IRONMAN seasons only, and the default week
   is a long-course week: the weekend's long ride and long run anchor it. */

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DISCIPLINES = ['Swim', 'Bike', 'Run', 'Strength', 'Mobility'];
export const ROLES = ['intervals', 'endurance', 'long', 'easy', 'technique', 'strength', 'brick', 'optional'];
export const PERIODS = ['Base', 'Build', 'Peak', 'Taper'];

const slot = (id, day, disc, role, name, min, max) => ({ id, day, disc, role, name, min, max });

export const DEFAULT_TEMPLATE = Object.freeze([
  slot('mon-stretch', 'Mon', 'Mobility', 'optional', 'Stretching (optional)', 15, 30),
  slot('tue-bike', 'Tue', 'Bike', 'intervals', 'Bike intervals', 60, 75),
  slot('tue-strength', 'Tue', 'Strength', 'strength', 'Strength', 30, 40),
  slot('wed-swim', 'Wed', 'Swim', 'technique', 'Swim technique', 45, 60),
  slot('wed-run', 'Wed', 'Run', 'easy', 'Easy run', 40, 40),
  slot('thu-run', 'Thu', 'Run', 'intervals', 'Run intervals', 50, 60),
  slot('thu-bike', 'Thu', 'Bike', 'intervals', 'Bike sweet spot', 60, 75),
  slot('fri-swim', 'Fri', 'Swim', 'endurance', 'Endurance swim', 45, 60),
  slot('fri-strength', 'Fri', 'Strength', 'strength', 'Strength', 30, 30),
  slot('sat-ride', 'Sat', 'Bike', 'long', 'Long ride', 120, 210),
  slot('sat-brick', 'Sat', 'Bike', 'brick', 'Brick run', 15, 20),
  slot('sun-run', 'Sun', 'Run', 'long', 'Long run', 75, 110),
  slot('sun-swim', 'Sun', 'Swim', 'easy', 'Easy swim', 30, 45),
].map(Object.freeze));

const text = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const minutes = (v) => (Number.isFinite(v) && v >= 5 && v <= 600 ? Math.round(v) : null);

/** A stored or edited template, cleaned. Total: a slot that makes no sense is dropped, never thrown on. */
export function normalizeTemplate(raw) {
  const seen = new Set();
  const out = [];
  for (const s of Array.isArray(raw) ? raw : []) {
    const id = text(s?.id, 40);
    const min = minutes(s?.min);
    if (!id || seen.has(id) || !DAYS.includes(s.day) || !DISCIPLINES.includes(s.disc) || !ROLES.includes(s.role) || min === null) continue;
    seen.add(id);
    const periods = Array.isArray(s.periods) ? PERIODS.filter((p) => s.periods.includes(p)) : [];
    out.push({
      id, day: s.day, disc: s.disc, role: s.role, name: text(s.name, 60) || s.disc, min,
      max: Math.max(min, minutes(s.max) ?? min),
      ...(periods.length && periods.length < PERIODS.length ? { periods } : {}),
    });
  }
  return out.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day)); // stable: order within a day is the athlete's
}

/** Sessions per discipline. A brick belongs to the long ride and optional work is extra, so neither counts. */
export function countByDiscipline(items) {
  const out = {};
  for (const s of items) if (s.role !== 'brick' && s.role !== 'optional') out[s.disc] = (out[s.disc] ?? 0) + 1;
  return out;
}
