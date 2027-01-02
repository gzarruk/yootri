/* The app: which screen is showing, and what each action does to the season. */

import { h, icon } from './dom.js';
import { nearestWeek, raceText, sayDay, todayISO } from './view.js';
import * as state from './state.js';
import { weekPage } from './week.js';
import { calendarPage } from './calendar.js';
import { startPage } from './start.js';
import { newSessionDialog, raceDialog, sessionDialog } from './dialogs.js';
import { enableDrag } from './drag.js';
import * as store from '../coach/store.js';
import { swimMeters } from '../coach/volume.js';
import { swimPace } from '../coach/library.js';
import { mondayOf } from '../coach/dates.js';

const $ = (id) => document.getElementById(id);
const main = $('main');
const { broken } = state.load();
let today = todayISO();

/* ---- where we are: #/week/2027-01-04 or #/calendar/2027-01 ---- */

function route() {
  const [, page, at] = location.hash.split('/');
  const season = state.getSeason();
  if (page === 'calendar') return { page, month: /^\d{4}-(0[1-9]|1[0-2])$/.test(at ?? '') ? at : today.slice(0, 7) };
  return { page: 'week', monday: nearestWeek(season, mondayOf(at) ?? today) };
}
const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

/* ---- messages ---- */

let toastTimer = null;
function say(text, { undo = false } = {}) {
  clearTimeout(toastTimer);
  $('toast').replaceChildren(h('span', {}, text), ...(undo ? [h('button', { type: 'button', class: 'btn btn-ghost', onclick: back }, 'Undo')] : []));
  toastTimer = setTimeout(() => $('toast').replaceChildren(), undo ? 8000 : 5000);
}

/* A change with its own message. A refusal becomes the message and changes nothing. */
function change(fn, label) {
  try { state.commit(fn, label); say(label, { undo: true }); return true; } catch (e) { say(e.message); return false; }
}
function back() { const label = state.undoLast(); if (label) say(`Undone: ${label}`); }
function forward() { const label = state.redoLast(); if (label) say(`Redone: ${label}`); }

const nameOf = (id) => state.getSeason().sessions.find((s) => s.id === id)?.name ?? 'Session';
/* From a window, a refusal is thrown back so the window can show it. */
const commit = (fn, label) => { state.commit(fn, label); say(label, { undo: true }); };
const withDistance = (s) => (s.disc === 'Swim' ? { ...s, meters: swimMeters(s.minutes, swimPace(state.getSeason().thresholds)) } : s);
const checkMinutes = (m) => { if (!Number.isInteger(m) || m < 5 || m > 600) throw new Error('The length must be 5 to 600 minutes.'); };
const workoutName = (id, fallback) => state.getSeason().library.find((w) => w.id === id)?.name ?? fallback;

const acts = {
  goWeek: (monday) => go(`#/week/${monday}`),
  goMonth: (month) => go(`#/calendar/${month}`),
  start(race) {
    state.begin(store.newSeason({ today, race }));
    go('#/week');
  },
  toggleDone: (id) => change((s) => store.toggleDone(s, id), `${nameOf(id)} ${state.getSeason().sessions.find((s) => s.id === id)?.done ? 'not done' : 'done'}`),
  openSession: (id) => { const season = state.getSeason(); const s = season.sessions.find((x) => x.id === id); if (s) sessionDialog(season, s, acts); },
  addSession: (date) => newSessionDialog(state.getSeason(), date, acts),
  saveSession(before, patch, date) {
    checkMinutes(patch.minutes);
    const fields = ['minutes', 'workoutId', 'step', 'note'].filter((k) => patch[k] !== before[k]);
    const moved = date !== before.date;
    if (!fields.length && !moved) return;
    const change = Object.fromEntries(fields.map((k) => [k, patch[k]]));
    if (fields.includes('workoutId')) change.name = workoutName(patch.workoutId, before.name);
    // A trimmed number of repetitions belonged to the old step.
    if (fields.includes('workoutId') || fields.includes('step')) change.reps = undefined;
    if (fields.includes('minutes') && before.disc === 'Swim') change.meters = withDistance({ ...before, ...change }).meters;
    commit((s) => {
      const edited = fields.length ? store.updateSession(s, before.id, change) : s;
      return moved ? store.moveSession(edited, before.id, date) : edited;
    }, moved ? `${before.name} moved to ${sayDay(date)}` : `${before.name} changed`);
  },
  saveNewSession(s) {
    checkMinutes(s.minutes);
    const name = workoutName(s.workoutId, s.disc);
    commit((x) => store.addSession(x, withDistance({ ...s, id: `own-${crypto.randomUUID()}`, role: 'optional', name })), `${name} added`);
  },
  removeSession: (id) => { const name = nameOf(id); commit((s) => store.removeSession(s, id), `${name} deleted`); },
  openRace: (id) => { const e = state.getSeason().events.find((x) => x.id === id); if (e) raceDialog(e, today, acts); },
  saveRace(id, race) {
    if (id) commit((s) => store.updateEvent(s, id, race, today), `${raceText(race)} changed`);
    else commit((s) => store.addEvent(s, { ...race, id: crypto.randomUUID() }, today), `${raceText(race)} added`);
  },
  removeRace: (id) => { const e = state.getSeason().events.find((x) => x.id === id); commit((s) => store.removeEvent(s, id, today), `${raceText(e)} deleted`); },
};

/* ---- drawing ---- */

function topBar(page) {
  const season = state.getSeason();
  const tab = (to, name, label) => h('a', { class: 'tab', href: `#/${to}`, 'aria-current': page === to ? 'page' : null }, icon(name), label);
  const light = document.documentElement.dataset.theme === 'light';
  const button = (key, name, label, onclick, disabled) => h('button', { type: 'button', class: 'btn btn-ghost btn-icon', 'data-key': key, 'aria-label': label, title: label, disabled, onclick }, icon(name));
  $('top').replaceChildren(
    h('a', { class: 'brand', href: '#/week', 'aria-label': 'yootri' }, h('img', { src: 'assets/favicon.svg', width: 28, height: 28, alt: '' }), h('span', {}, 'yootri')),
    ...(season ? [h('nav', { class: 'tabs', 'aria-label': 'Screens' }, tab('week', 'calendar', 'Week'), tab('calendar', 'month', 'Calendar'))] : []),
    h('div', { class: 'acts' },
      season ? [
        h('button', { type: 'button', class: 'btn btn-secondary', 'data-key': 'add-race', onclick: () => raceDialog(null, today, acts) }, icon('flag'), 'Add race'),
        button('undo', 'undo', 'Undo', back, !state.canUndo()), button('redo', 'redo', 'Redo', forward, !state.canRedo()),
      ] : null,
      button('theme', light ? 'moon' : 'sun', light ? 'Dark theme' : 'Light theme', () => {
        const next = light ? 'dark' : 'light';
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem('yootri_theme', next); } catch { /* the choice lasts for this visit */ }
        paintBar();
        render();
      })));
}
const paintBar = () => document.querySelector('meta[name="theme-color"]').setAttribute('content', document.documentElement.dataset.theme === 'light' ? '#f5f6fa' : '#161826');

function render() {
  const key = document.activeElement?.dataset?.key;
  const season = state.getSeason();
  const r = season ? route() : { page: 'start' };
  topBar(r.page);
  const body = r.page === 'start' ? startPage(today, broken, acts)
    : r.page === 'calendar' ? calendarPage(season, r.month, today, acts) : weekPage(season, r.monday, today, acts);
  main.replaceChildren(...[body].flat(Infinity).filter(Boolean));
  // The page is drawn afresh, so put the keyboard back where it was.
  if (key) document.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

state.onChange(({ saved }) => {
  render();
  if (!saved) setTimeout(() => say('This browser could not save the change. It will be lost when you close the page.'));
});
enableDrag(main, {
  canDrop: (date) => !state.getSeason().events.some((e) => e.date === date),
  onDrop(id, date, order) {
    const season = state.getSeason();
    const s = season.sessions.find((x) => x.id === id);
    if (!s) return;
    const day = season.sessions.filter((x) => x.date === date);
    if (s.date === date && day.indexOf(s) === order) return;
    change((x) => store.moveSession(x, id, date, { order }), s.date === date ? `${s.name} reordered` : `${s.name} moved to ${sayDay(date)}`);
  },
});
window.addEventListener('hashchange', () => { render(); window.scrollTo({ top: 0, behavior: 'instant' }); });
window.addEventListener('storage', (e) => { if (e.key === state.KEY && e.newValue) state.adoptFromOtherTab(e.newValue); });
window.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 'z' || document.querySelector('dialog[open]') || e.target.closest?.('input, textarea, select')) return;
  e.preventDefault();
  if (e.shiftKey) forward(); else back();
});
// A page left open overnight still marks the right day.
document.addEventListener('visibilitychange', () => { if (!document.hidden && today !== todayISO()) { today = todayISO(); render(); } });
paintBar();
render();
