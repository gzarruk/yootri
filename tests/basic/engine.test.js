import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, parseISO, toISO } from '../../site/assets/coach/dates.js';
import { DAYS, DEFAULT_TEMPLATE, countByDiscipline, normalizeTemplate } from '../../site/assets/coach/template.js';
import { STARTER_LIBRARY, describeSession, normalizeLibrary, targetText } from '../../site/assets/coach/library.js';
import { layWeeks } from '../../site/assets/coach/periods.js';
import { easyTime, fitWindow, normalizeRules, sum } from '../../site/assets/coach/volume.js';
import { applyRows, dayName, planSeason, weekContext } from '../../site/assets/coach/build.js';
import * as store from '../../site/assets/coach/store.js';
import { emptyHistory, redo, remember, undo, UNDO_STEPS } from '../../site/assets/coach/undo.js';

const TODAY = '2027-01-04'; // a Monday
const plus = (iso, n) => toISO(addDays(parseISO(iso), n));
const raceIn = (weeks, day = 6) => plus(TODAY, (weeks - 1) * 7 + day);
const half = (weeks = 20, extra = {}) => store.newSeason({ today: TODAY, race: { type: '70.3', date: raceIn(weeks), expectedMinutes: 330 }, thresholds: { ftpW: 200 }, ...extra });
const full = (weeks = 30, extra = {}) => store.newSeason({ today: TODAY, race: { type: 'ironman', date: raceIn(weeks), expectedMinutes: 720 }, ...extra });
const inWeek = (sessions, monday) => sessions.filter((s) => s.date >= monday && s.date <= plus(monday, 6));
const byWeek = (season) => season.weeks.map((w) => inWeek(season.sessions, w.monday));
const slot = (season, id) => season.sessions.filter((s) => s.slotId === id);
const max = (list, f = 'minutes') => Math.max(...list.map((s) => s[f]));
const EVERY = [3, 4].flatMap((blockWeeks) => [1, 2, 3, 4, 5, 6, 7, 9, 12, 16, 20, 21, 27, 40].map((weeks) => ({ blockWeeks, weeks })));

test('template: the example week is 3 swims, 3 bikes, 3 runs and 2 strength', () => {
  assert.deepEqual(countByDiscipline(DEFAULT_TEMPLATE), { Bike: 3, Strength: 2, Swim: 3, Run: 3 });
  const s = half();
  const context = weekContext(s);
  const week = context.find((w) => w.period === 'Base' && w.kind === 'training');
  assert.deepEqual(countByDiscipline(inWeek(s.sessions, week.monday)), { Bike: 3, Strength: 2, Swim: 3, Run: 3 });
});

test('template, library and season loaders are total and keep their defaults', () => {
  for (const junk of [null, 5, 'x', {}, [null, 3, { id: 'a' }]]) {
    assert.deepEqual(normalizeTemplate(junk), []);
    assert.deepEqual(normalizeLibrary(junk), []);
    assert.equal(store.loadSeason(junk), null);
    assert.equal(normalizeRules(junk).limits.ironman.longRide, 360);
  }
  assert.deepEqual(normalizeTemplate(DEFAULT_TEMPLATE), DEFAULT_TEMPLATE);
  assert.deepEqual(normalizeLibrary(STARTER_LIBRARY), STARTER_LIBRARY);
  const s = half();
  assert.deepEqual(store.loadSeason(JSON.parse(JSON.stringify(s))), s);
  assert.equal('heartRate' in store.loadSeason({ ...s, heartRate: 1 }), false);
});

test('periods: twenty weeks is base 7, build 9, peak 2, taper 2', () => {
  const weeks = layWeeks({ start: TODAY, raceDate: raceIn(20), blockWeeks: 3 });
  const count = (p) => weeks.filter((w) => w.period === p).length;
  assert.deepEqual(['Base', 'Build', 'Peak', 'Taper'].map(count), [7, 9, 2, 2]);
  assert.equal(weeks.map((w) => (w.start ? 's' : w.rest ? 'r' : '.')).join(''), 's..r..r..r..r..r....');
});

test('periods: every block ends in its one rest week, at any season length', () => {
  for (const { blockWeeks, weeks: n } of EVERY) {
    const weeks = layWeeks({ start: TODAY, raceDate: raceIn(n), blockWeeks });
    assert.equal(weeks.length, n);
    const loaded = weeks.filter((w) => (w.period === 'Base' || w.period === 'Build') && !w.start);
    if (loaded.length) assert.ok(loaded.at(-1).rest, 'rest before peak');
    const blocks = loaded.map((w) => (w.rest ? 'r' : '.')).join('').split('r').slice(0, -1);
    blocks.slice(1).forEach((b) => assert.equal(b.length, blockWeeks - 1));
    if (blocks.length) assert.ok(blocks[0].length >= 1 && blocks[0].length < blockWeeks);
    assert.ok(weeks.filter((w) => w.period === 'Peak' || w.period === 'Taper').every((w) => !w.rest));
  }
});

test('periods: a new block length leaves the past and this week alone', () => {
  const s = half();
  const today = plus(TODAY, 7 * 5 + 2);
  const next = store.setBlockWeeks(s, 4, today);
  const cut = plus(TODAY, 7 * 5);
  assert.deepEqual(next.weeks.filter((w) => w.monday <= cut), s.weeks.filter((w) => w.monday <= cut));
  assert.notDeepEqual(next.weeks, s.weeks);
  assert.equal(next.weeks.length, s.weeks.length);
  const until = (x) => x.sessions.filter((y) => y.date < today);
  assert.deepEqual(until(next), until(s));
});

test('volume: a 70.3 reaches its limits, never passes them, and has one race-duration ride', () => {
  const s = half();
  const rides = slot(s, 'sat-ride');
  const big = rides.filter((r) => r.minutes > 210);
  assert.deepEqual(big.map((r) => r.minutes), [330]);
  assert.equal(max(rides.filter((r) => r !== big[0])), 210);
  assert.equal(max(slot(s, 'sun-run')), 120);
  assert.equal(max(slot(s, 'fri-swim'), 'meters'), 3000);

  const i = s.weeks.findIndex((w) => inWeek([big[0]], w.monday).length);
  assert.equal(s.weeks[i].period, 'Build');
  assert.ok(s.weeks[i + 1].rest && s.weeks[i + 2].period === 'Peak');
  const ids = byWeek(s)[i].map((x) => x.slotId);
  assert.ok(!ids.includes('sat-brick'));
  assert.equal(byWeek(s)[i].find((x) => x.slotId === 'sun-run').minutes, 75);
});

test('volume: without an expected time there is no race-duration ride', () => {
  const s = store.newSeason({ today: TODAY, race: { type: '70.3', date: raceIn(20) } });
  assert.equal(max(slot(s, 'sat-ride')), 210);
});

test('volume: an IRONMAN reaches six hours, three hours and 4,500 m, with no race-duration ride', () => {
  const s = full();
  assert.equal(max(slot(s, 'sat-ride')), 360);
  assert.equal(max(slot(s, 'sun-run')), 180);
  assert.equal(max(slot(s, 'fri-swim'), 'meters'), 4500);
});

test('volume: long sessions never shrink from one loading week to the next', () => {
  const s = full();
  const loading = new Set(weekContext(s).filter((w) => w.kind === 'training').map((w) => w.monday));
  for (const id of ['sat-ride', 'sun-run', 'fri-swim']) {
    const list = slot(s, id).filter((x) => loading.has(x.id.slice(0, 10))).map((x) => x.minutes);
    assert.deepEqual(list, [...list].sort((a, b) => a - b));
  }
});

test('volume: Tuesday to Friday hold two hours in every week, slow swimmers included', () => {
  for (const make of [half, full]) for (const { blockWeeks, weeks } of EVERY) for (const swimSecPer100 of [85, 120, 150, 200]) {
    const s = make(weeks, { blockWeeks, thresholds: { swimSecPer100 } });
    const races = new Set(s.events.map((e) => e.date));
    for (const w of s.weeks) for (let d = 0; d < 7; d++) {
      const date = plus(w.monday, d);
      const day = s.sessions.filter((x) => x.date === date);
      const spare = easyTime(DAYS[d], day, s.rules, { race: races.has(date) });
      if (d >= 1 && d <= 4 && day.length) assert.equal(sum(day) + spare.easy, 120, `${date} ${JSON.stringify(day)}`);
      else assert.equal(spare, null);
    }
  }
});

test('volume: strength makes way for a long swim, and the season says so', () => {
  const s = full(30, { thresholds: { swimSecPer100: 150 } });
  const { notes } = planSeason(s);
  assert.ok(notes.some((n) => dayName(n.date) === 'Fri' && /strength left out/.test(n.message)));
  const r = fitWindow([{ id: 'a', role: 'intervals', minutes: 60, floor: 50 }, { id: 'b', role: 'intervals', minutes: 75, floor: 60 }], 120);
  assert.deepEqual(r.items.map((x) => x.minutes), [60, 60]);
});

test('volume: taper drops strength and the easy swim; rest and peak keep one strength', () => {
  const s = half();
  weekContext(s).forEach((w, i) => {
    const n = byWeek(s)[i].filter((x) => x.role === 'strength').length;
    if (w.kind === 'taper') { assert.equal(n, 0); assert.ok(!byWeek(s)[i].some((x) => x.slotId === 'sun-swim')); }
    if (w.kind === 'rest' || w.kind === 'peak') assert.equal(n, 1);
  });
});

test('races: only a 70.3 or an IRONMAN can be the main race', () => {
  const s = half();
  for (const type of ['sprint', 'olympic', 'swimrun']) {
    assert.throws(() => store.newSeason({ today: TODAY, race: { type, date: raceIn(20) } }), /70\.3 or an IRONMAN/);
    assert.throws(() => store.addEvent(s, { id: 'x', type, date: raceIn(10), main: true }, TODAY), /70\.3 or an IRONMAN/);
  }
  const forced = store.loadSeason({ ...s, events: [{ id: 'x', type: 'sprint', date: raceIn(9), main: true }] });
  assert.equal(forced.events[0].main, false);
});

test('races: nothing on any race day or after the main race', () => {
  let s = store.addEvent(half(), { id: 'o', type: 'olympic', date: raceIn(9) }, TODAY);
  const main = s.events.find((e) => e.main);
  assert.ok(s.sessions.every((x) => x.date < main.date && x.date !== raceIn(9)));
});

test('races: a training race changes only its taper week, its day and the day after', () => {
  for (let day = 0; day < 7; day++) for (let n = 2; n <= 20; n++) {
    const before = half();
    const date = raceIn(n, day);
    if (before.events.some((e) => e.date <= date)) continue;
    const after = store.addEvent(before, { id: 't', type: 'sprint', date }, TODAY);
    assert.deepEqual(after.weeks, before.weeks);
    const taper = plus(TODAY, (n - 1) * 7 - (day <= 2 ? 7 : 0));
    // If the race-duration ride had to move, the weekend it moved to changes as well.
    const rideWeek = (s) => s.sessions.find((x) => x.minutes === 330)?.id.slice(0, 10);
    const weekend = ['sat-ride', 'sat-brick', 'sun-run'];
    const free = (s) => s.sessions
      .filter((x) => x.id.slice(0, 10) !== taper && ![-1, 0, 1].some((d) => x.date === plus(date, d)))
      .filter((x) => rideWeek(after) === rideWeek(before) || x.id.slice(0, 10) !== rideWeek(after) || !weekend.includes(x.slotId))
      .map(({ step, reps, workoutId, name, ...x }) => x);
    assert.deepEqual(free(after), free(before), `race on ${date}`);
    assert.equal(after.sessions.filter((x) => x.minutes === 330).length, 1, `one race-duration ride with a race on ${date}`);
    assert.deepEqual(store.removeEvent(after, 't', TODAY).sessions, before.sessions, `removing the race on ${date}`);
  }
});

test('races: interval steps wait for the taper week, then carry on from the same step', () => {
  const s = full(40);
  const context = weekContext(s);
  const i = context.findIndex((w, k) => k > 8 && w.kind === 'training' && context[k + 1].kind === 'training');
  const after = store.addEvent(s, { id: 't', type: 'olympic', date: plus(context[i].monday, 6) }, TODAY);
  const step = (x, k) => x.sessions.find((y) => y.id === `${context[k].monday}:tue-bike`);
  assert.equal(weekContext(after)[i].kind, 'race-taper');
  assert.equal(step(after, i + 1).step, step(s, i).step);
  assert.ok(step(after, i).minutes < step(s, i).minutes);
});

test('library: a step becomes a description with the athlete\'s own numbers', () => {
  const s = { workoutId: 'bike-threshold', step: 0, minutes: 60 };
  assert.equal(describeSession(s, STARTER_LIBRARY, { ftpW: 200 }), '4 × 8 min at 95–105% FTP (190–210 W), 4 min easy between');
  assert.equal(describeSession(s, STARTER_LIBRARY, {}), '4 × 8 min at 95–105% FTP, 4 min easy between');
  assert.equal(targetText({ kind: 'pace', low: 80, high: 100 }, { runSecPerKm: 240 }), '80–100% threshold pace (4:00–5:00 /km)');
});

test('library: every planned interval session fits its length', () => {
  for (const s of [half(), full()]) for (const x of s.sessions.filter((y) => y.role === 'intervals' && y.date < raceIn(18))) {
    assert.ok(x.workoutId, `${x.id} has a workout`);
    assert.notEqual(x.step, undefined, `${x.id} (${x.minutes} min) has a step`);
  }
});

test('claude rows: good ones land, and each kind of bad one is refused alone', () => {
  const s = store.startDraft(half(), TODAY);
  const today = plus(TODAY, 8);
  const w = weekContext(s).find((x) => x.kind === 'training' && x.period === 'Build').monday;
  const id = (x, m = w) => `${m}:${x}`;
  const run = (...rows) => applyRows(s, s.draft.sessions, rows, { today });
  const refused = (row, why) => {
    const r = run(row);
    assert.equal(r.accepted.length, 0);
    assert.match(r.rejected[0].reason, why);
    assert.deepEqual(r.sessions, s.draft.sessions);
  };
  const ok = run({ id: id('tue-bike'), workout: 'bike-threshold', step: 1 }, { id: id('tue-strength'), skip: true });
  assert.deepEqual(ok.rejected, []);
  assert.equal(ok.sessions.find((x) => x.id === id('tue-bike')).step, 0);
  assert.ok(!ok.sessions.some((x) => x.id === id('tue-strength')));

  refused({ id: id('wed-ride'), workout: 'bike-threshold', step: 1 }, /no such session/);
  refused({ id: id('tue-bike'), workout: 'nope', step: 1 }, /no workout/);
  refused({ id: id('tue-bike'), workout: 'run-threshold', step: 1 }, /does not suit/);
  refused({ id: id('tue-bike'), workout: 'bike-sweet-spot', step: 1 }, /does not suit.*Build/);
  refused({ id: id('tue-bike'), workout: 'bike-threshold', step: 9 }, /steps 1 to 3/);
  refused({ id: id('sat-ride'), workout: 'bike-long', minutes: 400 }, /must be/);
  refused({ id: id('wed-run'), workout: 'run-easy', minutes: 80 }, /must be 30 to 40/);
  refused({ id: id('tue-bike', TODAY), workout: 'bike-sweet-spot', step: 1 }, /has passed/);
  refused(null, /no such session/);
  const twice = run({ id: id('wed-run'), workout: 'run-easy' }, { id: id('wed-run'), skip: true });
  assert.equal(twice.accepted.length + twice.rejected.length, 2);
  assert.match(twice.rejected[0].reason, /twice/);
});

test('claude rows: a day cannot be filled past two hours', () => {
  const s = full();
  const w = weekContext(s).filter((x) => x.kind === 'training' && x.period === 'Build').at(-1).monday;
  const shorter = applyRows(s, s.sessions, [{ id: `${w}:thu-run`, workout: 'run-threshold', step: 1, minutes: 50 }], { today: TODAY });
  assert.deepEqual(shorter.rejected, []);
  const over = applyRows(s, shorter.sessions, [
    { id: `${w}:thu-run`, workout: 'run-threshold', step: 1, minutes: 60 }, { id: `${w}:thu-bike`, workout: 'bike-threshold', step: 1, minutes: 65 },
  ], { today: TODAY });
  assert.match(over.rejected[0].reason, /the day holds 120/);
  assert.deepEqual(over.sessions, shorter.sessions);
});

test('draft: applying keeps the past and what is done', () => {
  let s = half();
  const first = s.sessions[0].id;
  s = store.toggleDone(s, first);
  const today = plus(TODAY, 10);
  const applied = store.applyDraft(store.startDraft(s, today), today);
  assert.equal(applied.draft, null);
  assert.deepEqual(applied.sessions.filter((x) => x.date < today), s.sessions.filter((x) => x.date < today));
  assert.deepEqual(applied.sessions, s.sessions);
});

test('rebuild: the athlete\'s moves, deletions and chosen workouts survive a change elsewhere', () => {
  let s = half();
  const w = s.weeks[5].monday;
  s = store.moveSession(s, `${w}:wed-run`, plus(w, 0));
  s = store.removeSession(s, `${w}:fri-strength`);
  s = store.updateSession(s, `${w}:sun-run`, { note: 'hills' });
  const after = store.addEvent(s, { id: 't', type: 'olympic', date: raceIn(13) }, TODAY);
  assert.deepEqual(inWeek(after.sessions, w), inWeek(s.sessions, w));
});

test('rebuild: moving the main race moves the periods and never the past', () => {
  const s = half();
  const today = plus(TODAY, 30);
  const after = store.updateEvent(s, 'main', { date: raceIn(24) }, today);
  assert.equal(after.weeks.length, 24);
  assert.equal(after.weeks.at(-1).period, 'Taper');
  assert.deepEqual(after.sessions.filter((x) => x.date < today), s.sessions.filter((x) => x.date < today));
  assert.ok(after.sessions.some((x) => x.date > raceIn(20)));
  const sooner = store.updateEvent(s, 'main', { date: raceIn(14) }, today);
  assert.equal(sooner.weeks.length, 14);
  assert.ok(sooner.sessions.every((x) => x.date < raceIn(14)));
});

test('sessions: reset puts a week back, and a race day refuses sessions', () => {
  const s = half();
  const w = s.weeks[6].monday;
  let t = store.removeSession(s, `${w}:tue-bike`);
  t = store.moveSession(t, `${w}:sun-run`, plus(w, 9));
  assert.deepEqual(store.resetWeek(t, w, TODAY).sessions, s.sessions);
  assert.throws(() => store.moveSession(s, `${w}:tue-bike`, raceIn(20)), /race day/);
});

test('undo: any run of edits goes back to the identical season, and forward again', () => {
  const first = half();
  let s = first;
  let h = emptyHistory();
  const change = (next, label) => { h = remember(h, s, label); s = next; };
  const w = s.weeks[3].monday;
  change(store.moveSession(s, `${w}:tue-bike`, plus(w, 3), { order: 0 }), 'move');
  change(store.removeSession(s, `${w}:sat-ride`), 'delete');
  change(store.addEvent(s, { id: 't', type: 'swimrun', date: raceIn(8) }, TODAY), 'race');
  change(store.setWeek(s, s.weeks[6].monday, { rest: true }, TODAY), 'rest week');
  change(store.setBlockWeeks(s, 4, TODAY), 'blocks');
  const last = s;
  for (let r; (r = undo(h, s));) ({ season: s, history: h } = r);
  assert.deepEqual(s, first);
  for (let r; (r = redo(h, s));) ({ season: s, history: h } = r);
  assert.deepEqual(s, last);
  for (let i = 0; i < 50; i++) h = remember(h, s, 'x');
  assert.equal(h.past.length, UNDO_STEPS);
});

test('build: planning a few weeks gives exactly what the whole season gives for them', () => {
  for (const s of [half(), full(33)]) {
    const all = planSeason(s).sessions;
    for (const w of s.weeks) {
      assert.deepEqual(planSeason(s, { mondays: new Set([w.monday]) }).sessions, all.filter((x) => x.id.startsWith(w.monday)));
    }
  }
});
