/* The season on this device, and the one way to change it. Every change goes
   through `commit`, which remembers the season before it for Undo. */

import { loadSeason } from '../coach/store.js';
import { emptyHistory, redo, remember, undo } from '../coach/undo.js';

export const KEY = 'yootri_basic_v1';
const listeners = new Set();
let season = null;
let history = emptyHistory();

export const getSeason = () => season;
export const canUndo = () => history.past.length > 0;
export const canRedo = () => history.future.length > 0;
export const onChange = (fn) => listeners.add(fn);

function set(next) {
  season = next;
  let saved = true;
  try { localStorage.setItem(KEY, JSON.stringify(season)); } catch { saved = false; }
  for (const fn of listeners) fn({ saved });
}

/** Read what is stored. `{ broken: true }` when something is there that cannot be read: it is left alone. */
export function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch { return { broken: false }; }
  if (raw === null) { season = null; return { broken: false }; }
  try { season = loadSeason(JSON.parse(raw)); } catch { season = null; }
  return { broken: !season };
}

export const begin = (next) => { history = emptyHistory(); set({ ...next, updatedAt: Date.now() }); };

/** Apply `change(season)`. Throws whatever the change throws, with nothing saved. */
export function commit(change, label) {
  const next = change(season);
  history = remember(history, season, label);
  set({ ...next, updatedAt: Date.now() });
}

function travel(step) {
  const r = step(history, season);
  if (!r) return null;
  history = r.history;
  set({ ...r.season, updatedAt: Date.now() });
  return r.label;
}
export const undoLast = () => travel(undo);
export const redoLast = () => travel(redo);

/** Another tab saved the season: show its version. This tab's undo no longer fits it. */
export function adoptFromOtherTab(text) {
  let next = null;
  try { next = loadSeason(JSON.parse(text)); } catch { return; }
  if (!next) return;
  season = next;
  history = emptyHistory();
  for (const fn of listeners) fn({ saved: true });
}
