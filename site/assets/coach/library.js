/* The workout library: the athlete's own workouts, each with an ordered list of
   steps to work through over the season. An intensity is a share of a threshold
   and never a wattage or a pace: those are worked out when a session is drawn,
   so a new FTP updates every session at once. */

import { DISCIPLINES, PERIODS, ROLES } from './template.js';

export const TARGETS = ['ftp', 'pace', 'css', 'effort'];
/** Used for swim times until the athlete enters a pace: two minutes per 100 m. */
export const FALLBACK_SWIM_PACE = 120;

const w = (id, disc, name, roles, periods, target, rest = {}) => ({
  id, disc, name, roles: ROLES.filter((r) => roles.includes(r)), periods, target, warmup: 0, cooldown: 0, rest: 0, steps: [], instructions: '', ...rest,
});
const pct = (kind, low, high) => ({ kind, low, high });
const reps = (...list) => list.map(([n, min]) => ({ reps: n, min }));
const swims = (...list) => list.map(([n, meters]) => ({ reps: n, meters }));
const WARM = { warmup: 10, cooldown: 5 };

/* A starter set, to be replaced by the athlete's own. Percentages and steps are
   starting guesses, except the threshold ride, which is the owner's. */
export const STARTER_LIBRARY = Object.freeze([
  w('bike-sweet-spot', 'Bike', 'Sweet spot', ['intervals'], ['Base'], pct('ftp', 88, 94), { ...WARM, rest: 4, steps: reps([3, 10], [3, 12], [2, 20]) }),
  w('bike-threshold', 'Bike', 'Threshold', ['intervals'], ['Build', 'Peak', 'Taper'], pct('ftp', 95, 105), { ...WARM, rest: 4, steps: reps([4, 8], [2, 15], [2, 20]) }),
  w('bike-long', 'Bike', 'Zone 2 ride', ['long', 'endurance', 'easy'], PERIODS, pct('ftp', 61, 75)),
  w('bike-brick', 'Bike', 'Brick run', ['brick'], PERIODS, pct('effort', 3, 4), { instructions: 'Straight off the bike, easy.' }),
  w('run-tempo', 'Run', 'Tempo', ['intervals'], ['Base'], pct('pace', 90, 95), { ...WARM, rest: 2, steps: reps([3, 8], [3, 10], [2, 15]) }),
  w('run-threshold', 'Run', 'Threshold', ['intervals'], ['Build', 'Peak', 'Taper'], pct('pace', 97, 102), { ...WARM, rest: 2, steps: reps([5, 5], [4, 7], [3, 10]) }),
  w('run-easy', 'Run', 'Easy run', ['easy', 'endurance'], PERIODS, pct('pace', 70, 80)),
  w('run-long', 'Run', 'Long run', ['long'], PERIODS, pct('pace', 72, 82)),
  w('swim-technique', 'Swim', 'Technique and intervals', ['technique', 'intervals'], PERIODS, pct('css', 95, 102), { warmup: 12, cooldown: 5, rest: 0.33, steps: swims([8, 50], [8, 100], [5, 200]) }),
  w('swim-endurance', 'Swim', 'Endurance swim', ['endurance', 'long'], PERIODS, pct('css', 85, 95)),
  w('swim-easy', 'Swim', 'Easy swim', ['easy'], PERIODS, pct('css', 75, 85)),
  w('strength-full', 'Strength', 'Full-body strength', ['strength'], PERIODS, pct('effort', 5, 7)),
  w('stretching', 'Mobility', 'Stretching', ['optional'], PERIODS, pct('effort', 1, 2)),
]);

const text = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const num = (v, lo, hi) => (Number.isFinite(v) && v >= lo && v <= hi ? v : null);

/** A stored or edited library, cleaned. Total. An empty role or period list means "any". */
export function normalizeLibrary(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).flatMap((x) => {
    const id = text(x?.id, 60);
    const name = text(x?.name, 60);
    const low = num(x?.target?.low, 1, 200);
    const high = num(x?.target?.high, 1, 200);
    if (!id || seen.has(id) || !name || !DISCIPLINES.includes(x.disc) || !TARGETS.includes(x.target?.kind) || low === null || high === null) return [];
    seen.add(id);
    const steps = (Array.isArray(x.steps) ? x.steps : []).flatMap((s) => {
      const n = num(s?.reps, 1, 60);
      const min = num(s?.min, 0.25, 240);
      const meters = x.disc === 'Swim' ? num(s?.meters, 25, 5000) : null;
      return n && (min || meters) ? [{ reps: Math.round(n), ...(meters ? { meters } : { min }) }] : [];
    });
    const pick = (all, some) => all.filter((v) => Array.isArray(some) && some.includes(v));
    return [{
      id, disc: x.disc, name, roles: pick(ROLES, x.roles), periods: pick(PERIODS, x.periods),
      target: { kind: x.target.kind, low: Math.min(low, high), high: Math.max(low, high) },
      warmup: num(x.warmup, 0, 60) ?? 0, cooldown: num(x.cooldown, 0, 60) ?? 0, rest: num(x.rest, 0, 30) ?? 0,
      steps, instructions: text(x.instructions, 2000),
    }];
  });
}

export const swimPace = (thresholds) => num(thresholds?.swimSecPer100, 50, 300) ?? FALLBACK_SWIM_PACE;

/** Whether a workout may fill a slot in a period. */
export const suits = (workout, slot, period) =>
  workout.disc === slot.disc
  && (!workout.roles.length || workout.roles.includes(slot.role))
  && (!workout.periods.length || workout.periods.includes(period));

const repMinutes = (step, thresholds) => step.min ?? (step.meters / 100) * swimPace(thresholds) / 60;

/** Warm-up, main set and cool-down in minutes, for `reps` of a step. */
export function coreMinutes(workout, step, thresholds, n = step.reps) {
  return Math.ceil(workout.warmup + n * repMinutes(step, thresholds) + (n - 1) * workout.rest + workout.cooldown);
}

/** The step with as many repetitions as fit, or null when not even one does. Used to keep light weeks short. */
export function repsThatFit(workout, stepIndex, minutes, thresholds) {
  const step = workout.steps[stepIndex];
  if (!step) return null;
  for (let n = step.reps; n >= 1; n--) if (coreMinutes(workout, step, thresholds, n) <= minutes) return n;
  return null;
}

const clock = (sec) => { const s = Math.round(sec); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** "95–105% FTP (209–231 W)": the intensity, with the athlete's own numbers when they are known. */
export function targetText(target, thresholds = {}) {
  const { kind, low, high } = target;
  const range = low === high ? `${low}` : `${low}–${high}`;
  // A higher share of threshold speed is fewer seconds, so the order turns round.
  const paces = (sec) => `${clock((sec * 100) / high)}–${clock((sec * 100) / low)}`;
  if (kind === 'effort') return `effort ${range} of 10`;
  if (kind === 'ftp') {
    const ftp = num(thresholds.ftpW, 50, 600);
    return `${range}% FTP${ftp ? ` (${Math.round(ftp * low / 100)}–${Math.round(ftp * high / 100)} W)` : ''}`;
  }
  if (kind === 'pace') {
    const sec = num(thresholds.runSecPerKm, 120, 720);
    return `${range}% threshold pace${sec ? ` (${paces(sec)} /km)` : ''}`;
  }
  const sec = num(thresholds.swimSecPer100, 50, 300);
  return `${range}% swim pace${sec ? ` (${paces(sec)} /100 m)` : ''}`;
}

const restText = (min) => (min < 1 ? `${Math.round(min * 12) * 5} s` : `${min} min`);

/** The one-line description on a card, worked out whenever it is drawn. */
export function describeSession(session, library, thresholds) {
  const workout = library.find((x) => x.id === session.workoutId);
  if (!workout) return session.note ?? '';
  const target = targetText(workout.target, thresholds);
  const distance = session.meters ? `${session.meters.toLocaleString('en-GB')} m` : '';
  const step = workout.steps[session.step];
  if (!step) return [distance, workout.target.kind === 'effort' ? target : `steady at ${target}`].filter(Boolean).join(', ').replace(/^[a-z]/, (c) => c.toUpperCase());
  const n = session.reps ?? step.reps;
  const size = step.meters ? `${step.meters} m` : `${step.min} min`;
  const rest = workout.rest && n > 1 ? `, ${restText(workout.rest)} easy between` : '';
  return `${distance ? `${distance} with ` : ''}${n} × ${size} at ${target}${rest}`;
}
