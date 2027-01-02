/* Periods, counted back from the main race, which is a 70.3 or an IRONMAN.

   Base and build are made of blocks of three or four weeks whose last week is a
   rest week. Peak and taper have none: their volume is already falling. */

import { addDays, mondayOf, parseISO, toISO, weeksUntil } from './dates.js';
import { PERIODS } from './template.js';

export const BLOCK_WEEKS = [3, 4];
export const PEAK_WEEKS = 2;
export const TAPER_WEEKS = 2;
/** Full build, in blocks, for each block length: nine weeks or eight. */
export const BUILD_BLOCKS = Object.freeze({ 3: 3, 4: 2 });
/** How far the template repeats while no main race is on the calendar. */
export const OPEN_WEEKS = 12;

const week = (period, rest = false) => ({ period, rest });
const block = (period, length) => Array.from({ length }, (_, i) => week(period, i === length - 1));
const times = (n, make) => Array.from({ length: Math.max(0, n) }, make).flat();

/** The periods of `n` weeks ending in race week (or of open training, without a race). */
function shape(n, size, hasRace) {
  const taper = hasRace ? Math.min(TAPER_WEEKS, n) : 0;
  const peak = hasRace ? Math.min(PEAK_WEEKS, n - taper) : 0;
  const rest = n - taper - peak;
  const build = hasRace ? Math.min(BUILD_BLOCKS[size], Math.floor(rest / size)) : 0;
  const base = rest - build * size;
  const over = base % size;
  return [
    // Weeks that do not fill a block go first. One on its own is an easy start, not a rest week.
    ...(over === 1 ? [{ ...week('Base'), start: true }] : block('Base', over)),
    ...times(Math.floor(base / size), () => block('Base', size)),
    ...times(build, () => block('Build', size)),
    ...times(peak, () => [week('Peak')]),
    ...times(taper, () => [week('Taper')]),
  ];
}

/**
 * The season's weeks: `[{ monday, period, rest, start? }]`, from the Monday of
 * `start` to race week.
 */
export function layWeeks({ start, raceDate = null, blockWeeks = 3 }) {
  const size = BLOCK_WEEKS.includes(blockWeeks) ? blockWeeks : 3;
  const first = mondayOf(start);
  if (!first) return [];
  const raced = raceDate && mondayOf(raceDate) >= first;
  const n = raced ? weeksUntil(first, raceDate) : OPEN_WEEKS;
  return shape(n, size, Boolean(raced)).map((w, i) => ({ monday: toISO(addDays(parseISO(first), i * 7)), ...w }));
}

/** Lay the weeks again without touching the current week or any before it. */
export function relayWeeks(weeks, { start, raceDate, blockWeeks, today }) {
  const thisMonday = mondayOf(today);
  const kept = weeks.filter((w) => w.monday <= thisMonday);
  const last = raceDate ? mondayOf(raceDate) : null;
  return [
    ...kept,
    ...layWeeks({ start, raceDate, blockWeeks }).filter((w) => w.monday > thisMonday && !kept.some((k) => k.monday === w.monday)),
  ].filter((w) => !last || w.monday <= last || w.monday <= thisMonday);
}

/** Stored weeks, cleaned. Total. */
export function normalizeWeeks(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).flatMap((w) => {
    if (!w || typeof w.monday !== 'string' || mondayOf(w.monday) !== w.monday || seen.has(w.monday) || !PERIODS.includes(w.period)) return [];
    seen.add(w.monday);
    return [{ monday: w.monday, period: w.period, rest: w.rest === true, ...(w.start === true ? { start: true } : {}) }];
  }).sort((a, b) => (a.monday < b.monday ? -1 : 1));
}
