// Regression: ISSUE-002 — every request re-read the same Sheet tabs; classData read Goals and
// Entries once per student, so the class page slowed down with every student (3.6–4.4 s live with 2).
// Found by /qa on 2026-12-06
// Report: .gstack/qa-reports/qa-report-valborg1-github-io-2026-12-06.md
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./fake-apps-script.js');

// Counts full-tab reads (getDataRange) per tab during fn().
function countReads(h, fn) {
  const counts = {};
  const restore = [];
  for (const [name, sh] of Object.entries(h.ss.sheets)) {
    const real = sh.getDataRange;
    sh.getDataRange = function () { counts[name] = (counts[name] || 0) + 1; return real.call(this); };
    restore.push(() => { sh.getDataRange = real; });
  }
  try { fn(); } finally { restore.forEach(r => r()); }
  return counts;
}

function setupClass(students) {
  const h = load();
  h.ctx.createOrUpdateAdmin('hall@studio.test', 'Ann', 'Hall', 'teacher1');
  const admin = h.call('login', { email: 'hall@studio.test', password: 'teacher1' }).token;
  const made = h.call('createClass', { token: admin, name: 'Spring', start: '2027-03-01', end: '2027-05-21' });
  const cls = made.classes.find(c => c.id === made.created);
  const tokens = [];
  for (let i = 0; i < students; i++) {
    const r = h.call('register', { code: cls.code, firstName: 'Student', lastName: 'Abcdefghij'[i], email: `s${i}@example.com`, password: 'secret1', goalType: 'daily', goal: 20 });
    tokens.push(r.token);
    h.call('addMinutes', { token: r.token, minutes: 10 + i });
  }
  return { h, admin, cls, tokens };
}

test('classData reads each tab once, however many students', () => {
  const { h, admin, cls } = setupClass(8);
  let out;
  const counts = countReads(h, () => { out = h.call('classData', { token: admin, id: cls.id }); });
  assert.equal(out.students.length, 8);
  assert.equal(out.students[3].entries['2027-03-10'], 13);
  for (const [name, n] of Object.entries(counts)) assert.equal(n, 1, `${name} read ${n} times`);
});

test('a student state read reads each tab once', () => {
  const { h, tokens } = setupClass(3);
  const counts = countReads(h, () => assert.ok(h.call('state', { token: tokens[1] }).ok));
  for (const [name, n] of Object.entries(counts)) assert.equal(n, 1, `${name} read ${n} times`);
});

test('writes still see fresh rows: add, undo, and a second add in one session', () => {
  const { h, tokens } = setupClass(1);
  const t = tokens[0];
  assert.equal(h.call('addMinutes', { token: t, minutes: 5 }).entries['2027-03-10'], 15);
  assert.equal(h.call('addMinutes', { token: t, minutes: -15 }).entries['2027-03-10'], undefined);
  assert.equal(h.call('addMinutes', { token: t, minutes: 7 }).entries['2027-03-10'], 7);
  assert.equal(h.rows('Entries').length, 1);
  // A row changed outside the app (by hand in the Sheet) is seen on the next request.
  const sh = h.sheet('Entries');
  sh.data[1][sh.data[0].indexOf('minutes')] = '40';
  assert.equal(h.call('state', { token: t }).entries['2027-03-10'], 40);
});
