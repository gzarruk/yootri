/* The season builder: the template week laid over every week, sized by period.

   Everything here is worked out from the season's settings and is deterministic,
   so the page and the Claude connector always agree on what a week may hold.
   Claude chooses workout, step and length inside the ranges this module sets. */

import { addDays, parseISO, toISO, mondayOf } from './dates.js';
import { DAYS } from './template.js';
import { mainRace } from './races.js';
import { coreMinutes, repsThatFit, suits, swimPace } from './library.js';
import { fitWindow, round5, sum, swimMeters, swimMinutes } from './volume.js';

const plus = (iso, n) => toISO(addDays(parseISO(iso), n));
const dayIndex = (iso) => DAYS.indexOf(dayName(iso));
export const dayName = (iso) => DAYS[(parseISO(iso).getUTCDay() + 6) % 7];
export const sessionId = (monday, slotId) => `${monday}:${slotId}`;

const MIN_RACE_RIDE_GAIN = 5;
const EASY_ROLES = ['easy', 'technique', 'optional'];

/** The Monday of the week a training race tapers in. Early in a week there is nothing left to taper, so it is the week before. */
const taperMonday = (date) => (dayIndex(date) <= 2 ? plus(mondayOf(date), -7) : mondayOf(date));

/**
 * What kind of week each one is, and how far the season has climbed by then.
 * `kind`: start, training, rest, peak, taper or race-taper. A training race turns
 * only a training week into a race-taper; every other week keeps its place.
 */
export function weekContext(season) {
  const { weeks, events, rules } = season;
  const main = mainRace(events);
  const limits = main ? rules.limits[main.type] : null;
  const tapers = new Set(events.filter((e) => !e.main).map((e) => taperMonday(e.date)));
  const isLoading = (w) => !w.rest && !w.start && (w.period === 'Base' || w.period === 'Build');
  const loading = weeks.filter(isLoading);

  const expected = main?.expectedMinutes ?? 0;
  const wantsRaceRide = Boolean(limits?.raceRide) && expected >= limits.longRide + MIN_RACE_RIDE_GAIN;
  const lastBuild = loading.findLast((w) => w.period === 'Build');
  const hasRaceRide = wantsRaceRide && Boolean(lastBuild);
  const raceRide = hasRaceRide
    ? loading.findLast((w) => w.monday <= lastBuild.monday && !tapers.has(w.monday))?.monday ?? null
    : null;

  // With a race-duration ride in the last loading week, the ordinary limits are reached the week before it.
  const top = Math.max(1, loading.length - (hasRaceRide ? 2 : 1));
  const climbAt = (k) => (main && loading.length > 1 ? Math.min(1, k / top) : 0);
  const tapered = weeks.filter((w) => w.period === 'Taper');

  let k = -1;
  return weeks.map((w) => {
    if (isLoading(w)) k++;
    const climb = climbAt(Math.max(0, k));
    const base = { ...w, climb, main, limits, raceRide: w.monday === raceRide };
    if (w.rest) return { ...base, kind: 'rest', scale: rules.rest };
    if (w.period === 'Peak') return { ...base, kind: 'peak', scale: rules.peak };
    if (w.period === 'Taper') {
      const fromEnd = tapered.length - 1 - tapered.indexOf(w);
      return { ...base, kind: 'taper', scale: rules.taper[Math.max(0, rules.taper.length - 1 - fromEnd)] };
    }
    if (w.start) return { ...base, climb: 0, kind: 'start', scale: 1 };
    if (tapers.has(w.monday)) return { ...base, kind: 'race-taper', scale: rules.raceTaper };
    return { ...base, kind: 'training', scale: 1 };
  });
}

export const isLight = (kind) => kind === 'rest' || kind === 'peak' || kind === 'taper' || kind === 'race-taper';

/** The longest a slot may ever be: the race's own limit for the long work, else the template's. */
export function slotCap(slot, limits, pace) {
  if (limits && slot.role === 'long' && slot.disc === 'Bike') return limits.longRide;
  if (limits && slot.role === 'long' && slot.disc === 'Run') return limits.longRun;
  if (limits && slot.role === 'endurance' && slot.disc === 'Swim') return swimMinutes(limits.longSwimMeters, pace);
  return slot.max;
}

function slotLength(slot, week, pace) {
  const between = (lo, hi) => (lo + (Math.max(lo, hi) - lo) * week.climb) * week.scale;
  if (slot.disc === 'Swim') {
    const byDistance = week.limits && slot.role === 'endurance';
    const shortest = byDistance ? Math.min(swimMeters(slot.min, pace), week.limits.longSwimMeters) : null;
    const meters = byDistance
      ? Math.round(between(shortest, week.limits.longSwimMeters) / 100) * 100
      : swimMeters(between(slot.min, slot.max), pace);
    return { minutes: swimMinutes(meters, pace), meters };
  }
  const cap = slotCap(slot, week.limits, pace);
  return { minutes: Math.max(5, round5(between(Math.min(slot.min, cap), cap))) };
}

/** Which of the week's slots run, before races are looked at. */
function slotsFor(week, template) {
  let strength = 0;
  return template.filter((slot) => {
    if (slot.periods && !slot.periods.includes(week.period)) return false;
    if (slot.role === 'strength') {
      if (week.kind === 'taper' || week.kind === 'race-taper') return false;
      return ++strength === 1 || !(week.kind === 'rest' || week.kind === 'peak');
    }
    if (week.kind === 'taper' && slot.disc === 'Swim' && slot.role === 'easy') return false;
    return !(week.raceRide && slot.role === 'brick');
  });
}

/** Why a slot's day cannot hold it because of a race, or null. */
export function raceClash(events, date, role) {
  const main = mainRace(events);
  if (main && date > main.date) return 'the season ends with the main race';
  if (events.some((e) => e.date === date)) return 'that is a race day';
  if (events.some((e) => plus(e.date, 1) === date) && !EASY_ROLES.includes(role)) return 'the day after a race is easy or off';
  if (events.some((e) => plus(e.date, -1) === date) && (role === 'long' || role === 'brick')) return 'there is no long session the day before a race';
  return null;
}

/* The step a slot is on. Steps are spread over the loading weeks the workout suits.
   A week tapered for a training race is counted in the spread but does not move
   the step on, so the week after carries on from where it was. */
function pickWorkout(slot, week, context, season, minutes, seen) {
  const workout = season.library.find((w) => suits(w, slot, week.period));
  if (!workout) return {};
  if (!workout.steps.length) return { workoutId: workout.id, name: workout.name };
  const key = `${slot.id} ${workout.id}`;
  if (!seen.has(key)) seen.set(key, context.filter((w) => (w.kind === 'training' || w.kind === 'race-taper') && suits(workout, slot, w.period)));
  const planned = seen.get(key);
  const before = planned.filter((w) => w.kind === 'training' && w.monday < week.monday).length;
  const at = week.kind === 'training' ? before : before - 1;
  let step = planned.length ? Math.floor((Math.max(0, at) * workout.steps.length) / planned.length) : 0;
  step = Math.min(step, workout.steps.length - 1);
  for (let i = step; i >= 0; i--) {
    const reps = repsThatFit(workout, i, minutes, season.thresholds);
    if (reps === null || (!isLight(week.kind) && reps < workout.steps[i].reps)) continue;
    return { workoutId: workout.id, name: workout.name, step: i, ...(reps < workout.steps[i].reps ? { reps } : {}) };
  }
  return { workoutId: workout.id, name: workout.name }; // too short for any step: steady at the same target
}

/**
 * The whole season as the template gives it: `{ sessions, notes }`. Claude's draft
 * starts from this, and without Claude this is the season. `mondays` limits the
 * work to those weeks; what a week holds is the same either way.
 */
export function planSeason(season, { mondays = null } = {}) {
  const seen = new Map();
  const pace = swimPace(season.thresholds);
  const context = weekContext(season);
  const sessions = [];
  const notes = [];
  for (const week of context) {
    if (mondays && !mondays.has(week.monday)) continue;
    const items = slotsFor(week, season.template).flatMap((slot) => {
      const date = plus(week.monday, DAYS.indexOf(slot.day));
      if (raceClash(season.events, date, slot.role)) return [];
      let length = slotLength(slot, week, pace);
      if (week.raceRide && slot.role === 'long' && slot.disc === 'Bike') length = { minutes: round5(week.main.expectedMinutes) };
      if (week.raceRide && slot.role === 'long' && slot.disc === 'Run') length = { minutes: slot.min };
      return [{ id: sessionId(week.monday, slot.id), slot, date, role: slot.role, floor: Math.min(slot.min, length.minutes), ...length }];
    });
    for (const day of DAYS) {
      let today = items.filter((s) => s.slot.day === day);
      if (season.rules.window.days.includes(day) && today.length) {
        const fitted = fitWindow(today, season.rules.window.minutes);
        today = fitted.items;
        if (fitted.note) notes.push({ date: today[0].date, message: fitted.note });
      }
      for (const { slot, id, date, minutes } of today) {
        sessions.push({
          id, date, slotId: slot.id, disc: slot.disc, role: slot.role, name: slot.name, minutes,
          ...(slot.disc === 'Swim' ? { meters: swimMeters(minutes, pace) } : {}),
          ...pickWorkout(slot, week, context, season, minutes, seen),
          done: false,
        });
      }
    }
  }
  return { sessions, notes };
}

export const defined = (o) => {
  for (const k in o) if (o[k] === undefined) delete o[k];
  return o;
};

const FACTS = ['date', 'minutes', 'meters', 'workoutId', 'step', 'reps', 'name'];
const same = (a, b) => FACTS.every((f) => a[f] === b[f]);

/**
 * The sessions after a setting changed (a race, a period, the template...).
 *
 * Only what the change itself moved is rewritten: a session the builder would
 * have made the same way before and after is left exactly as stored, with the
 * workout Claude chose and the day the athlete dragged it to. A session the
 * athlete deleted stays deleted. Nothing before `today`, and nothing done, is touched.
 */
export function rebuildSessions(before, after, today) {
  const index = (list) => new Map(list.map((s) => [s.id, s]));
  const was = index(planSeason(before).sessions);
  const now = index(planSeason(after).sessions);
  const stored = index(before.sessions);
  const periods = new Map(after.weeks.map((w) => [w.monday, w.period]));
  const settled = (s) => s.date < today || s.done;

  const out = [];
  for (const s of before.sessions) {
    const o = was.get(s.id);
    const g = now.get(s.id);
    if (settled(s)) { out.push(s); continue; }
    if (!g) { if (!o) out.push(s); continue; } // the athlete's own extra session stays; a slot that no longer runs goes
    if (o && same(o, g)) { out.push(s); continue; }
    const moved = o && s.date !== o.date;
    const chosen = o && (s.workoutId !== o.workoutId || s.step !== o.step);
    out.push(defined({
      ...g, date: moved ? s.date : g.date, ...(s.note ? { note: s.note } : {}),
      ...(chosen ? keepChoice(s, g, after, periods.get(g.id.slice(0, 10))) : {}),
    }));
  }
  const added = [...now.values()].filter((g) => g.date >= today && !stored.has(g.id) && !was.has(g.id));
  return insertSessions(out.filter((s) => settled(s) || !raceClash(after.events, s.date, s.role)), added, after.template);
}

/** Add planned sessions to a list, each in its template place among that day's sessions. */
export function insertSessions(list, added, template) {
  const place = new Map(template.map((slot, i) => [slot.id, i]));
  const at = (s) => place.get(s.slotId) ?? Infinity;
  const out = [...list];
  for (const g of added) {
    const next = out.findIndex((s) => s.date === g.date && at(s) > at(g));
    out.splice(next < 0 ? out.length : next, 0, g);
  }
  return sortSessions(out);
}

/* Claude's or the athlete's workout, if it still suits the slot at its new length. */
function keepChoice(s, g, season, period) {
  const slot = season.template.find((x) => x.id === g.slotId);
  const workout = season.library.find((w) => w.id === s.workoutId);
  if (!slot || !workout || !suits(workout, slot, period)) return {};
  const choice = { workoutId: workout.id, name: workout.name, step: undefined, reps: undefined };
  const step = workout.steps[s.step];
  if (!step) return choice;
  const reps = repsThatFit(workout, s.step, g.minutes, season.thresholds);
  return reps === null ? choice : { ...choice, step: s.step, reps: reps < step.reps ? reps : undefined };
}

export const sortSessions = (list) => [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

/* ---- Claude's rows ------------------------------------------------------- */

/** The lengths Claude may give a planned session. Shorter within reason; longer only in a loading week. */
export function allowedRange(planned, week, slot, pace) {
  const fixed = week.raceRide && slot.role === 'long';
  if (fixed) return { min: planned.minutes, max: planned.minutes };
  const max = isLight(week.kind) ? planned.minutes : Math.max(planned.minutes, Math.min(slotCap(slot, week.limits, pace), round5(planned.minutes * 1.1)));
  return { min: Math.min(planned.minutes, Math.max(10, round5(planned.minutes * 0.8))), max };
}

/**
 * Put Claude's rows on `sessions`. A row is `{ id, workout, step?, minutes? }` or
 * `{ id, skip: true }`. Steps are 1-based, as people count them. Returns
 * `{ sessions, accepted, rejected: [{ id, reason }] }`; a rejected row changes nothing.
 */
export function applyRows(season, sessions, rows, { today }) {
  const pace = swimPace(season.thresholds);
  const mondays = new Set((Array.isArray(rows) ? rows : []).map((r) => String(r?.id).slice(0, 10)));
  const planned = new Map(planSeason(season, { mondays }).sessions.map((s) => [s.id, s]));
  const weeks = new Map(weekContext(season).map((w) => [w.monday, w]));
  const before = new Map(sessions.map((s) => [s.id, s]));
  const next = new Map(before);
  const rejected = [];
  const accepted = new Set();
  const seen = new Set();

  const problem = (row) => {
    const s = before.get(row?.id);
    const plan = planned.get(row?.id);
    if (!s || !plan) return 'There is no such session in the template week. Use the ids you were given; sessions cannot be invented.';
    if (seen.has(row.id)) return 'This session is in the list twice.';
    if (s.date < today) return 'That day has passed and cannot change.';
    if (s.done) return 'That session is already done.';
    if (row.skip === true) { next.delete(row.id); return null; }

    const slot = season.template.find((x) => x.id === plan.slotId);
    const week = weeks.get(row.id.slice(0, 10));
    const workout = season.library.find((w) => w.id === row.workout);
    if (!workout) return `There is no workout "${row.workout}" in the library.`;
    if (!suits(workout, slot, week.period)) return `${workout.name} does not suit this ${slot.disc} ${slot.role} session in ${week.period}.`;
    const range = allowedRange(plan, week, slot, pace);
    const minutes = row.minutes ?? Math.min(range.max, Math.max(range.min, s.minutes));
    if (!Number.isInteger(minutes) || minutes < range.min || minutes > range.max) return `Its length must be ${range.min} to ${range.max} minutes.`;

    const choice = {};
    if (workout.steps.length) {
      const index = row.step - 1;
      const step = workout.steps[index];
      if (!step) return `${workout.name} has steps 1 to ${workout.steps.length}; say which one.`;
      const reps = repsThatFit(workout, index, minutes, season.thresholds);
      if (reps === null || (reps < step.reps && !isLight(week.kind))) {
        return `Step ${row.step} of ${workout.name} needs ${coreMinutes(workout, step, season.thresholds)} minutes. Use an earlier step or a longer session.`;
      }
      choice.step = index;
      if (reps < step.reps) choice.reps = reps;
    } else if (row.step != null) return `${workout.name} has no steps.`;
    const { step, reps, ...rest } = s;
    next.set(row.id, {
      ...rest, workoutId: workout.id, name: workout.name, minutes, ...(slot.disc === 'Swim' ? { meters: swimMeters(minutes, pace) } : {}), ...choice,
    });
    return null;
  };

  for (const row of Array.isArray(rows) ? rows : []) {
    const reason = problem(row);
    if (reason) rejected.push({ id: row?.id ?? null, reason });
    else accepted.add(row.id);
    if (row?.id) seen.add(row.id);
  }

  // A full day is judged once every row is in, so two rows may trade minutes.
  const { days, minutes: limit } = season.rules.window;
  for (const date of new Set([...accepted].map((id) => before.get(id).date))) {
    if (!days.includes(dayName(date))) continue;
    const total = sum([...next.values()].filter((s) => s.date === date));
    const earlier = sum(sessions.filter((s) => s.date === date));
    if (total <= limit || total <= earlier) continue;
    for (const id of [...accepted].filter((x) => before.get(x).date === date)) {
      next.set(id, before.get(id));
      accepted.delete(id);
      rejected.push({ id, reason: `${dayName(date)} would come to ${total} minutes; the day holds ${limit}.` });
    }
  }
  return { sessions: sortSessions([...next.values()]), accepted: [...accepted], rejected };
}
