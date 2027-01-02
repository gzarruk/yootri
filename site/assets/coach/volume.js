/* How long sessions are. The longest sessions per race and the two-hour weekday
   window are the owner's numbers; the shares per kind of week are starting
   guesses, unfitted. All of it is for a 70.3 or an IRONMAN and nothing shorter. */

import { DAYS } from './template.js';

export const LIMITS = Object.freeze({
  '70.3': Object.freeze({ longRide: 210, longRun: 120, longSwimMeters: 3000, raceRide: true }),
  ironman: Object.freeze({ longRide: 360, longRun: 180, longSwimMeters: 4500, raceRide: false }),
});

export const DEFAULT_RULES = Object.freeze({
  limits: LIMITS,
  peak: 0.85,
  taper: Object.freeze([0.75, 0.5]), // the week before race week, then race week
  rest: 0.7,
  raceTaper: 0.7,
  window: Object.freeze({ days: Object.freeze(['Tue', 'Wed', 'Thu', 'Fri']), minutes: 120 }),
});

const num = (v, lo, hi, or) => (Number.isFinite(v) && v >= lo && v <= hi ? v : or);

/** Edited rules over the defaults. Total: anything unusable keeps its default. */
export function normalizeRules(raw) {
  const d = DEFAULT_RULES;
  const share = (v, or) => num(v, 0.2, 1, or);
  const limits = Object.fromEntries(Object.entries(LIMITS).map(([type, l]) => {
    const r = raw?.limits?.[type];
    return [type, {
      longRide: num(r?.longRide, 60, 480, l.longRide),
      longRun: num(r?.longRun, 30, 300, l.longRun),
      longSwimMeters: num(r?.longSwimMeters, 500, 8000, l.longSwimMeters),
      raceRide: l.raceRide,
    }];
  }));
  const days = raw?.window?.days;
  return {
    limits,
    peak: share(raw?.peak, d.peak),
    taper: d.taper.map((v, i) => share(raw?.taper?.[i], v)),
    rest: share(raw?.rest, d.rest),
    raceTaper: share(raw?.raceTaper, d.raceTaper),
    window: {
      days: Array.isArray(days) ? DAYS.filter((x) => days.includes(x)) : [...d.window.days],
      minutes: num(raw?.window?.minutes, 30, 360, d.window.minutes),
    },
  };
}

export const round5 = (n) => Math.round(n / 5) * 5;
const floor5 = (n) => Math.floor(n / 5) * 5;
export const swimMeters = (minutes, pace) => Math.max(100, Math.round((minutes * 60) / pace) * 100);
export const swimMinutes = (meters, pace) => Math.max(5, round5((meters / 100) * pace / 60));

/* What gives way first when a day is too full. The long work is protected last. */
const RANK = { optional: 0, strength: 1, brick: 1, easy: 2, technique: 3, endurance: 4, intervals: 5, long: 6 };
export const rankOf = (role) => RANK[role] ?? 2;
export const sum = (items) => items.reduce((n, s) => n + s.minutes, 0);

/**
 * Fit one day into its window. Each item is `{ role, minutes, floor }`. Lesser
 * sessions are shortened first, never below their floor; then strength, then
 * optional work, is left out. The day's main session is cut only when it alone
 * is longer than the window. Returns `{ items, note }`.
 */
export function fitWindow(items, limit) {
  let out = items.map((s) => ({ ...s }));
  if (sum(out) <= limit) return { items: out, note: null };
  const key = Math.max(...out.map((s) => rankOf(s.role)));
  const main = out.filter((s) => rankOf(s.role) === key);
  // Two equally important sessions share the cut; a single one keeps its length.
  const shrinkable = (s) => s.minutes - 5 >= s.floor && (rankOf(s.role) < key || main.length > 1);
  while (sum(out) > limit) {
    const next = out.filter(shrinkable).sort((a, b) => rankOf(a.role) - rankOf(b.role) || b.minutes - a.minutes)[0];
    if (!next) break;
    next.minutes -= 5;
  }
  const dropped = [];
  for (const role of ['strength', 'optional']) {
    if (sum(out) <= limit) break;
    if (out.some((s) => s.role === role)) { dropped.push(role); out = out.filter((s) => s.role !== role); }
  }
  // With room made, the sessions that were shortened for nothing get their length back.
  if (dropped.length) {
    for (const s of out) s.minutes = Math.min(items.find((x) => x.id === s.id).minutes, s.minutes + Math.max(0, floor5(limit - sum(out))));
  }
  if (sum(out) > limit) {
    const big = out.reduce((a, b) => (b.minutes > a.minutes ? b : a));
    big.minutes = Math.max(5, floor5(limit - (sum(out) - big.minutes)));
    return { items: out, note: `shortened to fit the ${limit}-minute day` };
  }
  return { items: out, note: dropped.length ? `${dropped.join(' and ')} left out to fit the ${limit}-minute day` : null };
}

/**
 * What is left of a weekday's window: longer cool-down, stretching, light
 * walking. Worked out when drawn, never stored and never counted as training.
 * Null on a day with no window: a rest day, the weekend, a race day.
 */
export function easyTime(dayName, sessions, rules, { race = false } = {}) {
  if (race || !rules.window.days.includes(dayName) || !sessions.length) return null;
  const spare = rules.window.minutes - sum(sessions);
  return { easy: Math.max(0, spare), over: Math.max(0, -spare) };
}
