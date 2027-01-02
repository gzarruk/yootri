/* The first screen: which 70.3 or IRONMAN the season is for. */

import { field, h } from './dom.js';
import { readHours } from './view.js';
import { raceLabel } from '../coach/races.js';

export function startPage(today, broken, acts) {
  const option = (type, about, checked) => {
    const input = h('input', { type: 'radio', name: 'type', value: type });
    input.checked = checked;
    return h('label', {}, input, raceLabel(type), h('small', { class: 'soft' }, about));
  };
  const date = h('input', { class: 'input', type: 'date', min: today, required: true });
  const time = h('input', { class: 'input num', placeholder: '5:30' });
  const name = h('input', { class: 'input', maxlength: 80, placeholder: 'Optional' });
  const err = h('p', { class: 'err', role: 'alert' });
  const form = h('form', {
    class: 'form', novalidate: true, onsubmit: (e) => {
      e.preventDefault();
      try {
        const expectedMinutes = time.value.trim() ? readHours(time.value) : undefined;
        if (expectedMinutes === null) throw new Error('Write the expected time as hours and minutes, for example 5:30.');
        const type = new FormData(form).get('type');
        acts.start({ type, date: date.value, name: name.value.trim() || raceLabel(type), expectedMinutes });
      } catch (x) { err.textContent = x.message; }
    },
  },
  h('fieldset', { class: 'choice', 'aria-label': 'Race' },
    option('70.3', 'Long ride up to 3 h 30, long run up to 2 h', true), option('ironman', 'Long ride up to 6 h, long run up to 3 h', false)),
  h('div', { class: 'pair' }, field('Race date', date), field('Expected time (hours:minutes)', time)),
  h('p', { class: 'note soft' }, 'For a 70.3, your expected time also sets one ride of that length near the end of build.'),
  field('Race name', name), err,
  h('div', { class: 'form-f' }, h('button', { type: 'submit', class: 'btn btn-primary' }, 'Create my season')));
  return h('div', { class: 'start' },
    h('h1', {}, 'Which race are you training for?'),
    h('p', { class: 'soft' }, 'yootri plans one 70.3 or IRONMAN season from the same training week, repeated and sized up to race day.'),
    broken ? h('p', { class: 'form err', role: 'alert' }, 'The season saved in this browser could not be read. Creating a new one replaces it.') : null,
    form);
}
