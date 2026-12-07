// Unit tests for logic.js: run with `node --test tests/`
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

// March 2027: the 1st is a Monday, the 7th a Sunday.
const CLASS = { id: 'c1', name: 'Spring Voice', start: '2027-03-01', end: '2027-05-31' };
const daily = (goal = 30, from = '2027-03-01') => ({ from, type: 'daily', goal });
const weekly = (goal = 140, from = '2027-03-01') => ({ from, type: 'weekly', goal });
function student(entries = {}, goals = [daily()], joined = '2027-03-01') {
  return { id: 'u1', firstName: 'Maya', lastName: 'Rossi', email: 'maya@example.com', voicePart: 'Soprano', joined, goals, entries };
}
const d = n => `2027-03-${String(n).padStart(2, '0')}`;

test('dates: weeks run Sunday to Saturday, in UTC', () => {
  assert.equal(L.weekStart(d(4)), '2027-02-28');
  assert.equal(L.weekStart(d(7)), d(7));
  assert.equal(L.nextSunday(d(10)), d(14));
  assert.equal(L.nextSunday(d(7)), d(14));
  assert.equal(L.addDays('2027-02-28', 1), d(1));
  assert.equal(L.daysBetween(d(1), d(31)), 30);
  assert.ok(L.isDate('2027-03-31'));
  assert.ok(!L.isDate('2027-02-30'));
  assert.ok(!L.isDate('27-3-1'));
});

test('parseDuration: valid hours and minutes', () => {
  const ok = (h, m, want) => assert.deepEqual(L.parseDuration(h, m), { ok: true, minutes: want }, `${h}|${m}`);
  ok('', '25', 25);
  ok('1', '30', 90);
  ok('', '90', 90);
  ok('2', '', 120);
  ok('12', '0', 720);
  ok(' 1 ', ' 5 ', 65);
});

test('parseDuration: invalid entries', () => {
  for (const [h, m] of [['', ''], ['0', '0'], ['-1', '10'], ['1.5', '0'], ['abc', '5'], ['12', '1'], ['', '721']]) {
    assert.equal(L.parseDuration(h, m).ok, false, `${h}|${m}`);
  }
  assert.equal(L.parseDuration('', '').error, 'Enter some minutes.');
  assert.match(L.parseDuration('13', '').error, /12 hours/);
});

test('formatDuration', () => {
  assert.equal(L.formatDuration(25), '25 min');
  assert.equal(L.formatDuration(90), '1 h 30 min');
  assert.equal(L.formatDuration(120), '2 h');
});

test('goalOn: falls back to the earliest goal, switches on the boundary, ignores pending rows', () => {
  const goals = [daily(30, d(5)), daily(45, d(10)), weekly(200, d(21))];
  assert.equal(L.goalOn(goals, d(1)).goal, 30); // class dates moved earlier
  assert.equal(L.goalOn(goals, d(9)).goal, 30);
  assert.equal(L.goalOn(goals, d(10)).goal, 45);
  assert.equal(L.goalOn(goals, d(15)).goal, 45); // the weekly row is still pending
  assert.equal(L.goalOn(goals, d(21)).type, 'weekly');
});

test('streak, daily: met, missed, met gives 2', () => {
  const s = L.streak(student({ [d(1)]: 30, [d(3)]: 30 }), CLASS, d(4));
  assert.deepEqual(s, { current: 2, longest: 2, atRisk: false, unit: 'day' });
});

test('streak, daily: two misses in a row reset to 0', () => {
  const s = L.streak(student({ [d(1)]: 30 }), CLASS, d(4));
  assert.equal(s.current, 0);
  assert.equal(s.longest, 1);
});

test('streak, daily: a miss then today open is at risk', () => {
  const s = L.streak(student({ [d(1)]: 30 }), CLASS, d(3));
  assert.equal(s.current, 1);
  assert.equal(s.atRisk, true);
});

test('streak, daily: practice under the goal counts as a miss', () => {
  const s = L.streak(student({ [d(1)]: 30, [d(2)]: 10 }), CLASS, d(3));
  assert.equal(s.atRisk, true);
});

test('streak, daily: today with no practice yet never breaks the streak', () => {
  const s = L.streak(student({ [d(1)]: 30, [d(2)]: 30 }), CLASS, d(3));
  assert.deepEqual([s.current, s.atRisk], [2, false]);
});

test('streak, daily: alternating met and missed keeps growing', () => {
  const s = L.streak(student({ [d(1)]: 30, [d(3)]: 30, [d(5)]: 30 }), CLASS, d(6));
  assert.equal(s.current, 3);
});

test('streak, daily: longest survives a reset', () => {
  const s = L.streak(student({ [d(1)]: 30, [d(2)]: 30, [d(3)]: 30, [d(6)]: 30 }), CLASS, d(7));
  assert.deepEqual([s.current, s.longest], [1, 3]);
});

test('streak, daily: a class that ends at risk keeps its count', () => {
  const cls = { ...CLASS, end: d(3) };
  const s = L.streak(student({ [d(1)]: 30, [d(2)]: 30 }), cls, d(10));
  assert.deepEqual([s.current, s.atRisk], [2, false]);
});

test('streak: before the class starts is zero', () => {
  const s = L.streak(student({}, [daily()], '2027-02-20'), CLASS, '2027-02-20');
  assert.deepEqual(s, { current: 0, longest: 0, atRisk: false, unit: 'day' });
});

// Weekly: class from Thu Mar 4 to Tue Mar 23.
const WCLASS = { ...CLASS, start: d(4), end: d(23) };
const wstudent = (entries) => student(entries, [weekly(140, d(4))], d(4));

test('weekGoal: short first and last weeks are scaled, full weeks are not', () => {
  const s = wstudent({});
  assert.deepEqual([L.weekGoal(s, WCLASS, '2027-02-28', d(10)).goal, L.weekGoal(s, WCLASS, '2027-02-28', d(10)).short], [60, true]);
  assert.equal(L.weekGoal(s, WCLASS, d(7), d(10)).goal, 140);
  assert.equal(L.weekGoal(s, WCLASS, d(21), d(25)).goal, 60);
});

test('weekGoal: a class shorter than a week', () => {
  const cls = { ...CLASS, start: d(3), end: d(5) };
  assert.equal(L.weekGoal(student({}, [weekly(140, d(3))], d(3)), cls, '2027-02-28', d(4)).goal, 60);
});

test('streak, weekly: met, missed, met gives 2; no weeks after today', () => {
  const entries = { [d(5)]: 60, [d(16)]: 140 }; // week 1 met (short), week 2 missed, week 3 met
  const s = wstudent(entries);
  const ps = L.periods(s, WCLASS, L.segments(s, WCLASS, d(22))[0], d(22));
  assert.deepEqual(ps.map(p => p.status), ['met', 'missed', 'met', 'open']);
  assert.deepEqual(L.streak(s, WCLASS, d(22)), { current: 2, longest: 2, atRisk: false, unit: 'week' });
});

test('streak, weekly: two missed weeks reset; this week open is at risk', () => {
  const s = wstudent({ [d(5)]: 60 });
  assert.equal(L.streak(s, WCLASS, d(22)).current, 0);
  const r = L.streak(s, WCLASS, d(10));
  assert.deepEqual([r.current, r.atRisk], [1, false]);
  const r2 = L.streak(s, WCLASS, d(15));
  assert.deepEqual([r2.current, r2.atRisk], [1, true]);
});

test('goal type switch: daily to weekly starts a new streak on Sunday', () => {
  // Switched on Wed Mar 3, so weekly starts Sun Mar 7.
  const s = student({ [d(1)]: 30, [d(2)]: 30, [d(3)]: 30, [d(4)]: 30 }, [daily(30), weekly(140, d(7))]);
  const segs = L.segments(s, CLASS, d(10));
  assert.deepEqual(segs.map(x => [x.type, x.from, x.to]), [['daily', d(1), d(6)], ['weekly', d(7), d(10)]]);
  const r = L.streak(s, CLASS, d(10));
  assert.deepEqual([r.current, r.unit, r.longest], [0, 'week', 4]);
});

test('goal type switch: weekly to daily also waits for Sunday', () => {
  const s = student({ [d(14)]: 30, [d(15)]: 30 }, [weekly(140), daily(30, d(14))]);
  const r = L.streak(s, CLASS, d(16));
  assert.deepEqual([r.current, r.unit], [2, 'day']);
});

test('goal amount change keeps the streak', () => {
  const s = student({ [d(1)]: 30, [d(2)]: 30, [d(3)]: 45 }, [daily(30), daily(45, d(3))]);
  assert.equal(L.segments(s, CLASS, d(4)).length, 1);
  assert.equal(L.streak(s, CLASS, d(4)).current, 3);
});

test('pending type change is ignored until it starts', () => {
  const s = student({ [d(1)]: 30, [d(2)]: 30 }, [daily(30), weekly(140, d(7))]);
  assert.deepEqual([L.streak(s, CLASS, d(3)).current, L.streak(s, CLASS, d(3)).unit], [2, 'day']);
});

test('late joiner: days before joining never count as missed, backfill counts in totals', () => {
  const s = student({ [d(2)]: 30, [d(10)]: 30, [d(11)]: 30 }, [daily(30)], d(10));
  assert.equal(L.streak(s, CLASS, d(12)).current, 2);
  const rec = L.goalRecord(s, CLASS, d(12));
  assert.deepEqual([rec.daysMet, rec.days], [2, 2]);
  assert.equal(L.classTotal(s, CLASS), 90);
  const ms = L.monthStats(s, CLASS, d(12), '2027-03');
  assert.equal(ms.total, 90);
  assert.equal(ms.goal, 22 * 30); // Mar 10–31 only
});

test('monthStats: a weekly goal counts a seventh per day', () => {
  const s = student({}, [weekly(70)]);
  assert.equal(L.monthStats(s, CLASS, d(5), '2027-03').goal, 310);
});

test('progress: today for daily, this week for weekly', () => {
  assert.deepEqual(L.progress(student({ [d(3)]: 20 }), CLASS, d(3)), { type: 'daily', label: 'Today', goal: 30, short: false, done: 20 });
  const p = L.progress(wstudent({ [d(4)]: 20, [d(5)]: 25 }), WCLASS, d(5));
  assert.deepEqual([p.label, p.goal, p.short, p.done], ['This week', 60, true, 45]);
});

test('classStatus and classMonths', () => {
  assert.deepEqual(L.classStatus(CLASS, '2027-02-24'), { key: 'upcoming', days: 5, weeks: 14 });
  assert.equal(L.classStatus(CLASS, d(16)).week, 3);
  assert.equal(L.classStatus(CLASS, '2027-06-01').key, 'finished');
  assert.deepEqual(L.classMonths(CLASS), ['2027-03', '2027-04', '2027-05']);
});

test('sortRoster: needs a nudge puts never-practiced first, then longest gap, then name', () => {
  const rows = [
    { firstName: 'Kid', lastName: 'bea', daysSince: 1, streak: { current: 5 }, total: 100 },
    { firstName: 'Kid', lastName: 'Ann', daysSince: null, streak: { current: 0 }, total: 0 },
    { firstName: 'Kid', lastName: 'cal', daysSince: 4, streak: { current: 0 }, total: 50 },
    { firstName: 'Kid', lastName: 'Dee', daysSince: 1, streak: { current: 9 }, total: 300 },
  ];
  assert.deepEqual(L.sortRoster(rows, 'nudge').map(r => r.lastName), ['Ann', 'cal', 'bea', 'Dee']);
  assert.deepEqual(L.sortRoster(rows, 'name').map(r => r.lastName), ['Ann', 'bea', 'cal', 'Dee']);
  assert.deepEqual(L.sortRoster(rows, 'streak').map(r => r.lastName), ['Dee', 'bea', 'Ann', 'cal']);
  assert.deepEqual(L.sortRoster(rows, 'total').map(r => r.lastName), ['Dee', 'bea', 'cal', 'Ann']);
});

test('rosterRow: days since practice', () => {
  const r = L.rosterRow(student({ [d(2)]: 30 }), CLASS, d(6));
  assert.equal(r.daysSince, 4);
  assert.equal(L.rosterRow(student({}), CLASS, d(6)).daysSince, null);
});

test('fullName joins first and last, skipping blanks', () => {
  assert.equal(L.fullName({ firstName: 'Maya', lastName: 'Rossi' }), 'Maya Rossi');
  assert.equal(L.fullName({ firstName: 'Maya', lastName: '' }), 'Maya');
});

test('reportRows: header only with no students', () => {
  const r = L.reportRows(CLASS, [], d(10));
  assert.equal(r.summary.length, 1);
  assert.deepEqual(r.summary[0].slice(0, 3), ['First name', 'Last name', 'Email']);
  assert.deepEqual(r.log[0], ['First name', 'Last name', 'Date', 'Minutes']);
  assert.equal(r.log.length, 1);
});

test('reportRows: one row per student, numbers stay numbers, mixed goal types split', () => {
  const a = student({ [d(1)]: 30, [d(2)]: 30, [d(3)]: 30, [d(8)]: 140 }, [daily(30), weekly(140, d(7))]);
  const b = { ...student({}), id: 'u2', firstName: 'Zoe', lastName: 'adams', email: '', voicePart: '' };
  const r = L.reportRows(CLASS, [a, b], d(15));
  assert.equal(r.summary.length, 3);
  assert.deepEqual(r.summary[1].slice(0, 3), ['Zoe', 'adams', '']); // sorted by last name, any case
  const maya = r.summary[2];
  assert.deepEqual(maya.slice(0, 3), ['Maya', 'Rossi', 'maya@example.com']);
  assert.equal(maya[6], 230); // total minutes
  assert.equal(maya[7], 4); // days practiced
  assert.equal(maya[8], 58); // average
  assert.equal(maya[9], '3 of 6'); // days met, Mar 1–6
  assert.equal(maya[10], '1 of 1'); // weeks met, Mar 7–13 (this week is open)
  assert.equal(typeof maya[11], 'number');
  assert.equal(maya[14], d(8));
  assert.deepEqual(r.log.slice(1).map(x => x.slice(0, 3)), [d(1), d(2), d(3), d(8)].map(x => ['Maya', 'Rossi', x]));
});
