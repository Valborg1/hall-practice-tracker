// Code.gs running against an in-memory Sheet. Today is Wed 2027-03-10 unless a test moves the clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, scriptedUi } = require('./fake-apps-script.js');

const SPRING = { name: 'Spring Voice', start: '2027-03-01', end: '2027-05-21' };

// A server with one admin (logged in) and one running class.
function world(cls = SPRING) {
  const h = load();
  h.ctx.createOrUpdateAdmin('Ms Hall', 'teacher1');
  const admin = h.call('login', { username: 'Ms Hall', password: 'teacher1' });
  assert.ok(admin.ok, admin.error);
  const created = h.call('createClass', { token: admin.token, ...cls });
  assert.ok(created.ok, created.error);
  const klass = created.classes.find(c => c.id === created.created);
  h.log.length = 0;
  return { h, adminToken: admin.token, klass };
}

function join(h, code, username, extra = {}) {
  return h.call('register', { code, username, password: 'secret1', goalType: 'daily', goal: 30, voicePart: 'Soprano', ...extra });
}

function student(w, name = 'Maya R.', extra) {
  const r = join(w.h, w.klass.code, name, extra);
  assert.ok(r.ok, r.error);
  return r.token;
}

const goalsOf = (h, name) => h.rows('Goals').filter(r => r.username === name).map(r => `${r.from} ${r.type} ${r.goal}`).sort();

// ===== info and class codes =====
test('info needs no login and reports the studio and limits', () => {
  const { h } = world();
  const r = h.call('info');
  assert.equal(r.today, '2027-03-10');
  assert.equal(r.config.studioName, 'Practice Tracker');
  assert.equal(r.config.maxDailyMinutes, 720);
  assert.ok(r.config.voiceParts.includes('Mezzo-soprano'));
});

test('classByCode: valid code in any case; unknown code', () => {
  const { h, klass } = world();
  const r = h.call('classByCode', { code: ` ${klass.code.toLowerCase()} ` });
  assert.ok(r.ok);
  assert.equal(r.class.name, 'Spring Voice');
  assert.equal(r.open, true);
  const bad = h.call('classByCode', { code: 'ZZZZZZ' });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /class code isn’t right/);
});

// ===== register =====
test('register: bad code, ended class, before the start, duplicate name with hint', () => {
  const w = world();
  assert.match(join(w.h, 'NOPE99', 'Maya').error, /class code isn’t right/);

  const ended = w.h.call('createClass', { token: w.adminToken, name: 'Fall', start: '2026-09-01', end: '2026-12-01' });
  const fall = ended.classes.find(c => c.id === ended.created);
  assert.equal(join(w.h, fall.code, 'Maya').error, 'This class has finished.');

  const later = w.h.call('createClass', { token: w.adminToken, name: 'Summer', start: '2027-06-01', end: '2027-08-01' });
  const summer = later.classes.find(c => c.id === later.created);
  const early = join(w.h, summer.code, 'Theo');
  assert.ok(early.ok, early.error);
  assert.equal(early.me.joined, '2027-03-10');
  assert.deepEqual(goalsOf(w.h, 'Theo'), ['2027-06-01 daily 30']); // first goal starts with the class

  assert.ok(join(w.h, w.klass.code, 'Emma').ok);
  const dup = join(w.h, w.klass.code, '  EMMA ');
  assert.equal(dup.ok, false);
  assert.equal(dup.code, 'TAKEN');
  assert.match(dup.error, /Try EMMA 2 or add your last initial/);
});

test('register: goal ranges for both types, voice part, password, name', () => {
  const { h, klass } = world();
  const c = klass.code;
  assert.match(join(h, c, 'A1', { goal: 0 }).error, /daily goal must be a whole number of minutes from 1 to 720/);
  assert.match(join(h, c, 'A2', { goal: 721 }).error, /from 1 to 720/);
  assert.match(join(h, c, 'A3', { goal: 2.5 }).error, /whole number/);
  assert.ok(join(h, c, 'A4', { goal: 720 }).ok);
  assert.match(join(h, c, 'A5', { goalType: 'weekly', goal: 5041 }).error, /weekly goal must be .* from 1 to 5040/);
  assert.ok(join(h, c, 'A6', { goalType: 'weekly', goal: 5040 }).ok);
  assert.match(join(h, c, 'A7', { goalType: 'monthly' }).error, /daily or weekly/);
  assert.match(join(h, c, 'A8', { voicePart: 'Countertenor' }).error, /voice part/);
  assert.ok(join(h, c, 'A9', { voicePart: '' }).ok);
  assert.match(join(h, c, 'A10', { password: '12345' }).error, /at least 6/);
  assert.match(join(h, c, 'X').error, /2 to 20/);
  assert.match(join(h, c, '=SUM(A1)').error, /letters, numbers/);
});

test('register writes the Users row and the first Goals row, and logs in', () => {
  const w = world();
  const r = join(w.h, w.klass.code, 'Maya R.', { goalType: 'weekly', goal: 150, voicePart: 'Alto' });
  assert.ok(r.token);
  const u = w.h.rows('Users').find(x => x.username === 'Maya R.');
  assert.equal(u.role, 'student');
  assert.equal(u.classId, w.klass.id);
  assert.equal(u.voicePart, 'Alto');
  assert.equal(u.joined, '2027-03-10');
  assert.equal(u.rounds, '1000');
  assert.equal(u.dailyGoal, undefined);
  assert.deepEqual(goalsOf(w.h, 'Maya R.'), ['2027-03-01 weekly 150']);
  assert.equal(r.me.role, 'student');
  assert.equal(r.class.name, 'Spring Voice');
});

// ===== roles and scoping =====
test('a student calling any admin action is refused', () => {
  const w = world();
  const token = student(w);
  student(w, 'Theo');
  for (const action of ['classData', 'createClass', 'updateClass', 'adminSaveEntry', 'adminDeleteEntry', 'adminResetPassword', 'adminRemoveStudent']) {
    const r = w.h.call(action, { token, id: w.klass.id, username: 'Theo', name: 'X', start: '2027-01-01', end: '2027-02-01', date: '2027-03-09', minutes: 5, newPassword: 'abcdef' });
    assert.equal(r.ok, false, action);
    assert.equal(r.error, 'Only an admin can do that.', action);
  }
  assert.equal(w.h.rows('Users').length, 3);
  assert.equal(w.h.rows('Classes').length, 1);
});

test('an admin calling a student-only action gets a clear error', () => {
  const w = world();
  for (const action of ['addMinutes', 'saveEntry', 'deleteEntry', 'setGoal', 'updateProfile']) {
    const r = w.h.call(action, { token: w.adminToken, minutes: 10, date: '2027-03-09', type: 'daily', goal: 10 });
    assert.equal(r.ok, false, action);
    assert.match(r.error, /Admin accounts don’t keep a practice log/, action);
  }
});

test("a student's state holds only their own data", () => {
  const w = world();
  const maya = student(w, 'Maya R.');
  const theo = student(w, 'Theo');
  w.h.call('addMinutes', { token: theo, minutes: 45 });
  w.h.call('addMinutes', { token: maya, minutes: 20 });
  const s = w.h.call('state', { token: maya });
  assert.deepEqual(Object.keys(s).sort(), ['class', 'config', 'entries', 'goals', 'me', 'ok', 'today']);
  assert.deepEqual(s.entries, { '2027-03-10': 20 });
  assert.equal(s.me.username, 'Maya R.');
  assert.doesNotMatch(JSON.stringify(s), /Theo|45/);
});

test('admin state lists classes with counts and the active/inactive split', () => {
  const w = world();
  student(w, 'Maya R.');
  student(w, 'Theo');
  w.h.call('createClass', { token: w.adminToken, name: 'Fall', start: '2026-09-01', end: '2026-12-01' });
  w.h.call('createClass', { token: w.adminToken, name: 'Summer', start: '2027-06-01', end: '2027-08-01' });
  w.h.call('createClass', { token: w.adminToken, name: 'Ends today', start: '2027-01-01', end: '2027-03-10' });
  const s = w.h.call('state', { token: w.adminToken });
  assert.equal(s.me.role, 'admin');
  const by = Object.fromEntries(s.classes.map(c => [c.name, c]));
  assert.equal(by['Spring Voice'].studentCount, 2);
  assert.equal(by['Spring Voice'].active, true);
  assert.equal(by.Summer.active, true);           // upcoming counts as active
  assert.equal(by['Ends today'].active, true);    // active through its last day
  assert.equal(by.Fall.active, false);
  assert.equal(s.users, undefined);
});

test('classData needs an admin and returns one class with its students', () => {
  const w = world();
  const maya = student(w, 'Maya R.');
  w.h.call('addMinutes', { token: maya, minutes: 25 });
  const other = w.h.call('createClass', { token: w.adminToken, name: 'Other', start: '2027-03-01', end: '2027-04-01' });
  join(w.h, other.classes.find(c => c.name === 'Other').code, 'Zed');

  assert.equal(w.h.call('classData', { token: maya, id: w.klass.id }).error, 'Only an admin can do that.');
  assert.equal(w.h.call('classData', { id: w.klass.id }).code, 'AUTH');
  const d = w.h.call('classData', { token: w.adminToken, id: w.klass.id });
  assert.equal(d.class.name, 'Spring Voice');
  assert.deepEqual(d.students.map(s => s.username), ['Maya R.']);
  assert.deepEqual(d.students[0].entries, { '2027-03-10': 25 });
  assert.deepEqual(d.students[0].goals, [{ from: '2027-03-01', type: 'daily', goal: 30 }]);
  assert.match(w.h.call('classData', { token: w.adminToken, id: 'nope' }).error, /doesn’t exist/);
});

// ===== entries =====
test('addMinutes adds to today, undoes with a negative, and caps the day', () => {
  const w = world();
  const t = student(w);
  const a = w.h.call('addMinutes', { token: t, minutes: 20 });
  assert.deepEqual(a.added, { date: '2027-03-10', minutes: 20, before: 0, after: 20 });
  const b = w.h.call('addMinutes', { token: t, minutes: 90 });
  assert.equal(b.entries['2027-03-10'], 110);
  const undo = w.h.call('addMinutes', { token: t, minutes: -90 });
  assert.equal(undo.entries['2027-03-10'], 20);
  assert.match(w.h.call('addMinutes', { token: t, minutes: 701 }).error, /at most 12 hours/);
  assert.match(w.h.call('addMinutes', { token: t, minutes: 0 }).error, /whole number of minutes/);
  assert.match(w.h.call('addMinutes', { token: t, minutes: '1.5' }).error, /whole number of minutes/);
  const gone = w.h.call('addMinutes', { token: t, minutes: -20 });
  assert.deepEqual(gone.entries, {});
  assert.equal(w.h.rows('Entries').length, 0);
});

test('addMinutes uses the server date and the class window', () => {
  const later = world({ name: 'Summer', start: '2027-06-01', end: '2027-08-01' });
  const t = student(later);
  assert.match(later.h.call('addMinutes', { token: t, minutes: 10 }).error, /Your class starts Tue, Jun 1/);

  const w = world();
  const t2 = student(w);
  w.h.setToday('2027-05-22');
  assert.equal(w.h.call('addMinutes', { token: t2, minutes: 10 }).error, 'This class has ended.');
  w.h.setNow('2027-05-22T04:30:00Z'); // still May 21 in Chicago
  assert.equal(w.h.call('addMinutes', { token: t2, minutes: 10 }).added.date, '2027-05-21');
});

test('saveEntry and deleteEntry: dates outside the class and future dates are refused', () => {
  const w = world();
  const t = student(w);
  assert.match(w.h.call('saveEntry', { token: t, date: '2027-02-28', minutes: 10 }).error, /between Mon, Mar 1 and Fri, May 21/);
  assert.match(w.h.call('saveEntry', { token: t, date: '2027-03-11', minutes: 10 }).error, /future/);
  assert.match(w.h.call('saveEntry', { token: t, date: '2027-02-30', minutes: 10 }).error, /valid date/);
  assert.match(w.h.call('saveEntry', { token: t, date: '2027-03-09', minutes: 721 }).error, /0 to 720/);
  const ok = w.h.call('saveEntry', { token: t, date: '2027-03-02', minutes: 40 }); // backfill before joining is allowed
  assert.deepEqual(ok.entries, { '2027-03-02': 40 });
  const again = w.h.call('saveEntry', { token: t, date: '2027-03-02', minutes: 15 });
  assert.deepEqual(again.entries, { '2027-03-02': 15 });
  assert.equal(w.h.rows('Entries').length, 1);
  const del = w.h.call('deleteEntry', { token: t, date: '2027-03-02' });
  assert.deepEqual(del.entries, {});
});

// ===== goals =====
test('setGoal: an amount change applies today and setting again replaces it', () => {
  const w = world();
  const t = student(w);
  w.h.call('setGoal', { token: t, type: 'daily', goal: 40 });
  w.h.call('setGoal', { token: t, type: 'daily', goal: 45 });
  assert.deepEqual(goalsOf(w.h, 'Maya R.'), ['2027-03-01 daily 30', '2027-03-10 daily 45']);
  w.h.call('setGoal', { token: t, type: 'daily', goal: 30 }); // back to the goal they had
  assert.deepEqual(goalsOf(w.h, 'Maya R.'), ['2027-03-01 daily 30']);
});

test('setGoal: a type change starts next Sunday; a later choice replaces the pending one', () => {
  const w = world();
  const t = student(w);
  w.h.setToday('2027-03-17'); // Wednesday, after the join day
  const r = w.h.call('setGoal', { token: t, type: 'weekly', goal: 150 });
  assert.deepEqual(r.goals, [{ from: '2027-03-01', type: 'daily', goal: 30 }, { from: '2027-03-21', type: 'weekly', goal: 150 }]);
  w.h.call('setGoal', { token: t, type: 'weekly', goal: 200 });
  assert.deepEqual(goalsOf(w.h, 'Maya R.'), ['2027-03-01 daily 30', '2027-03-21 weekly 200']);
  w.h.call('setGoal', { token: t, type: 'daily', goal: 30 }); // changed their mind: nothing pending
  assert.deepEqual(goalsOf(w.h, 'Maya R.'), ['2027-03-01 daily 30']);
});

test('setGoal: an amount change earlier today survives a type change', () => {
  const w = world();
  const t = student(w);
  w.h.setToday('2027-03-17');
  w.h.call('setGoal', { token: t, type: 'daily', goal: 40 });
  w.h.call('setGoal', { token: t, type: 'weekly', goal: 200 });
  assert.deepEqual(goalsOf(w.h, 'Maya R.'), ['2027-03-01 daily 30', '2027-03-17 daily 40', '2027-03-21 weekly 200']);
});

test('setGoal: on a Sunday a type change starts today', () => {
  const w = world();
  const t = student(w);
  w.h.setToday('2027-03-14');
  w.h.call('setGoal', { token: t, type: 'weekly', goal: 150 });
  assert.deepEqual(goalsOf(w.h, 'Maya R.'), ['2027-03-01 daily 30', '2027-03-14 weekly 150']);
});

test('setGoal: refused when next Sunday is after the class ends, and after the class', () => {
  const w = world();
  const t = student(w);
  w.h.setToday('2027-05-19'); // Wed; next Sunday is May 23, the class ends May 21
  assert.match(w.h.call('setGoal', { token: t, type: 'weekly', goal: 150 }).error, /ends before next Sunday/);
  assert.ok(w.h.call('setGoal', { token: t, type: 'daily', goal: 20 }).ok); // the amount can still change
  w.h.setToday('2027-05-22');
  assert.equal(w.h.call('setGoal', { token: t, type: 'daily', goal: 25 }).error, 'This class has ended.');
});

test('setGoal: before the record starts (and on its first day) any change applies from the record start', () => {
  const later = world({ name: 'Summer', start: '2027-06-01', end: '2027-08-01' });
  const t = student(later);
  later.h.call('setGoal', { token: t, type: 'weekly', goal: 120 });
  assert.deepEqual(goalsOf(later.h, 'Maya R.'), ['2027-06-01 weekly 120']);

  const w = world(); // joined today, mid-class: the record starts today
  const t2 = student(w);
  w.h.call('setGoal', { token: t2, type: 'weekly', goal: 100 });
  assert.deepEqual(goalsOf(w.h, 'Maya R.'), ['2027-03-01 daily 30', '2027-03-10 weekly 100']);
});

test('updateProfile sets the voice part from the list', () => {
  const w = world();
  const t = student(w);
  assert.equal(w.h.call('updateProfile', { token: t, voicePart: 'Tenor' }).me.voicePart, 'Tenor');
  assert.match(w.h.call('updateProfile', { token: t, voicePart: 'Kazoo' }).error, /voice part/);
  assert.equal(w.h.call('updateProfile', { token: t, voicePart: '' }).me.voicePart, '');
});

// ===== classes =====
test('class validation: name, missing dates, end before start', () => {
  const w = world();
  const make = body => w.h.call('createClass', { token: w.adminToken, name: 'X', start: '2027-01-01', end: '2027-02-01', ...body });
  assert.equal(make({ name: '  ' }).error, 'Give the class a name.');
  assert.equal(make({ start: '' }).error, 'Pick a start date.');
  assert.equal(make({ end: '2027-02-30' }).error, 'Pick an end date.');
  assert.equal(make({ end: '2026-12-31' }).error, 'The end date must be on or after the start date.');
  assert.ok(make({ end: '2027-01-01' }).ok); // a one-day class is fine
  const f = make({ name: '=HYPERLINK("x")' });
  assert.ok(f.classes.some(c => c.name === 'HYPERLINK("x")'));
});

test('join codes use the safe alphabet and are regenerated on collision', () => {
  const w = world();
  assert.match(w.klass.code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
  const M = w.h.eval('Math');
  const realRandom = M.random;
  const seq = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
  M.random = () => (seq.length ? seq.shift() : 0.9);
  try {
    const a = w.h.call('createClass', { token: w.adminToken, name: 'A', start: '2027-01-01', end: '2027-02-01' });
    const b = w.h.call('createClass', { token: w.adminToken, name: 'B', start: '2027-01-01', end: '2027-02-01' });
    assert.equal(a.classes.find(c => c.name === 'A').code, 'AAAAAA');
    assert.equal(b.classes.find(c => c.name === 'B').code, 'SSSSSS');
  } finally {
    M.random = realRandom;
  }
});

test('updateClass: shrinking the dates hides entries without deleting them', () => {
  const w = world();
  const t = student(w);
  w.h.call('saveEntry', { token: t, date: '2027-03-02', minutes: 40 });
  w.h.call('saveEntry', { token: t, date: '2027-03-09', minutes: 10 });
  const u = w.h.call('updateClass', { token: w.adminToken, id: w.klass.id, name: 'Spring Voice', start: '2027-03-05', end: '2027-05-21' });
  assert.ok(u.ok, u.error);
  assert.deepEqual(w.h.call('state', { token: t }).entries, { '2027-03-09': 10 });
  assert.equal(w.h.rows('Entries').length, 2);
  w.h.call('updateClass', { token: w.adminToken, id: w.klass.id, name: 'Spring Voice', start: '2027-03-01', end: '2027-05-21' });
  assert.deepEqual(w.h.call('state', { token: t }).entries, { '2027-03-02': 40, '2027-03-09': 10 });
  assert.match(w.h.call('updateClass', { token: w.adminToken, id: 'nope', name: 'X', start: '2027-01-01', end: '2027-01-02' }).error, /doesn’t exist/);
});

// ===== admin tools =====
test('admin tools work on students only', () => {
  const w = world();
  const t = student(w);
  const save = w.h.call('adminSaveEntry', { token: w.adminToken, username: 'maya r.', date: '2027-03-08', minutes: 35 });
  assert.deepEqual(save.students[0].entries, { '2027-03-08': 35 });
  assert.match(w.h.call('adminSaveEntry', { token: w.adminToken, username: 'Maya R.', date: '2027-03-11', minutes: 5 }).error, /future/);
  const del = w.h.call('adminDeleteEntry', { token: w.adminToken, username: 'Maya R.', date: '2027-03-08' });
  assert.deepEqual(del.students[0].entries, {});

  assert.ok(w.h.call('adminResetPassword', { token: w.adminToken, username: 'Maya R.', newPassword: 'newpass' }).ok);
  assert.equal(w.h.call('state', { token: t }).code, 'AUTH'); // signed out everywhere
  assert.ok(w.h.call('login', { username: 'Maya R.', password: 'newpass' }).ok);
  assert.match(w.h.call('adminResetPassword', { token: w.adminToken, username: 'Maya R.', newPassword: '123' }).error, /at least 6/);

  for (const action of ['adminSaveEntry', 'adminResetPassword', 'adminRemoveStudent']) {
    const r = w.h.call(action, { token: w.adminToken, username: 'Ms Hall', date: '2027-03-08', minutes: 5, newPassword: 'abcdef' });
    assert.equal(r.error, 'That student doesn’t exist.', action);
  }

  w.h.call('addMinutes', { token: w.h.call('login', { username: 'Maya R.', password: 'newpass' }).token, minutes: 10 });
  const gone = w.h.call('adminRemoveStudent', { token: w.adminToken, username: 'Maya R.' });
  assert.deepEqual(gone.students, []);
  for (const name of ['Users', 'Entries', 'Goals', 'Sessions']) {
    assert.ok(!w.h.rows(name).some(r => r.username === 'Maya R.'), name);
  }
});

// ===== passwords and sessions =====
test('changePassword: wrong current, short new, other sessions signed out', () => {
  const w = world();
  const t1 = student(w);
  const t2 = w.h.call('login', { username: 'Maya R.', password: 'secret1' }).token;
  assert.equal(w.h.call('changePassword', { token: t1, current: 'nope', next: 'better1' }).error, 'Your current password isn’t right.');
  assert.match(w.h.call('changePassword', { token: t1, current: 'secret1', next: 'abc' }).error, /at least 6/);
  assert.ok(w.h.call('changePassword', { token: t1, current: 'secret1', next: 'better1' }).ok);
  assert.ok(w.h.call('state', { token: t1 }).ok);              // this device stays in
  assert.equal(w.h.call('state', { token: t2 }).code, 'AUTH'); // the other one is out
  assert.equal(w.h.call('login', { username: 'Maya R.', password: 'secret1' }).ok, false);
  assert.ok(w.h.call('login', { username: 'Maya R.', password: 'better1' }).ok);
  assert.ok(w.h.call('changePassword', { token: w.adminToken, current: 'teacher1', next: 'teacher2' }).ok); // admins too
});

test('logout ends the session', () => {
  const w = world();
  const t = student(w);
  assert.ok(w.h.call('logout', { token: t }).ok);
  assert.equal(w.h.call('state', { token: t }).code, 'AUTH');
});

test('sessions expire after 90 days, and login prunes expired ones', () => {
  const w = world();
  const old = student(w);
  w.h.advance(89 * 86400000);
  assert.ok(w.h.call('state', { token: old }).ok);
  w.h.advance(2 * 86400000);
  assert.equal(w.h.call('state', { token: old }).code, 'AUTH');
  assert.ok(w.h.rows('Sessions').some(r => r.token === old)); // reads don't prune
  w.h.call('login', { username: 'Maya R.', password: 'secret1' });
  assert.ok(!w.h.rows('Sessions').some(r => r.token === old));
});

test('the 6th failed login in 15 minutes is refused even with the right password', () => {
  const w = world();
  student(w);
  for (let i = 0; i < 5; i++) assert.equal(w.h.call('login', { username: 'Maya R.', password: 'wrong' }).error, 'Wrong name or password.');
  const locked = w.h.call('login', { username: 'maya r.', password: 'secret1' });
  assert.equal(locked.ok, false);
  assert.match(locked.error, /Too many tries. Wait 15 minutes/);
  w.h.advance(15 * 60000 + 1000);
  assert.ok(w.h.call('login', { username: 'Maya R.', password: 'secret1' }).ok);
});

test('a successful login or an admin reset clears the failure count', () => {
  const w = world();
  student(w);
  for (let i = 0; i < 4; i++) w.h.call('login', { username: 'Maya R.', password: 'wrong' });
  assert.ok(w.h.call('login', { username: 'Maya R.', password: 'secret1' }).ok);
  for (let i = 0; i < 4; i++) w.h.call('login', { username: 'Maya R.', password: 'wrong' });
  assert.ok(w.h.call('login', { username: 'Maya R.', password: 'secret1' }).ok); // count was cleared

  for (let i = 0; i < 5; i++) w.h.call('login', { username: 'Maya R.', password: 'wrong' });
  assert.match(w.h.call('login', { username: 'Maya R.', password: 'secret1' }).error, /Too many tries/);
  w.h.call('adminResetPassword', { token: w.adminToken, username: 'Maya R.', newPassword: 'fresh1' });
  assert.ok(w.h.call('login', { username: 'Maya R.', password: 'fresh1' }).ok);
});

test("the hash uses the row's own rounds", () => {
  const w = world();
  student(w);
  const salt = 'salty';
  const hash = w.h.ctx.hashPassword('oldpass', salt, 3);
  const sh = w.h.sheet('Users');
  const headers = sh.data[0];
  const row = sh.data.find(r => r[headers.indexOf('username')] === 'Maya R.');
  row[headers.indexOf('passwordHash')] = hash;
  row[headers.indexOf('salt')] = salt;
  row[headers.indexOf('rounds')] = '3';
  assert.ok(w.h.call('login', { username: 'Maya R.', password: 'oldpass' }).ok);
  row[headers.indexOf('rounds')] = '';  // a row with no rounds uses the old default of 200
  row[headers.indexOf('passwordHash')] = w.h.ctx.hashPassword('oldpass', salt, 200);
  assert.ok(w.h.call('login', { username: 'Maya R.', password: 'oldpass' }).ok);
});

// ===== locking =====
test('reads never take the lock', () => {
  const w = world();
  const t = student(w);
  w.h.log.length = 0;
  w.h.call('info');
  w.h.call('classByCode', { code: w.klass.code });
  w.h.call('state', { token: t });
  w.h.call('state', { token: w.adminToken });
  w.h.call('classData', { token: w.adminToken, id: w.klass.id });
  assert.deepEqual(w.h.log, []);
});

test('writes release the lock before the reply is built', () => {
  const w = world();
  const t = student(w);
  const seen = [];
  for (const name of ['studentState', 'adminState', 'classData', 'stateFor']) {
    const real = w.h.ctx[name];
    w.h.ctx[name] = function (...args) { seen.push([name, w.h.lockHeld]); return real.apply(this, args); };
  }
  w.h.log.length = 0;
  w.h.call('addMinutes', { token: t, minutes: 5 });
  w.h.call('saveEntry', { token: t, date: '2027-03-09', minutes: 5 });
  w.h.call('setGoal', { token: t, type: 'daily', goal: 25 });
  w.h.call('updateProfile', { token: t, voicePart: 'Bass' });
  w.h.call('createClass', { token: w.adminToken, name: 'B', start: '2027-01-01', end: '2027-02-01' });
  w.h.call('adminSaveEntry', { token: w.adminToken, username: 'Maya R.', date: '2027-03-08', minutes: 5 });
  w.h.call('login', { username: 'Maya R.', password: 'secret1' });
  join(w.h, w.klass.code, 'Theo');
  assert.ok(seen.length >= 8); // login and register build the reply through stateFor
  assert.ok(seen.every(([, held]) => held === false), JSON.stringify(seen));
  assert.equal(w.h.log.filter(e => e === 'acquire').length, 8);
  assert.equal(w.h.log.filter(e => e === 'release').length, 8);
  assert.equal(w.h.lockHeld, false);
});

test('a failed write still releases the lock', () => {
  const w = world();
  const t = student(w);
  w.h.call('addMinutes', { token: t, minutes: 700 });
  assert.equal(w.h.call('addMinutes', { token: t, minutes: 30 }).ok, false);
  assert.equal(w.h.lockHeld, false);
});

// ===== the Sheet =====
test('normalize handles Date and Number cells', () => {
  const w = world();
  const t = student(w);
  w.h.call('saveEntry', { token: t, date: '2027-03-09', minutes: 20 });
  const sh = w.h.sheet('Entries');
  const [headers, row] = sh.data;
  row[headers.indexOf('date')] = new Date('2027-03-09T06:00:00Z'); // midnight in Chicago, as a Sheet would store it
  row[headers.indexOf('minutes')] = 20;
  assert.deepEqual(w.h.call('state', { token: t }).entries, { '2027-03-09': 20 });
  assert.equal(w.h.ctx.normalize(new Date('2027-03-09T15:30:00Z')), '2027-03-09T15:30:00.000Z');
  assert.equal(w.h.ctx.normalize(null), '');
  assert.equal(w.h.ctx.normalize(42), '42');
});

test('columns are found by header name, in any order', () => {
  const h = load();
  const ss = h.ss;
  ss.insertSheet('Users').appendRow(['createdAt', 'role', 'joined', 'username', 'classId', 'salt', 'voicePart', 'passwordHash', 'rounds']);
  ss.insertSheet('Goals').appendRow(['goal', 'type', 'username', 'updatedAt', 'from']);
  ss.insertSheet('Entries').appendRow(['minutes', 'updatedAt', 'date']); // username is missing: it gets added
  h.ctx.createOrUpdateAdmin('Ms Hall', 'teacher1');
  const admin = h.call('login', { username: 'Ms Hall', password: 'teacher1' });
  const made = h.call('createClass', { token: admin.token, ...SPRING });
  const r = join(h, made.classes[0].code, 'Maya R.');
  assert.ok(r.ok, r.error);
  const a = h.call('addMinutes', { token: r.token, minutes: 15 });
  assert.deepEqual(a.entries, { '2027-03-10': 15 });
  assert.deepEqual(h.sheet('Entries').data[0], ['minutes', 'updatedAt', 'date', 'username']);
  const u = h.rows('Users').find(x => x.username === 'Maya R.');
  assert.equal(u.role, 'student');
  assert.equal(u.voicePart, 'Soprano');
  assert.deepEqual(goalsOf(h, 'Maya R.'), ['2027-03-01 daily 30']);
});

test('setup creates every tab with a frozen header', () => {
  const h = load();
  h.ctx.setup();
  for (const name of ['Classes', 'Users', 'Entries', 'Goals', 'Sessions']) {
    assert.ok(h.sheet(name), name);
    assert.equal(h.sheet(name).frozen, 1);
  }
  assert.deepEqual(Array.from(h.sheet('Users').data[0]), ['username', 'passwordHash', 'salt', 'rounds', 'role', 'classId', 'voicePart', 'joined', 'createdAt']);
});

// ===== the Sheet menu =====
test('setAdminLogin creates an admin, updates one, and needs the Sheet UI', () => {
  const h = load();
  assert.throws(() => h.ctx.setAdminLogin(), /Run this from the Sheet’s Practice Tracker menu/);

  const ui = scriptedUi(['Ms Hall', 'teacher1']);
  h.setUi(ui);
  h.ctx.setAdminLogin();
  assert.match(ui.alerts[0], /Created admin “Ms Hall”/);
  const first = h.call('login', { username: 'ms hall', password: 'teacher1' });
  assert.equal(first.me.role, 'admin');

  const ui2 = scriptedUi(['MS HALL', 'teacher2']);
  h.setUi(ui2);
  h.ctx.setAdminLogin();
  assert.match(ui2.alerts[0], /Updated the password for admin “Ms Hall”/);
  assert.equal(h.call('state', { token: first.token }).code, 'AUTH'); // old sessions end
  assert.ok(h.call('login', { username: 'Ms Hall', password: 'teacher2' }).ok);
  assert.equal(h.rows('Users').length, 1);

  const ui3 = scriptedUi(['Ms Hall', '123']);
  h.setUi(ui3);
  h.ctx.setAdminLogin();
  assert.match(ui3.alerts[0], /at least 6/);

  const ui4 = scriptedUi([null]);
  h.setUi(ui4);
  h.ctx.setAdminLogin();
  assert.deepEqual(ui4.alerts, []); // cancelled
});

test("setAdminLogin won't turn a student into an admin", () => {
  const w = world();
  student(w);
  assert.throws(() => w.h.ctx.createOrUpdateAdmin('Maya R.', 'whatever'), /is a student account/);
});

test('onOpen adds the Practice Tracker menu', () => {
  const h = load();
  const ui = scriptedUi([]);
  h.setUi(ui);
  h.ctx.onOpen();
  assert.deepEqual(ui.alerts, ['menu']);
});

test('unknown actions and bad JSON get a clean error', () => {
  const w = world();
  assert.equal(w.h.call('dance', { token: w.adminToken }).error, 'Unknown action.');
  const out = JSON.parse(w.h.ctx.doPost({ postData: { contents: '{nope' } }).getContent());
  assert.equal(out.ok, false);
  assert.equal(out.error, 'The server had a problem. Try again.');
});
