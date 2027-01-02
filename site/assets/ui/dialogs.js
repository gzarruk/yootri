/* The windows: one session, a new session, and a race. Each hands its answer to
   `acts`, which applies it; a refusal is shown in the window, in the engine's words. */

import { field, h, icon, select } from './dom.js';
import { raceText, readHours, sayLongDay, sayMinutes, writeHours } from './view.js';
import { DISCIPLINES } from '../coach/template.js';
import { MAIN_TYPES, RACE_TYPES, raceLabel } from '../coach/races.js';
import { describeSession } from '../coach/library.js';

let open = null;
export const closeDialog = () => open?.close();

/** `save` runs on submit and may throw a sentence for the athlete; the window then stays open. */
function show(title, body, { save, saveLabel = 'Save', remove, removeLabel } = {}) {
  closeDialog();
  const err = h('p', { class: 'err', role: 'alert' });
  const attempt = (fn) => { try { err.textContent = ''; fn(); dialog.close(); } catch (e) { err.textContent = e.message; } };
  const form = h('form', { class: 'form', novalidate: true, onsubmit: (e) => { e.preventDefault(); attempt(save); } },
    h('div', { class: 'form-h' }, h('h2', { id: 'dlg-title' }, title),
      h('button', { type: 'button', class: 'btn btn-ghost btn-icon', 'aria-label': 'Close', onclick: () => dialog.close() }, icon('x'))),
    body, err,
    h('div', { class: 'form-f' },
      remove ? h('button', { type: 'button', class: 'btn btn-ghost danger', onclick: () => attempt(remove) }, icon('trash'), removeLabel) : null,
      h('button', { type: 'submit', class: 'btn btn-primary' }, saveLabel)));
  const dialog = h('dialog', { 'aria-labelledby': 'dlg-title' }, form);
  dialog.addEventListener('close', () => { dialog.remove(); if (open === dialog) open = null; });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  document.body.append(dialog);
  open = dialog;
  dialog.showModal();
}

/* The workout, its step and its length, which depend on each other. */
function workoutFields(season, s, getDisc) {
  const minutes = h('input', { class: 'input num', type: 'number', min: 5, max: 600, step: 5, value: s.minutes });
  const workout = select([], '');
  const step = select([], '');
  const about = h('p', { class: 'note soft' });
  const stepField = field('Step', step);
  const fill = (el, options, value) => { el.replaceChildren(...options.map(([v, l]) => h('option', { value: v }, l))); el.value = value ?? options[0]?.[0] ?? ''; };
  const chosen = () => season.library.find((w) => w.id === workout.value);
  const read = () => ({
    minutes: Number(minutes.value), workoutId: chosen()?.id, ...(chosen()?.steps.length ? { step: Number(step.value) } : { step: undefined }),
  });
  const describe = () => { about.textContent = describeSession({ ...s, ...read(), meters: undefined, reps: read().workoutId === s.workoutId && read().step === s.step ? s.reps : undefined }, season.library, season.thresholds); };
  const steps = (value) => {
    const w = chosen();
    fill(step, (w?.steps ?? []).map((x, i) => [String(i), `${i + 1}. ${x.reps} × ${x.meters ? `${x.meters} m` : `${x.min} min`}`]), value);
    stepField.hidden = !w?.steps.length;
    describe();
  };
  const workouts = () => {
    fill(workout, [['', 'No set workout'], ...season.library.filter((w) => w.disc === getDisc()).map((w) => [w.id, w.name])], s.workoutId ?? '');
    steps(s.step === undefined ? undefined : String(s.step));
  };
  workout.addEventListener('change', () => steps());
  step.addEventListener('change', describe);
  minutes.addEventListener('input', describe);
  workouts();
  return { body: [field('Workout', workout), h('div', { class: 'pair' }, field('Minutes', minutes), stepField), about], read, workouts };
}

export function sessionDialog(season, s, acts) {
  const fields = workoutFields(season, s, () => s.disc);
  const date = h('input', { class: 'input', type: 'date', value: s.date, required: true });
  const note = h('textarea', { class: 'input', maxlength: 1000 }, s.note ?? '');
  show(s.name, [
    h('p', { class: 'note soft' }, `${sayLongDay(s.date)}, ${sayMinutes(s.minutes)}`),
    fields.body, field('Move to', date), field('Note', note),
  ], {
    save: () => acts.saveSession(s, { ...fields.read(), note: note.value.trim() || undefined }, date.value),
    remove: () => acts.removeSession(s.id), removeLabel: 'Delete',
  });
}

export function newSessionDialog(season, day, acts) {
  const disc = select(DISCIPLINES.map((d) => [d, d]), 'Bike');
  const fields = workoutFields(season, { minutes: 45 }, () => disc.value);
  disc.addEventListener('change', fields.workouts);
  const date = h('input', { class: 'input', type: 'date', value: day, required: true });
  show('Add a session', [h('div', { class: 'pair' }, field('Discipline', disc), field('Day', date)), fields.body], {
    save: () => acts.saveNewSession({ disc: disc.value, date: date.value, ...fields.read() }), saveLabel: 'Add session',
  });
}

export const TRAINING_RACE = 'Training race: adds a taper week, and your season stays the same.';

export function raceDialog(event, today, acts) {
  const type = select(RACE_TYPES.map((t) => [t, raceLabel(t)]), event?.type ?? 'olympic');
  const name = h('input', { class: 'input', maxlength: 80, value: event && event.name !== raceLabel(event.type) ? event.name : '', placeholder: 'Optional' });
  const date = h('input', { class: 'input', type: 'date', min: event ? null : today, value: event?.date ?? '', required: true });
  const time = h('input', { class: 'input num', inputmode: 'text', placeholder: '5:30', value: writeHours(event?.expectedMinutes) });
  const main = h('input', { type: 'checkbox' });
  main.checked = event?.main === true;
  const mainRow = h('label', { class: 'check' }, main, 'This is my main race');
  const about = h('p', { class: 'note soft' });
  const sync = () => {
    const can = MAIN_TYPES.includes(type.value);
    mainRow.hidden = !can;
    if (!can) main.checked = false;
    about.textContent = main.checked ? 'Main race: your base, build, peak and taper are counted back from it.' : TRAINING_RACE;
  };
  type.addEventListener('change', sync);
  main.addEventListener('change', sync);
  sync();
  show(event ? raceText(event) : 'Add a race', [
    h('div', { class: 'pair' }, field('Race', type), field('Date', date)),
    field('Name', name), field('Expected time (hours:minutes)', time), mainRow, about,
  ], {
    save: () => {
      const expectedMinutes = time.value.trim() ? readHours(time.value) : undefined;
      if (expectedMinutes === null) throw new Error('Write the expected time as hours and minutes, for example 5:30.');
      acts.saveRace(event?.id, { type: type.value, name: name.value.trim() || raceLabel(type.value), date: date.value, main: main.checked, expectedMinutes });
    },
    saveLabel: event ? 'Save' : 'Add race',
    ...(event ? { remove: () => acts.removeRace(event.id), removeLabel: 'Delete race' } : {}),
  });
}
