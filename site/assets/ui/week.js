/* The week: seven days of sessions, the season strip and the week's totals. */

import { h, icon } from './dom.js';
import { ICONS, countdown, plusDays, raceText, sayDay, sayMinutes, seasonWeeks, sessionsIn, sessionsOn, totals } from './view.js';
import { DAYS } from '../coach/template.js';
import { mondayOf } from '../coach/dates.js';
import { describeSession } from '../coach/library.js';
import { easyTime, sum } from '../coach/volume.js';
import { planSeason } from '../coach/build.js';

function sessionCard(s, season, acts) {
  const text = describeSession(s, season.library, season.thresholds);
  return h('article', { class: `card ${s.disc}${s.done ? ' done' : ''}`, 'data-drag': s.id },
    h('div', { class: 'card-top' },
      icon(ICONS[s.disc]),
      h('button', { type: 'button', class: 'card-open', 'data-key': `open-${s.id}`, onclick: () => acts.openSession(s.id) }, s.name),
      h('button', {
        type: 'button', class: 'tick', 'data-key': `tick-${s.id}`, 'aria-pressed': String(s.done), 'aria-label': `${s.name} done`, onclick: () => acts.toggleDone(s.id),
      }, icon(s.done ? 'check-circle' : 'circle'))),
    h('span', { class: 'card-len num' }, sayMinutes(s.minutes)),
    text ? h('p', { class: 'soft' }, text) : null,
    s.note ? h('p', {}, s.note) : null);
}

const raceCard = (e, acts) => h('article', { class: 'card race' },
  h('div', { class: 'card-top' }, icon(e.main ? 'flag-checkered' : 'flag'),
    h('button', { type: 'button', class: 'card-open', 'data-key': `race-${e.id}`, onclick: () => acts.openRace(e.id) }, raceText(e))),
  h('p', { class: 'soft' }, e.main ? 'Main race' : 'Training race', e.expectedMinutes ? `, about ${sayMinutes(e.expectedMinutes)}` : ''));

function dayColumn(date, name, season, today, acts) {
  const sessions = sessionsOn(season.sessions, date);
  const races = season.events.filter((e) => e.date === date);
  const spare = easyTime(name, sessions, season.rules, { race: races.length > 0 });
  return h('section', { class: `day${date === today ? ' today' : date < today ? ' past' : ''}`, 'data-date': date, 'aria-label': `${name} ${sayDay(date)}` },
    h('div', { class: 'day-h' },
      h('h2', {}, name, ' ', h('span', { class: 'soft num' }, sayDay(date))),
      sessions.length ? h('span', { class: 'soft num' }, sayMinutes(sum(sessions))) : null),
    races.map((e) => raceCard(e, acts)),
    sessions.map((s) => sessionCard(s, season, acts)),
    !sessions.length && !races.length ? h('p', { class: 'easy soft' }, 'Rest day') : null,
    spare?.easy ? h('p', { class: 'easy soft' }, `Easy time ${sayMinutes(spare.easy)}: longer cool-down, stretching, light walking`) : null,
    spare?.over ? h('p', { class: 'easy over' }, `${sayMinutes(spare.over)} over your ${sayMinutes(season.rules.window.minutes)}`) : null,
    races.length ? null : h('button', { type: 'button', class: 'add', 'data-key': `add-${date}`, 'aria-label': `Add a session on ${name}`, onclick: () => acts.addSession(date) }, '+ Add session'));
}

export function seasonStrip(weeks, current, acts) {
  const most = Math.max(60, ...weeks.map((w) => w.minutes));
  const periods = [...new Set(weeks.map((w) => w.period))];
  return [
    h('nav', { class: 'season', 'aria-label': 'Weeks of the season' }, weeks.map((w) => h('button', {
      type: 'button', class: `wk ${w.period}${w.kind === 'rest' || w.kind === 'race-taper' ? ' rest' : ''}`, 'data-key': `wk-${w.monday}`,
      'aria-current': w.monday === current ? 'true' : null,
      'aria-label': `Week ${w.number}, ${sayDay(w.monday)}: ${w.label}, ${sayMinutes(w.minutes)}${w.races.map((e) => `, ${raceText(e)}`).join('')}`,
      title: `Week ${w.number}, ${sayDay(w.monday)}\n${w.label}, ${sayMinutes(w.minutes)}${w.races.map((e) => `\n${raceText(e)}`).join('')}`,
      onclick: () => acts.goWeek(w.monday),
    }, w.races.length ? icon(w.races.some((e) => e.main) ? 'flag-checkered' : 'flag') : null,
    h('span', { style: { height: `${Math.round((w.minutes / most) * 76)}%` } })))),
    h('div', { class: 'key soft' }, periods.map((p) => h('span', { class: p }, h('i'), p)), h('span', {}, 'Bar height is training time; paler bars are lighter weeks.')),
  ];
}

export function weekPage(season, monday, today, acts) {
  const weeks = seasonWeeks(season);
  const i = weeks.findIndex((w) => w.monday === monday);
  const week = weeks[i];
  const sessions = sessionsIn(season.sessions, monday);
  const notes = planSeason(season).notes.filter((n) => mondayOf(n.date) === monday);
  const nav = (to, name, label) => h('button', {
    type: 'button', class: 'btn btn-secondary btn-icon', 'data-key': name, 'aria-label': label, disabled: !to, onclick: () => acts.goWeek(to.monday),
  }, icon(name));
  const thisWeek = mondayOf(today);
  const left = monday === thisWeek ? countdown(season, today) : '';
  return [
    h('div', { class: 'head' },
      h('div', {},
        h('h1', {}, `${sayDay(monday)} – ${sayDay(plusDays(monday, 6))}`),
        h('p', { class: 'soft' }, `Week ${week.number} of ${weeks.length}. ${week.label}.${left ? ` ${left}.` : ''}`)),
      h('div', { class: 'step' },
        nav(weeks[i - 1], 'left', 'Previous week'),
        monday !== thisWeek && weeks.some((w) => w.monday === thisWeek)
          ? h('button', { type: 'button', class: 'btn btn-secondary', 'data-key': 'this-week', onclick: () => acts.goWeek(thisWeek) }, 'This week') : null,
        nav(weeks[i + 1], 'right', 'Next week'))),
    seasonStrip(weeks, monday, acts),
    h('div', { class: 'totals num' },
      h('b', {}, `${sayMinutes(sum(sessions))} planned`),
      totals(sessions).map((t) => h('span', { class: t.disc }, icon(ICONS[t.disc]), `${t.disc} ${sayMinutes(t.minutes)}`)),
      sessions.some((s) => s.done) ? h('span', {}, `${sayMinutes(sum(sessions.filter((s) => s.done)))} done`) : null),
    notes.length ? h('ul', { class: 'hints soft' }, notes.map((n) => h('li', {}, `${sayDay(n.date)}: ${n.message}.`))) : null,
    h('div', { class: 'board' }, DAYS.map((name, d) => dayColumn(plusDays(monday, d), name, season, today, acts))),
  ];
}
