/* The calendar: one month, with every session's workout and length, and the races. */

import { h, icon } from './dom.js';
import { ICONS, raceText, sayDay, sayMinutes, sayMonth, seasonWeeks, sessionsOn, shortWorkout } from './view.js';
import { DAYS } from '../coach/template.js';
import { addMonths, monthGrid } from '../coach/calendar.js';
import { describeSession } from '../coach/library.js';

const chip = (s, season, acts) => h('button', {
  type: 'button', class: `chip ${s.disc}${s.done ? ' done' : ''}`, 'data-drag': s.id, 'data-key': `open-${s.id}`,
  title: describeSession(s, season.library, season.thresholds) || null, onclick: () => acts.openSession(s.id),
}, icon(s.done ? 'check' : ICONS[s.disc]), h('span', {}, shortWorkout(s, season.library), ', ', h('span', { class: 'num' }, sayMinutes(s.minutes)), s.done ? h('span', { class: 'soft' }, ', done') : null));

export function calendarPage(season, month, today, acts) {
  const grid = monthGrid(month, { startISO: season.start, weeks: season.weeks.length });
  const weeks = new Map(seasonWeeks(season).map((w) => [w.monday, w]));
  const go = (n, name, label) => h('button', { type: 'button', class: 'btn btn-secondary btn-icon', 'data-key': name, 'aria-label': label, onclick: () => acts.goMonth(addMonths(month, n)) }, icon(name));
  const day = (d) => {
    const races = season.events.filter((e) => e.date === d.iso);
    const name = `${d.day} ${sayDay(d.iso)}`;
    return h('section', {
      class: `cal-day${d.inMonth ? '' : ' other'}${d.inPlan ? '' : ' off'}${d.iso === today ? ' today' : ''}`, 'data-date': d.iso, 'aria-label': name,
    },
    h('div', { class: 'cal-n num' }, h('span', { class: d.inMonth ? null : 'soft' }, h('span', { class: 'dow' }, `${d.day} `), d.inMonth ? Number(d.iso.slice(8)) : sayDay(d.iso)),
      d.inPlan && !races.length ? h('button', { type: 'button', class: 'add', 'data-key': `add-${d.iso}`, 'aria-label': `Add a session on ${name}`, onclick: () => acts.addSession(d.iso) }, '+') : null),
    races.map((e) => h('button', { type: 'button', class: 'chip race', 'data-key': `race-${e.id}`, onclick: () => acts.openRace(e.id) }, icon(e.main ? 'flag-checkered' : 'flag'), h('span', {}, raceText(e)))),
    sessionsOn(season.sessions, d.iso).map((s) => chip(s, season, acts)));
  };
  return [
    h('div', { class: 'head' }, h('h1', {}, sayMonth(month)),
      h('div', { class: 'step' }, go(-1, 'left', 'Previous month'),
        month !== today.slice(0, 7) ? h('button', { type: 'button', class: 'btn btn-secondary', 'data-key': 'this-month', onclick: () => acts.goMonth(today.slice(0, 7)) }, 'This month') : null,
        go(1, 'right', 'Next month'))),
    h('div', { class: 'cal' },
      h('div', { class: 'cal-row cal-head' }, h('span'), DAYS.map((d) => h('span', { class: 'cal-dow soft' }, d))),
      grid.rows.map((row) => {
        const w = weeks.get(row.mondayISO);
        return h('div', { class: 'cal-row' },
          w ? h('button', { type: 'button', class: `cal-wk ${w.period}`, 'data-key': `wk-${w.monday}`, 'aria-label': `Open week ${w.number}: ${w.label}`, onclick: () => acts.goWeek(w.monday) },
            h('span', {}, `Week ${w.number}`), h('span', { class: 'soft' }, w.label), h('span', { class: 'num soft' }, sayMinutes(w.minutes))) : h('span'),
          row.days.map(day));
      })),
  ];
}
