/* Undo and redo over whole seasons. Seasons are never edited in place, so the
   previous object is the undo. The newest 30 steps are kept. */

export const UNDO_STEPS = 30;
export const emptyHistory = () => ({ past: [], future: [] });

/** Remember `before`, the season as it was. A new change ends any redo. */
export const remember = (history, before, label) => ({ past: [...history.past, { season: before, label }].slice(-UNDO_STEPS), future: [] });

const step = (from, to) => (history, current) => {
  const last = history[from].at(-1);
  if (!last) return null;
  return {
    season: last.season,
    label: last.label,
    history: { ...history, [from]: history[from].slice(0, -1), [to]: [...history[to], { season: current, label: last.label }] },
  };
};

/** `{ season, label, history }`, or null when there is nothing to go back to. */
export const undo = step('past', 'future');
export const redo = step('future', 'past');
