/* What the screens say, worked out without a browser so it can be tested. */

import { addDays, mondayOf, parseISO, toISO, weeksUntil } from '../coach/dates.js';
import { DAYS } from '../coach/template.js';
import { mainRace, raceLabel } from '../coach/races.js';
import { weekContext } from '../coach/build.js';
import { sum } from '../coach/volume.js';

export const ICONS = { Swim: 'swim', Bike: 'bike', Run: 'run', Strength: 'barbell', Mobility: 'lotus' };
export const plusDays = (iso, n) => toISO(addDays(parseISO(iso), n));

/** Today where the athlete is, which is not always today in UTC. */
export const todayISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function sayMinutes(min) {
  if (min < 60) return `${min} min`;
  return min % 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min / 60} h`;
}

/** "5:30", "5h30", "5 h" or "5" hours -> minutes, or null. */
export function readHours(text) {
  const m = /^\s*(\d{1,2})\s*(?:[:h.]\s*(\d{1,2})?)?\s*(?:min|m)?\s*$/i.exec(text ?? '');
  if (!m || Number(m[2] ?? 0) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2] ?? 0);
}
export const writeHours = (min) => (min ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}` : '');

const fmt = (iso, opts) => parseISO(iso).toLocaleDateString('en-GB', { timeZone: 'UTC', ...opts });
export const sayDay = (iso) => fmt(iso, { day: 'numeric', month: 'short' });
export const sayLongDay = (iso) => fmt(iso, { weekday: 'long', day: 'numeric', month: 'long' });
export const sayMonth = (key) => fmt(`${key}-01`, { month: 'long', year: 'numeric' });

const KINDS = { start: 'easy start', training: 'training week', rest: 'rest week', peak: '', taper: '', 'race-taper': 'taper week for a race' };
export const weekLabel = (w) => [w.period, KINDS[w.kind]].filter(Boolean).join(', ');

export const sessionsOn = (sessions, date) => sessions.filter((s) => s.date === date);
export const sessionsIn = (sessions, monday) => sessions.filter((s) => s.date >= monday && s.date <= plusDays(monday, 6));

/** Every week of the season with its label, hours and races, for the strip and the headings. */
export function seasonWeeks(season) {
  return weekContext(season).map((w, i) => ({
    monday: w.monday, number: i + 1, period: w.period, kind: w.kind, label: weekLabel(w),
    minutes: sum(sessionsIn(season.sessions, w.monday)),
    races: season.events.filter((e) => mondayOf(e.date) === w.monday),
  }));
}

/** Minutes per discipline, in a fixed order, leaving out what the week does not have. */
export function totals(sessions) {
  return Object.keys(ICONS).map((disc) => ({ disc, minutes: sum(sessions.filter((s) => s.disc === disc)) })).filter((t) => t.minutes);
}

/** "19 weeks to Ironman Nice", or nothing once it is over. */
export function countdown(season, today) {
  const main = mainRace(season.events);
  if (!main || main.date < today) return '';
  const weeks = weeksUntil(today, main.date) - 1;
  const when = weeks > 1 ? `${weeks} weeks to` : weeks === 1 ? 'Next week:' : 'This week:';
  return `${when} ${main.name}`;
}

/** The workout in a few words, for a calendar chip: "Threshold 4 × 8 min". */
export function shortWorkout(session, library) {
  const step = library.find((w) => w.id === session.workoutId)?.steps[session.step];
  return step ? `${session.name} ${session.reps ?? step.reps} × ${step.meters ? `${step.meters} m` : `${step.min} min`}` : session.name;
}

export const raceText = (e) => (e.name === raceLabel(e.type) ? e.name : `${e.name} (${raceLabel(e.type)})`);
export const dayLabel = (i) => DAYS[i];

/** The week to open on: this one, or the season's nearest. */
export function nearestWeek(season, iso) {
  const monday = mondayOf(iso);
  const { weeks } = season;
  if (!monday || monday < weeks[0].monday) return weeks[0].monday;
  return monday > weeks.at(-1).monday ? weeks.at(-1).monday : monday;
}
