import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import * as store from '../../site/assets/coach/store.js';
import { countdown, nearestWeek, readHours, sayMinutes, seasonWeeks, shortWorkout, todayISO, totals, writeHours } from '../../site/assets/ui/view.js';

const SITE = new URL('../../site/', import.meta.url);
const read = (p) => readFileSync(new URL(p, SITE), 'utf8');
const modules = ['coach', 'ui'].flatMap((d) => readdirSync(new URL(`assets/${d}/`, SITE)).map((f) => `assets/${d}/${f}`));
const TODAY = '2027-01-04';
const season = () => store.newSeason({ today: TODAY, race: { type: '70.3', name: 'Aix', date: '2027-05-23', expectedMinutes: 330 } });

test('site: every import names a file and an export that exist', async () => {
  const engine = {};
  for (const m of modules.filter((x) => x.includes('/coach/') || x.endsWith('view.js'))) engine[new URL(m, SITE).href] = Object.keys(await import(new URL(m, SITE)));
  for (const m of modules) {
    for (const [, names, from] of read(m).matchAll(/import\s+(?:\{([^}]*)\}|\* as \w+)\s+from\s+'([^']+)'/g)) {
      const url = new URL(from, new URL(m, SITE));
      assert.ok(existsSync(url), `${m} imports ${from}`);
      for (const n of (names ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
        const has = engine[url.href] ? engine[url.href].includes(n) : new RegExp(`export (?:async )?(?:const|function|class) ${n}\\b`).test(read(m.replace(/[^/]+$/, '') + from));
        assert.ok(has, `${m} imports ${n} from ${from}`);
      }
    }
  }
});

test('site: every file the page and manifest name is there, and every icon is drawn', () => {
  const html = read('index.html');
  for (const [, p] of html.matchAll(/(?:href|src)="((?!https?:)[^"#]+)"/g)) assert.ok(existsSync(new URL(p, SITE)), p);
  for (const i of JSON.parse(read('manifest.webmanifest')).icons) assert.ok(existsSync(new URL(i.src, SITE)), i.src);
  const css = read('assets/app.css');
  const ui = modules.filter((m) => m.includes('/ui/')).map(read).join('\n');
  const used = new Set([...ui.matchAll(/icon\('([a-z-]+)'\)/g)].map((m) => m[1]).concat(['swim', 'bike', 'run', 'barbell', 'lotus', 'left', 'right', 'undo', 'redo', 'sun', 'moon', 'circle', 'check-circle', 'flag-checkered', 'flag', 'calendar', 'month', 'check']));
  for (const n of used) assert.match(css, new RegExp(`^\\.i-${n} \\{`, 'm'), n);
});

test('site: text never becomes markup', () => {
  for (const m of modules) assert.doesNotMatch(read(m), /innerHTML|insertAdjacentHTML|outerHTML|document\.write/, m);
});

test('view: times, both ways', () => {
  assert.deepEqual([45, 60, 65, 90].map(sayMinutes), ['45 min', '1 h', '1 h 05', '1 h 30']);
  for (const [t, m] of [['5:30', 330], ['5h30', 330], ['12', 720], ['5 h', 300], ['5:75', null], ['soon', null], ['', null]]) assert.equal(readHours(t), m, t);
  assert.equal(readHours(writeHours(330)), 330);
  assert.equal(todayISO(new Date(2027, 0, 4, 23, 59)), TODAY);
});

test('view: the season strip, totals and countdown', () => {
  const s = store.addEvent(season(), { id: 't', type: 'olympic', date: '2027-03-07' }, TODAY);
  const weeks = seasonWeeks(s);
  assert.equal(weeks.length, 20);
  assert.equal(weeks[0].label, 'Base, easy start');
  assert.equal(weeks.find((w) => w.races.some((e) => e.id === 't')).label, 'Build, taper week for a race');
  assert.equal(totals(s.sessions).reduce((n, t) => n + t.minutes, 0), s.sessions.reduce((n, x) => n + x.minutes, 0));
  assert.equal(countdown(s, TODAY), '19 weeks to Aix');
  assert.equal(countdown(s, '2027-05-18'), 'This week: Aix');
  assert.equal(countdown(s, '2027-06-01'), '');
  assert.equal(nearestWeek(s, '2030-01-01'), weeks.at(-1).monday);
  assert.match(shortWorkout(s.sessions.find((x) => x.slotId === 'tue-bike'), s.library), /^Sweet spot 3 × 10 min$/);
});
