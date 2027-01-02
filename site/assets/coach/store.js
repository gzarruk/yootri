/* The season record and every change that can be made to it. Each change takes a
   season and returns a new one; nothing edits a season in place, which is what
   makes undo a matter of keeping the previous object. */

import { addDays, mondayOf, parseISO, toISO } from './dates.js';
import { DEFAULT_TEMPLATE, DISCIPLINES, ROLES, normalizeTemplate } from './template.js';
import { STARTER_LIBRARY, normalizeLibrary } from './library.js';
import { BLOCK_WEEKS, layWeeks, normalizeWeeks, relayWeeks } from './periods.js';
import { normalizeRules } from './volume.js';
import { mainRace, normalizeEvents, raceProblem } from './races.js';
import { defined, insertSessions, planSeason, raceClash, rebuildSessions, sortSessions } from './build.js';

export const SCHEMA = 4;

const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const num = (v, lo, hi) => (Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
/* A season names the same few hundred dates over and over, so each is checked once. */
const known = new Set();
function realDate(iso) {
  if (known.has(iso)) return true;
  if (typeof iso !== 'string' || toISO(parseISO(iso)) !== iso) return false;
  if (known.size > 5000) known.clear();
  known.add(iso);
  return true;
}
const must = (ok, message) => { if (!ok) throw new Error(message); };

function normalizeSession(s) {
  if (!s || typeof s.id !== 'string' || !s.id || !realDate(s.date) || !DISCIPLINES.includes(s.disc) || !num(s.minutes, 1, 1200)) return null;
  return defined({
    id: s.id, date: s.date, slotId: text(s.slotId, 40) || undefined, disc: s.disc, role: ROLES.includes(s.role) ? s.role : 'easy',
    name: text(s.name, 80) || s.disc, minutes: Math.round(s.minutes), meters: num(s.meters, 25, 20000),
    workoutId: text(s.workoutId, 60) || undefined, step: num(s.step, 0, 100), reps: num(s.reps, 1, 100),
    note: text(s.note, 1000) || undefined, done: s.done === true,
  });
}

function normalizeSessions(raw) {
  const seen = new Set();
  return sortSessions((Array.isArray(raw) ? raw : []).flatMap((x) => {
    const s = normalizeSession(x);
    if (!s || seen.has(s.id)) return [];
    seen.add(s.id);
    return [s];
  }));
}

export const normalizeThresholds = (t) => defined({
  ftpW: num(t?.ftpW, 50, 600), swimSecPer100: num(t?.swimSecPer100, 50, 300), runSecPerKm: num(t?.runSecPerKm, 120, 720),
});

/**
 * A stored season, cleaned, or null when it is not one. Total, and an allowlist:
 * it reads browser storage, the cloud copy and files somebody may have edited,
 * and a field it does not name does not survive.
 */
export function loadSeason(raw) {
  if (!raw || typeof raw !== 'object' || raw.schema !== SCHEMA || !realDate(raw.start)) return null;
  const start = mondayOf(raw.start);
  const events = normalizeEvents(raw.events);
  const blockWeeks = BLOCK_WEEKS.includes(raw.blockWeeks) ? raw.blockWeeks : 3;
  const weeks = normalizeWeeks(raw.weeks);
  return {
    schema: SCHEMA,
    id: text(raw.id, 60) || 'season',
    name: text(raw.name, 80) || 'My season',
    start,
    blockWeeks,
    template: normalizeTemplate(raw.template),
    library: normalizeLibrary(raw.library),
    weeks: weeks.length ? weeks : layWeeks({ start, raceDate: mainRace(events)?.date, blockWeeks }),
    events,
    thresholds: normalizeThresholds(raw.thresholds),
    rules: normalizeRules(raw.rules),
    restrictions: text(raw.restrictions, 4000),
    guidelines: text(raw.guidelines, 8000),
    sessions: normalizeSessions(raw.sessions),
    draft: raw.draft && typeof raw.draft === 'object'
      ? { sessions: normalizeSessions(raw.draft.sessions), filled: (Array.isArray(raw.draft.filled) ? raw.draft.filled : []).filter((x) => typeof x === 'string') }
      : null,
    rev: Number.isInteger(raw.rev) && raw.rev >= 0 ? raw.rev : 0,
    updatedAt: num(raw.updatedAt, 0, Number.MAX_SAFE_INTEGER) ?? 0,
  };
}

/** A new season, filled with the template from `today` on. `race` is `{ type, date, expectedMinutes?, name? }`. */
export function newSeason({ today, race = null, template = DEFAULT_TEMPLATE, library = STARTER_LIBRARY, blockWeeks = 3, ...rest }) {
  if (race) {
    const problem = raceProblem({ ...race, main: true });
    must(!problem, problem);
    must(race.date >= today, 'The main race must be in the future.');
  }
  const season = loadSeason({
    ...rest, schema: SCHEMA, start: mondayOf(today), template, library, blockWeeks,
    events: race ? [{ id: 'main', ...race, main: true }] : [], weeks: [], sessions: [],
  });
  return { ...season, sessions: planSeason(season).sessions.filter((s) => s.date >= today) };
}

/* ---- settings: each one rebuilds only what it changed -------------------- */

function withSettings(season, patch, today) {
  const after = loadSeason({ ...season, ...patch });
  // A draft was made for the old settings, so it is dropped rather than applied to the new ones.
  return { ...after, sessions: rebuildSessions(season, after, today), draft: null };
}

const relaid = (season, patch, today) => {
  const next = { ...season, ...patch };
  return relayWeeks(season.weeks, { start: next.start, blockWeeks: next.blockWeeks, raceDate: mainRace(normalizeEvents(next.events))?.date, today });
};

function setEvents(season, events, today) {
  const a = mainRace(season.events);
  const b = mainRace(normalizeEvents(events));
  // Only the main race's date shapes the weeks. Nothing else about a race moves a period.
  const weeks = a?.date === b?.date ? season.weeks : relaid(season, { events }, today);
  return withSettings(season, { events, weeks }, today);
}

export function addEvent(season, event, today) {
  const problem = raceProblem(event);
  must(!problem, problem);
  must(!season.events.some((e) => e.id === event.id), 'That race is already on the calendar.');
  must(!event.main || event.date >= today, 'The main race must be in the future.');
  const others = event.main ? season.events.map((e) => ({ ...e, main: false })) : season.events;
  return setEvents(season, [...others, event], today);
}

export function updateEvent(season, id, patch, today) {
  const event = season.events.find((e) => e.id === id);
  must(event, 'There is no such race.');
  const next = { ...event, ...patch, id };
  const problem = raceProblem(next);
  must(!problem, problem);
  return setEvents(season, season.events.map((e) => (e.id === id ? next : next.main ? { ...e, main: false } : e)), today);
}

export function removeEvent(season, id, today) {
  must(season.events.some((e) => e.id === id), 'There is no such race.');
  return setEvents(season, season.events.filter((e) => e.id !== id), today);
}

export function setBlockWeeks(season, blockWeeks, today) {
  must(BLOCK_WEEKS.includes(blockWeeks), 'A block is 3 or 4 weeks.');
  return withSettings(season, { blockWeeks, weeks: relaid(season, { blockWeeks }, today) }, today);
}

export function setWeek(season, monday, { period, rest }, today) {
  const week = season.weeks.find((w) => w.monday === monday);
  must(week, 'There is no such week in the season.');
  must(monday >= mondayOf(today), 'That week has passed.');
  const next = { monday, period: period ?? week.period, rest: rest ?? week.rest };
  return withSettings(season, { weeks: season.weeks.map((w) => (w === week ? next : w)) }, today);
}

/** Template, library, thresholds, rules, restrictions or guidelines, from the Setup page. */
export function updateSettings(season, patch, today) {
  const allowed = ['name', 'template', 'library', 'thresholds', 'rules', 'restrictions', 'guidelines'];
  return withSettings(season, Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k))), today);
}

/* ---- single sessions ----------------------------------------------------- */

const withSession = (season, id, change) => {
  must(season.sessions.some((s) => s.id === id), 'There is no such session.');
  return { ...season, sessions: normalizeSessions(season.sessions.flatMap((s) => (s.id === id ? change(s) : [s]))) };
};

/** `order` is the place on the new day, for a drop between two cards. */
export function moveSession(season, id, date, { order = Infinity } = {}) {
  must(realDate(date), 'That is not a date.');
  const moving = season.sessions.find((s) => s.id === id);
  must(moving, 'There is no such session.');
  must(!season.events.some((e) => e.date === date), 'That is a race day, so nothing else is planned on it.');
  const rest = season.sessions.filter((s) => s.id !== id);
  const day = rest.filter((s) => s.date === date);
  day.splice(Math.min(order, day.length), 0, { ...moving, date });
  return { ...season, sessions: sortSessions([...rest.filter((s) => s.date !== date), ...day]) };
}

export const removeSession = (season, id) => withSession(season, id, () => []);
export const updateSession = (season, id, patch) => withSession(season, id, (s) => [{ ...s, ...patch, id: s.id }]);
export const toggleDone = (season, id) => withSession(season, id, (s) => [{ ...s, done: !s.done }]);

export function addSession(season, session) {
  const clean = normalizeSession({ ...session, done: false });
  must(clean, 'A session needs a day, a discipline and a length.');
  must(!season.sessions.some((s) => s.id === clean.id), 'That session already exists.');
  must(!season.events.some((e) => e.date === clean.date), 'That is a race day, so nothing else is planned on it.');
  return { ...season, sessions: sortSessions([...season.sessions, clean]) };
}

/** Put one week back to what the template gives, from today on. Done sessions stay. */
export function resetWeek(season, monday, today) {
  const end = toISO(addDays(parseISO(monday), 6));
  const inWeek = (s) => s.date >= monday && s.date <= end;
  const keep = season.sessions.filter((s) => s.done || s.date < today || (!inWeek(s) && !s.id.startsWith(`${monday}:`)));
  const kept = new Set(keep.map((s) => s.id));
  const fresh = planSeason(season).sessions.filter((s) => s.id.startsWith(`${monday}:`) && s.date >= today && !kept.has(s.id));
  return { ...season, sessions: insertSessions(keep, fresh, season.template) };
}

/* ---- a season Claude is filling in --------------------------------------- */

export const startDraft = (season, today) => ({
  ...season, draft: { sessions: planSeason(season).sessions.filter((s) => s.date >= today), filled: [] },
});

export const discardDraft = (season) => ({ ...season, draft: null });

/** The draft becomes the season from today on. What is past or done stays as it was. */
export function applyDraft(season, today) {
  must(season.draft, 'There is no draft season to apply.');
  const settled = season.sessions.filter((s) => s.date < today || s.done);
  const ids = new Set(settled.map((s) => s.id));
  const fresh = season.draft.sessions.filter((s) => s.date >= today && !ids.has(s.id) && !raceClash(season.events, s.date, s.role));
  return { ...season, sessions: sortSessions([...settled, ...fresh]), draft: null };
}
