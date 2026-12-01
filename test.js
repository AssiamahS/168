/* node test.js — checks the planning rules the app depends on. */
require('./core.js');
const C = globalThis.Core;
const assert = require('assert');

let n = 0;
const test = (name, fn) => {
  fn();
  n++;
  console.log('ok  ' + name);
};

const MON = '2026-12-07';
const ALL = [0, 1, 2, 3, 4, 5, 6];
const WEEKDAYS = [1, 2, 3, 4, 5];

function week() {
  const s = C.blank(MON);
  s.fixed = [
    { id: 'sl', name: 'Sleep', cat: 'sleep', days: ALL, start: 1380, end: 420 },
    { id: 'wk', name: 'Work', cat: 'work', days: WEEKDAYS, start: 540, end: 1020 },
    { id: 'gy', name: 'Gym', cat: 'workout', days: ALL, start: 1080, end: 1140 },
  ];
  return s;
}
const goal = (tasks) => ({ id: 'g1', title: 'Make $10,000/month', quad: 'income', due: C.addDays(MON, 90), tasks });
const rec = (id, days, mins) => ({ id, type: 'rec', title: id, days, mins, at: {}, created: MON });
const once = (id, due, mins) => ({ id, type: 'once', title: id, due, mins, done: false, slots: [] });

test('sleep that crosses midnight lands on both days', () => {
  const items = C.dayItems(week(), MON).filter((i) => i.id === 'sl');
  assert.deepStrictEqual(items.map((i) => [i.start, i.end]), [[0, 420], [1380, 1440]]);
});

test('audit adds up to 168 hours', () => {
  const a = C.audit(week());
  const total = Object.values(a.cats).reduce((x, y) => x + y, 0) + a.goals + a.white;
  assert.strictEqual(total, 168 * 60);
  assert.strictEqual(a.cats.sleep, 56 * 60);
  assert.strictEqual(a.cats.work, 40 * 60);
  assert.strictEqual(a.cats.workout, 7 * 60);
  assert.strictEqual(a.white, 65 * 60);
});

test('recurring goal work gets one time that is free every day', () => {
  const s = week();
  const t = rec('leads', ALL, 60);
  s.goals = [goal([t])];
  const r = C.fill(s, MON, 0);
  assert.strictEqual(r.rec, 7);
  assert.strictEqual(new Set(Object.values(t.at)).size, 1);
  assert.strictEqual(t.at[1], 420); // 7:00a, straight after sleep
});

test('a second recurring task never overlaps the first', () => {
  const s = week();
  const a = rec('a', ALL, 60);
  const b = rec('b', ALL, 60);
  s.goals = [goal([a, b])];
  C.fill(s, MON, 0);
  for (const d of ALL) assert.ok(b.at[d] >= a.at[d] + 60 || b.at[d] + 60 <= a.at[d]);
});

test('one-time work is booked before its deadline and never on top of anything', () => {
  const s = week();
  const t = once('llc', C.addDays(MON, 3), 90);
  s.goals = [goal([rec('leads', ALL, 60), t])];
  const r = C.fill(s, MON, 0);
  assert.deepStrictEqual(r.noRoom, []);
  assert.deepStrictEqual(r.late, []);
  assert.strictEqual(t.slots.reduce((x, y) => x + y.mins, 0), 90);
  for (const sl of t.slots) {
    assert.ok(sl.date <= t.due);
    const others = C.dayItems(s, sl.date).filter((i) => i.id !== 'llc');
    for (const o of others) assert.ok(o.end <= sl.start || o.start >= sl.start + sl.mins, 'overlap with ' + o.name);
  }
});

test('filling from mid-day does not book time that already passed', () => {
  const s = week();
  const t = once('call', MON, 30);
  s.goals = [goal([t])];
  C.fill(s, MON, 19 * 60 + 5);
  assert.strictEqual(t.slots[0].date, MON);
  assert.ok(t.slots[0].start >= 19 * 60 + 15);
});

test('a long task is split across openings instead of dropped', () => {
  const s = week();
  const t = once('deck', C.addDays(MON, 6), 600);
  s.goals = [goal([t])];
  const r = C.fill(s, MON, 0);
  assert.strictEqual(r.once, 1);
  assert.ok(t.slots.length > 1);
  assert.strictEqual(t.slots.reduce((x, y) => x + y.mins, 0), 600);
});

test('one-time work is booked in hour-long sittings when the deadline allows', () => {
  const s = week();
  s.fixed.push({ id: 'bf', name: 'Breakfast', cat: 'meals', days: ALL, start: 450, end: 480 });
  const t = once('site', C.addDays(MON, 20), 240);
  s.goals = [goal([t])];
  C.fill(s, MON, 0);
  assert.ok(t.slots.every((sl) => sl.mins >= 60), JSON.stringify(t.slots));
});

test('half-hour openings are used when that is the only way to make the deadline', () => {
  const s = week();
  s.fixed.push({ id: 'bf', name: 'Breakfast', cat: 'meals', days: ALL, start: 450, end: 480 });
  s.fixed.push({ id: 'ev', name: 'Family', cat: 'family', days: ALL, start: 480, end: 1380 });
  const t = once('form', C.addDays(MON, 1), 60);
  s.goals = [goal([t])];
  const r = C.fill(s, MON, 0);
  assert.deepStrictEqual(r.late, []);
  assert.deepStrictEqual(t.slots.map((sl) => sl.mins), [30, 30]);
});

test('work that cannot fit before the deadline is still booked, and flagged late', () => {
  const s = week();
  const t = once('big', MON, 2000);
  s.goals = [goal([t])];
  const r = C.fill(s, MON, 0);
  assert.deepStrictEqual(r.late, ['big']);
  assert.strictEqual(t.slots.reduce((x, y) => x + y.mins, 0), 2000);
});

test('a missed one-time task shows up as needing a new time', () => {
  const s = week();
  const t = once('ein', C.addDays(MON, 5), 60);
  s.goals = [goal([t])];
  C.fill(s, MON, 0);
  assert.strictEqual(C.unplanned(s, MON).length, 0);
  const later = C.addDays(MON, 2);
  assert.strictEqual(C.unplanned(s, later).length, 1);
  C.placeOnce(s, t, later, 0);
  assert.strictEqual(C.unplanned(s, later).length, 0);
});

test('5 of 7 days for 90 days is about 26 days off', () => {
  const s = week();
  const t = rec('macros', ALL, 15);
  const g = goal([t]);
  s.goals = [g];
  const today = C.addDays(MON, 14);
  for (let i = 0; i < 14; i++) if (i % 7 < 5) C.setLogged(s, C.addDays(MON, i), 'macros', true);
  const c = C.consistency(s, t, g, today);
  assert.strictEqual(c.sched, 14);
  assert.strictEqual(c.done, 10);
  assert.strictEqual(c.daysOff, 26);
});

test('today does not count as a miss until the day is over', () => {
  const s = week();
  const t = rec('water', ALL, 15);
  const g = goal([t]);
  s.goals = [g];
  assert.strictEqual(C.consistency(s, t, g, MON).pct, null);
  C.setLogged(s, MON, 'water', true);
  assert.strictEqual(C.consistency(s, t, g, MON).pct, 1);
});

test('calendar export has a weekly rule per block and an end date on goal work', () => {
  const s = week();
  s.goals = [goal([rec('leads', WEEKDAYS, 60), once('llc', C.addDays(MON, 3), 60)])];
  C.fill(s, MON, 0);
  const out = C.ics(s, MON, '20261207T000000Z');
  assert.ok(out.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.strictEqual((out.match(/BEGIN:VEVENT/g) || []).length, 5);
  assert.ok(out.includes('DTSTART:20261207T230000\r\nDTEND:20261208T070000\r\nSUMMARY:Sleep'));
  assert.ok(out.includes('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20270307T235959'));
});

console.log('\n' + n + ' passed');
