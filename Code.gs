/**
 * Practice Tracker: backend
 * Paste this into Extensions > Apps Script in a fresh Google Sheet.
 * Reload the Sheet, then use the "Practice Tracker" menu: "Set up sheets", then "Set admin login".
 * Deploy as a web app (see README). After any change to this file:
 * Deploy > Manage deployments > Edit > Version: New version.
 */

// ===== Settings =====
const STUDIO_NAME = 'Practice Tracker';    // shown in the app header, e.g. "Ms. Hall's Voice Studio"
const TIME_ZONE = 'America/Chicago';       // everyone's dates follow this time zone
const MAX_DAILY_MINUTES = 720;             // most minutes one day can hold (12 hours)
const MAX_DAILY_GOAL = 720;                // largest daily goal, in minutes
const MAX_WEEKLY_GOAL = 5040;              // largest weekly goal, in minutes
const SESSION_DAYS = 90;                   // a login lasts this many days
const LOGIN_TRIES = 5;                     // failed logins allowed per email...
const LOGIN_WINDOW_MINUTES = 15;           // ...in this many minutes
const HASH_ROUNDS = 250;                   // for new passwords; ~270 ms on Apps Script (timeHashing, 2026-12-06)
const FAKE_TODAY = '';                     // for testing only, e.g. '2027-03-10'. Leave '' for the real date.

const VOICE_PARTS = ['Soprano', 'Mezzo-soprano', 'Alto', 'Tenor', 'Baritone', 'Bass', 'Not sure yet'];
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L

// Columns are found by header name, so their order in the Sheet doesn't matter.
const SHEETS = {
  Classes: ['id', 'name', 'code', 'start', 'end', 'createdAt'],
  // One email can have several accounts (siblings, past classes). The password picks which.
  Users: ['id', 'email', 'firstName', 'lastName', 'passwordHash', 'salt', 'rounds', 'role', 'classId', 'voicePart', 'joined', 'createdAt'],
  Entries: ['userId', 'date', 'minutes', 'updatedAt'],
  Goals: ['userId', 'from', 'type', 'goal', 'updatedAt'],   // type is daily or weekly
  Sessions: ['token', 'userId', 'createdAt']
};

// ===== Sheet menu =====
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Practice Tracker')
    .addItem('Set up sheets', 'setup')
    .addItem('Set admin login', 'setAdminLogin')
    .addToUi();
}

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(name => ensureSheet(ss, name, SHEETS[name]));
}

// Creates or updates an admin. Run it from the Sheet menu: it needs the Sheet's dialogs.
function setAdminLogin() {
  let ui;
  try { ui = SpreadsheetApp.getUi(); } catch (_) { ui = null; }
  if (!ui) throw new Error('Run this from the Sheet’s Practice Tracker menu, not the script editor.');
  const ask = text => {
    const r = ui.prompt('Set admin login', text, ui.ButtonSet.OK_CANCEL);
    return r.getSelectedButton() === ui.Button.OK ? r.getResponseText() : null;
  };
  const email = ask('Admin email (used to log in):');
  if (email === null) return;
  const first = ask('First name:');
  if (first === null) return;
  const last = ask('Last name:');
  if (last === null) return;
  const pw = ask('Password (at least 6 characters):');
  if (pw === null) return;
  try {
    ui.alert(createOrUpdateAdmin(email, first, last, pw));
  } catch (err) {
    ui.alert(err.userMessage || String(err));
  }
}

// Run again with the same email to change that admin's name or password. It also logs them out
// everywhere and clears a "Too many tries" lock on that email.
function createOrUpdateAdmin(email, firstName, lastName, password) {
  const mail = cleanEmail(email);
  const names = { firstName: cleanName(firstName, 'first'), lastName: cleanName(lastName, 'last') };
  const pw = checkPassword(password);
  const msg = withLock(() => {
    const existing = usersByEmail(mail).find(u => u.role === 'admin');
    const salt = Utilities.getUuid();
    const secret = Object.assign({ passwordHash: hashPassword(pw, salt, HASH_ROUNDS), salt: salt, rounds: HASH_ROUNDS }, names);
    if (existing) {
      updateRow('Users', existing._row, secret);
      deleteRowsWhere('Sessions', r => r.userId === existing.id);
      return 'Updated admin ' + mail + '.';
    }
    appendObj('Users', Object.assign({
      id: newUserId(), email: mail, role: 'admin', classId: '', voicePart: '', joined: today(), createdAt: now().toISOString()
    }, secret));
    return 'Created admin ' + mail + '. Log in to the app with that email.';
  });
  clearLoginLock(mail);
  return msg;
}

// Times password hashing, to pick HASH_ROUNDS. Run it from the script editor and read the log:
// pick the largest value that stays under about 300 ms.
function timeHashing() {
  [200, 500, 1000, 2000, 4000].forEach(rounds => {
    const t = Date.now();
    hashPassword('practice', Utilities.getUuid(), rounds);
    console.log(rounds + ' rounds: ' + (Date.now() - t) + ' ms');
  });
}

// ===== Web endpoints =====
function doGet() {
  return ContentService.createTextOutput('Practice Tracker API is running.');
}

function doPost(e) {
  let out;
  forgetReads();
  try {
    out = handle(JSON.parse(e.postData.contents));
  } catch (err) {
    if (err && err.userMessage) {
      out = { ok: false, error: err.userMessage, code: err.code || '' };
    } else if (err && /lock/i.test(String(err.message))) {
      out = { ok: false, error: 'The app is busy. Try again in a moment.' };
    } else {
      console.error(err);
      out = { ok: false, error: 'The server had a problem. Try again.' };
    }
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// Reads take no lock. Writes take the lock, change the Sheet, let go, then build the reply.
function handle(req) {
  const action = String(req.action || '');
  if (action === 'info') return { ok: true, today: today(), config: config() };
  if (action === 'classByCode') return classByCode(req.code);
  if (action === 'register') return register(req);
  if (action === 'login') return login(req);

  const me = auth(req.token);
  switch (action) {
    case 'state':
      return stateFor(me.id);
    case 'logout':
      withLock(() => deleteRowsWhere('Sessions', r => r.token === String(req.token)));
      return { ok: true };
    case 'changePassword':
      withLock(() => changePassword(me.id, req.current, req.next, String(req.token)));
      return { ok: true };

    // Students
    case 'addMinutes': {
      requireStudent(me);
      const added = withLock(() => addMinutes(me.id, req.minutes));
      return Object.assign(studentState(me.id), { added: added });
    }
    case 'saveEntry':
      requireStudent(me);
      withLock(() => saveEntry(me.id, req.date, req.minutes));
      return studentState(me.id);
    case 'deleteEntry':
      requireStudent(me);
      withLock(() => saveEntry(me.id, req.date, 0));
      return studentState(me.id);
    case 'setGoal':
      requireStudent(me);
      withLock(() => setGoal(me.id, req.type, req.goal));
      return studentState(me.id);
    case 'updateProfile':
      requireStudent(me);
      withLock(() => updateProfile(me.id, req));
      return studentState(me.id);

    // Admins
    case 'classData':
      requireAdmin(me);
      return classData(req.id);
    case 'createClass': {
      requireAdmin(me);
      const id = withLock(() => createClass(req));
      return Object.assign(adminState(me.id), { created: id });
    }
    case 'updateClass':
      requireAdmin(me);
      withLock(() => updateClass(req));
      return adminState(me.id);
    case 'adminSaveEntry': {
      requireAdmin(me);
      const classId = withLock(() => saveEntry(mustFindStudent(req.userId).id, req.date, req.minutes));
      return classData(classId);
    }
    case 'adminDeleteEntry': {
      requireAdmin(me);
      const classId = withLock(() => saveEntry(mustFindStudent(req.userId).id, req.date, 0));
      return classData(classId);
    }
    case 'adminResetPassword':
      requireAdmin(me);
      withLock(() => resetPassword(mustFindStudent(req.userId).id, req.newPassword));
      return { ok: true };
    case 'adminRemoveStudent': {
      requireAdmin(me);
      const classId = withLock(() => removeStudent(mustFindStudent(req.userId).id));
      return classData(classId);
    }
  }
  fail('Unknown action.');
}

function withLock(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  forgetReads(); // another request may have written while we waited
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

// ===== Accounts =====
function classByCode(code) {
  const cls = findClassByCode(code);
  if (!cls) fail('That class code isn’t right. Check with your teacher.', 'CODE');
  return { ok: true, today: today(), config: config(), class: publicClass(cls), open: today() <= cls.end };
}

function register(req) {
  const cls = findClassByCode(req.code);
  if (!cls) fail('That class code isn’t right. Check with your teacher.', 'CODE');
  if (today() > cls.end) fail('This class has finished.', 'ENDED');
  const firstName = cleanName(req.firstName, 'first');
  const lastName = cleanName(req.lastName, 'last');
  const email = cleanEmail(req.email);
  const password = checkPassword(req.password);
  const type = checkGoalType(req.goalType);
  const goal = checkGoal(type, req.goal);
  const voicePart = checkVoicePart(req.voicePart);

  const made = withLock(() => {
    const mine = usersByEmail(email);
    if (mine.some(u => u.classId === cls.id && same(u.firstName, firstName) && same(u.lastName, lastName))) {
      fail('You’ve already joined ' + cls.name + ' with this email. Log in with your email and password.', 'JOINED');
    }
    // The password picks the account at login, so it can't match another live account on this email.
    // (Siblings sharing an email each use their own password.)
    if (mine.some(u => isLive(u) && passwordMatches(u, password))) {
      fail('Someone already uses that password with this email. Pick a different password.', 'PASSWORD');
    }
    const salt = Utilities.getUuid();
    const stamp = now().toISOString();
    const userId = newUserId();
    appendObj('Users', {
      id: userId, email: email, firstName: firstName, lastName: lastName,
      passwordHash: hashPassword(password, salt, HASH_ROUNDS), salt: salt, rounds: HASH_ROUNDS,
      role: 'student', classId: cls.id, voicePart: voicePart, joined: today(), createdAt: stamp
    });
    appendObj('Goals', { userId: userId, from: cls.start, type: type, goal: goal, updatedAt: stamp });
    return { id: userId, token: newSession(userId) };
  });
  return Object.assign(stateFor(made.id), { token: made.token });
}

// Every account on the email is tried; the password decides. If more than one matches:
// an admin first, then a class that hasn't ended, then the class that starts last.
function login(req) {
  const email = String(req.email || '').trim().toLowerCase();
  const key = loginKey(email);
  const cache = CacheService.getScriptCache();
  const tries = Number(cache.get(key)) || 0;
  if (tries >= LOGIN_TRIES) fail('Too many tries. Wait ' + LOGIN_WINDOW_MINUTES + ' minutes or ask your teacher to reset your password.', 'LIMIT');

  const password = String(req.password || '');
  const matches = usersByEmail(email).filter(u => passwordMatches(u, password));
  if (!matches.length) {
    cache.put(key, String(tries + 1), LOGIN_WINDOW_MINUTES * 60);
    fail('Wrong email or password.');
  }
  cache.remove(key);
  const user = matches.map(u => ({ u: u, rank: loginRank(u) })).sort((a, b) => {
    for (let i = 0; i < a.rank.length; i++) if (a.rank[i] !== b.rank[i]) return a.rank[i] < b.rank[i] ? 1 : -1;
    return 0;
  })[0].u;
  const token = withLock(() => {
    deleteRowsWhere('Sessions', r => expired(r.createdAt)); // prune old logins
    return newSession(user.id);
  });
  return Object.assign(stateFor(user.id), { token: token });
}

// Higher sorts first: admin, then a class that hasn't ended, then the latest class start.
function loginRank(u) {
  const cls = readRows('Classes').find(c => c.id === u.classId);
  return [u.role === 'admin' ? 1 : 0, isLive(u) ? 1 : 0, cls ? cls.start : '', u.createdAt || ''];
}

// An admin, or a student whose class hasn't ended.
function isLive(u) {
  if (u.role === 'admin') return true;
  const cls = readRows('Classes').find(c => c.id === u.classId);
  return !!cls && cls.end >= today();
}

function passwordMatches(user, password) {
  return hashPassword(String(password || ''), user.salt, Number(user.rounds) || 200) === user.passwordHash;
}

function loginKey(email) {
  return 'login:' + String(email || '').trim().toLowerCase();
}

function clearLoginLock(email) {
  CacheService.getScriptCache().remove(loginKey(email));
}

function newUserId() {
  return 'u' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

function newSession(userId) {
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  appendObj('Sessions', { token: token, userId: userId, createdAt: now().toISOString() });
  return token;
}

function expired(createdAt) {
  const t = Date.parse(createdAt);
  return !(t > 0) || now().getTime() - t > SESSION_DAYS * 86400000;
}

function auth(token) {
  if (!token) failAuth();
  const session = readRows('Sessions').find(r => r.token === String(token));
  if (!session || expired(session.createdAt)) failAuth();
  const user = findUser(session.userId);
  if (!user) failAuth();
  return user;
}

function hashPassword(password, salt, rounds) {
  let h = salt + ':' + password;
  for (let i = 0; i < rounds; i++) {
    h = Utilities.base64Encode(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8)
    );
  }
  return h;
}

function setPassword(user, password) {
  const salt = Utilities.getUuid();
  updateRow('Users', user._row, { passwordHash: hashPassword(password, salt, HASH_ROUNDS), salt: salt, rounds: HASH_ROUNDS });
}

// The new password can't match another live account on the same email (it picks the account).
function checkPasswordFree(user, password) {
  if (usersByEmail(user.email).some(u => u.id !== user.id && isLive(u) && passwordMatches(u, password))) {
    fail('Someone already uses that password with this email. Pick a different password.', 'PASSWORD');
  }
}

// Signs out the user's other sessions; the one in use stays.
function changePassword(userId, current, next, keepToken) {
  const user = findUser(userId);
  if (!passwordMatches(user, current)) fail('Your current password isn’t right.');
  const pw = checkPassword(next);
  checkPasswordFree(user, pw);
  setPassword(user, pw);
  deleteRowsWhere('Sessions', r => r.userId === userId && r.token !== keepToken);
}

function resetPassword(userId, newPassword) {
  const pw = checkPassword(newPassword);
  const user = findUser(userId);
  checkPasswordFree(user, pw);
  setPassword(user, pw);
  deleteRowsWhere('Sessions', r => r.userId === userId); // logs them out everywhere
  clearLoginLock(user.email);
}

// Names, email and voice part. Fields left out of the request keep their value.
function updateProfile(userId, req) {
  const user = findUser(userId);
  const change = {};
  if (req.firstName !== undefined) change.firstName = cleanName(req.firstName, 'first');
  if (req.lastName !== undefined) change.lastName = cleanName(req.lastName, 'last');
  if (req.email !== undefined) change.email = cleanEmail(req.email);
  if (req.voicePart !== undefined) change.voicePart = checkVoicePart(req.voicePart);
  const after = Object.assign({}, user, change);
  if (usersByEmail(after.email).some(u => u.id !== user.id && u.classId === user.classId &&
      same(u.firstName, after.firstName) && same(u.lastName, after.lastName))) {
    fail('Another account in your class already has that name and email.');
  }
  if (Object.keys(change).length) updateRow('Users', user._row, change);
}

// ===== Goals =====
// A change of amount applies today. A change of type (daily <-> weekly) starts next Sunday,
// so this week finishes under the old type; on a Sunday it starts today. Before the student's
// record starts (or on its first day), any change applies from the record start.
// Each call first drops changes that haven't started yet, so the latest choice wins.
function setGoal(userId, type, goal) {
  const user = findUser(userId);
  const cls = classOf(user);
  const t = checkGoalType(type);
  const g = checkGoal(t, goal);
  const day = today();
  if (day > cls.end) fail('This class has ended.');
  const rs = maxDate(cls.start, user.joined || cls.start);

  const mine = readRows('Goals').filter(r => r.userId === userId).sort(byFrom);
  const current = goalOn(mine.filter(r => r.from <= day), day);

  let from;
  if (day <= rs) from = rs;
  else if (current && current.type !== t) {
    from = weekdayOf(day) === 0 ? day : nextSunday(day);
    if (from > cls.end) fail('Your class ends before next Sunday, so your goal type can’t change now. You can still change the amount.');
  } else from = day;

  // Drop pending changes, and any change already starting on `from` (setting again replaces it).
  const drop = r => r.from > day || r.from === from;
  deleteRowsWhere('Goals', r => r.userId === userId && drop(r));
  const before = goalOn(mine.filter(r => !drop(r)), from);
  if (before && before.type === t && Number(before.goal) === g) return; // back to the goal they had
  appendObj('Goals', { userId: user.id, from: from, type: t, goal: g, updatedAt: now().toISOString() });
}

function goalOn(goals, date) {
  let g = null;
  goals.forEach(x => { if (x.from <= date) g = x; });
  return g || goals[0] || null;
}

function goalsOf(userId) {
  return readRows('Goals').filter(r => r.userId === userId).sort(byFrom)
    .map(r => ({ from: r.from, type: r.type, goal: Number(r.goal) || 0 }));
}

// ===== Entries =====
// The date must be inside the class and not in the future. 0 minutes deletes the day.
// Returns the student's class id.
function saveEntry(userId, date, minutes) {
  const user = findUser(userId);
  const cls = classOf(user);
  const d = String(date || '');
  if (!isDate(d)) fail('Pick a valid date.');
  if (d < cls.start || d > cls.end) fail('Pick a day between ' + fmtDay(cls.start) + ' and ' + fmtDay(cls.end) + '.');
  if (d > today()) fail('You can’t log practice for a future day.');
  const m = toInt(minutes);
  if (!(m >= 0 && m <= MAX_DAILY_MINUTES)) fail('Minutes must be a whole number from 0 to ' + MAX_DAILY_MINUTES + ' (12 hours).');
  writeEntry(user.id, d, m, findEntry(user.id, d));
  return cls.id;
}

// Adds minutes to today's entry (negative to undo). The server's date is used so a page
// left open past midnight logs to the real day; the page is told which date was used.
function addMinutes(userId, minutes) {
  const user = findUser(userId);
  const cls = classOf(user);
  const date = today();
  if (date < cls.start) fail('Your class starts ' + fmtDay(cls.start) + '. Add practice from then.');
  if (date > cls.end) fail('This class has ended.');
  const m = toInt(minutes);
  if (!(m !== 0 && Math.abs(m) <= MAX_DAILY_MINUTES)) fail('Enter a whole number of minutes.');

  const existing = findEntry(user.id, date);
  const before = existing ? Number(existing.minutes) || 0 : 0;
  const after = Math.max(0, before + m);
  if (after > MAX_DAILY_MINUTES) fail('That would make today ' + after + ' minutes. A day holds at most 12 hours (720 minutes).');
  writeEntry(user.id, date, after, existing);
  return { date: date, minutes: after - before, before: before, after: after };
}

function findEntry(userId, date) {
  return readRows('Entries').find(r => r.userId === userId && r.date === date) || null;
}

function writeEntry(userId, date, minutes, existing) {
  if (minutes === 0) {
    if (existing) { sheet('Entries').deleteRow(existing._row); forgetReads('Entries'); }
    return;
  }
  const row = { userId: userId, date: date, minutes: minutes, updatedAt: now().toISOString() };
  if (existing) updateRow('Entries', existing._row, row);
  else appendObj('Entries', row);
}

function entriesOf(userId, cls) {
  const out = {};
  readRows('Entries').forEach(e => {
    if (e.userId === userId && e.date >= cls.start && e.date <= cls.end) out[e.date] = Number(e.minutes) || 0;
  });
  return out;
}

// ===== Classes =====
function createClass(req) {
  const c = checkClass(req);
  const id = 'c' + Utilities.getUuid().replace(/-/g, '').slice(0, 10);
  appendObj('Classes', { id: id, name: c.name, code: newCode(), start: c.start, end: c.end, createdAt: now().toISOString() });
  return id;
}

// Moving the dates hides entries outside the new range but never deletes them.
function updateClass(req) {
  const cls = readRows('Classes').find(r => r.id === String(req.id || ''));
  if (!cls) fail('That class doesn’t exist.');
  updateRow('Classes', cls._row, checkClass(req));
}

function checkClass(req) {
  const name = cleanText(req.name, 60);
  if (!name) fail('Give the class a name.');
  if (!isDate(req.start)) fail('Pick a start date.');
  if (!isDate(req.end)) fail('Pick an end date.');
  if (req.end < req.start) fail('The end date must be on or after the start date.');
  return { name: name, start: req.start, end: req.end };
}

function newCode() {
  const taken = {};
  readRows('Classes').forEach(c => { taken[c.code.toUpperCase()] = true; });
  for (;;) {
    let code = '';
    for (let i = 0; i < 6; i++) code += CODE_LETTERS.charAt(Math.floor(Math.random() * CODE_LETTERS.length));
    if (!taken[code]) return code;
  }
}

function findClassByCode(code) {
  const c = String(code || '').trim().toUpperCase();
  if (!c) return null;
  return readRows('Classes').find(r => r.code.toUpperCase() === c) || null;
}

function classOf(user) {
  const cls = readRows('Classes').find(c => c.id === user.classId);
  if (!cls) fail('Your class can’t be found. Ask your teacher.');
  return cls;
}

function publicClass(c) {
  return { id: c.id, name: c.name, code: c.code, start: c.start, end: c.end };
}

// ===== Admin =====
function requireAdmin(me) {
  if (me.role !== 'admin') fail('Only an admin can do that.');
}

function requireStudent(me) {
  if (me.role !== 'student') fail('Admin accounts don’t keep a practice log. Open a student from a class instead.');
}

function mustFindStudent(id) {
  const u = findUser(id);
  if (!u || u.role !== 'student') fail('That student doesn’t exist.');
  return u;
}

// Returns the student's class id.
function removeStudent(userId) {
  const user = findUser(userId);
  ['Entries', 'Sessions', 'Goals'].forEach(name => deleteRowsWhere(name, r => r.userId === userId));
  deleteRowsWhere('Users', r => r.id === userId);
  return user.classId;
}

// ===== State sent to the page =====
function stateFor(userId) {
  const user = findUser(userId);
  return user.role === 'admin' ? adminState(userId) : studentState(userId);
}

// A student gets their own data only.
function studentState(userId) {
  const user = findUser(userId);
  const cls = classOf(user);
  return {
    ok: true,
    today: today(),
    config: config(),
    me: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: 'student', voicePart: user.voicePart, joined: user.joined },
    class: publicClass(cls),
    goals: goalsOf(user.id),
    entries: entriesOf(user.id, cls)
  };
}

function adminState(userId) {
  const counts = {};
  readRows('Users').forEach(u => { if (u.role === 'student') counts[u.classId] = (counts[u.classId] || 0) + 1; });
  const day = today();
  const classes = readRows('Classes').map(c => Object.assign(publicClass(c), {
    studentCount: counts[c.id] || 0,
    active: c.end >= day
  })).sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0));
  return { ok: true, today: day, config: config(), me: adminMe(findUser(userId)), classes: classes };
}

function adminMe(user) {
  return { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: 'admin' };
}

function classData(id) {
  const cls = readRows('Classes').find(c => c.id === String(id || ''));
  if (!cls) fail('That class doesn’t exist.');
  const students = readRows('Users')
    .filter(u => u.role === 'student' && u.classId === cls.id)
    .map(u => ({
      id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, voicePart: u.voicePart, joined: u.joined,
      goals: goalsOf(u.id), entries: entriesOf(u.id, cls)
    }));
  return { ok: true, today: today(), config: config(), class: publicClass(cls), students: students };
}

function config() {
  return {
    studioName: STUDIO_NAME || 'Practice Tracker',
    maxDailyMinutes: MAX_DAILY_MINUTES,
    maxDailyGoal: MAX_DAILY_GOAL,
    maxWeeklyGoal: MAX_WEEKLY_GOAL,
    voiceParts: VOICE_PARTS
  };
}

// ===== Sheet helpers =====
function now() {
  return new Date();
}

function today() {
  return FAKE_TODAY || Utilities.formatDate(now(), TIME_ZONE, 'yyyy-MM-dd');
}

function ensureSheet(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  sh.getRange('A:Z').setNumberFormat('@'); // store everything as plain text so dates stay as typed
  if (sh.getLastRow() === 0) {
    sh.appendRow(headers);
  } else {
    const have = headerRow(sh);
    const missing = headers.filter(h => have.indexOf(h) < 0);
    if (missing.length) sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing]);
  }
  sh.setFrozenRows(1);
  forgetReads(name);
}

// Creates a missing tab, so the app works on a fresh Sheet.
function sheet(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    ensureSheet(ss, name, SHEETS[name]);
    sh = ss.getSheetByName(name);
  }
  return sh;
}

function headerRow(sh) {
  const n = sh.getLastColumn();
  return n ? sh.getRange(1, 1, 1, n).getValues()[0].map(h => String(h).trim()) : [];
}

// Each tab is read at most once per request and reused. Any write to a tab drops its copy,
// and taking the lock drops them all, so writes always work from fresh rows.
let READ_CACHE = {};

function forgetReads(name) {
  if (name) delete READ_CACHE[name];
  else READ_CACHE = {};
}

function readRows(name) {
  if (!READ_CACHE[name]) READ_CACHE[name] = readSheet(name);
  return READ_CACHE[name];
}

function readSheet(name) {
  const values = sheet(name).getDataRange().getValues();
  const headers = (values.shift() || []).map(h => String(h).trim());
  return values.map((row, i) => {
    const o = { _row: i + 2 };
    headers.forEach((h, j) => { if (h) o[h] = normalize(row[j]); });
    SHEETS[name].forEach(h => { if (!(h in o)) o[h] = ''; });
    return o;
  });
}

// Puts each value under its header; a header the Sheet lacks is added first.
function columnsFor(name, keys) {
  const sh = sheet(name);
  let headers = headerRow(sh);
  if (keys.some(k => headers.indexOf(k) < 0)) {
    ensureSheet(SpreadsheetApp.getActiveSpreadsheet(), name, SHEETS[name]);
    headers = headerRow(sh);
  }
  return headers;
}

function appendObj(name, obj) {
  const headers = columnsFor(name, Object.keys(obj));
  sheet(name).appendRow(headers.map(h => (h in obj ? String(obj[h]) : '')));
  forgetReads(name);
}

function updateRow(name, row, obj) {
  const sh = sheet(name);
  const headers = columnsFor(name, Object.keys(obj));
  Object.keys(obj).forEach(k => sh.getRange(row, headers.indexOf(k) + 1).setValue(String(obj[k])));
  forgetReads(name);
}

function deleteRowsWhere(name, test) {
  const sh = sheet(name);
  readRows(name).filter(test).map(r => r._row).sort((a, b) => b - a).forEach(r => sh.deleteRow(r));
  forgetReads(name);
}

// Cells may come back as Dates or Numbers if someone edits the Sheet by hand.
function normalize(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    const s = Utilities.formatDate(v, TIME_ZONE, "yyyy-MM-dd'T'HH:mm:ss");
    return /T00:00:00$/.test(s) ? s.slice(0, 10) : v.toISOString();
  }
  return v === null || v === undefined ? '' : String(v).trim();
}

function findUser(id) {
  const key = String(id || '');
  if (!key) return null;
  return readRows('Users').find(u => u.id === key) || null;
}

function usersByEmail(email) {
  const key = String(email || '').trim().toLowerCase();
  if (!key) return [];
  return readRows('Users').filter(u => u.email.toLowerCase() === key);
}

function same(a, b) {
  return String(a).toLowerCase() === String(b).toLowerCase();
}

// ===== Checks =====
// which is 'first' or 'last'. Letters in any language, spaces, and . ' -
function cleanName(v, which) {
  const s = String(v || '').trim().replace(/\s+/g, ' ');
  if (!s) fail('Enter your ' + which + ' name.');
  if (s.length > 30) fail('Your ' + which + ' name can be at most 30 characters.');
  if (!/^\p{L}[\p{L}\p{M} .'’\-]*$/u.test(s)) fail('Your ' + which + ' name can use letters, spaces, and . \' -');
  return s;
}

// Stored in lowercase. The first character can't be one the Sheet reads as a formula (= + - @).
function cleanEmail(v) {
  const s = String(v || '').trim().toLowerCase();
  if (!s) fail('Enter your email.');
  if (s.length > 100 || !/^[a-z0-9._%'’][^\s@]*@[^\s@]+\.[^\s@]+$/.test(s)) fail('That email doesn’t look right. Check it and try again.');
  return s;
}

function checkPassword(v) {
  const pw = String(v || '');
  if (pw.length < 6) fail('Password must be at least 6 characters.');
  return pw;
}

function checkGoalType(v) {
  if (v !== 'daily' && v !== 'weekly') fail('Pick a daily or weekly goal.');
  return v;
}

function checkGoal(type, v) {
  const max = type === 'weekly' ? MAX_WEEKLY_GOAL : MAX_DAILY_GOAL;
  const g = toInt(v);
  if (!(g >= 1 && g <= max)) fail((type === 'weekly' ? 'A weekly' : 'A daily') + ' goal must be a whole number of minutes from 1 to ' + max + '.');
  return g;
}

function checkVoicePart(v) {
  const s = String(v || '').trim();
  if (s && VOICE_PARTS.indexOf(s) < 0) fail('Pick a voice part from the list.');
  return s;
}

// Drop leading = + - @ so the Sheet can never read text as a formula.
function cleanText(v, max) {
  return String(v || '').replace(/\s+/g, ' ').replace(/^[\s=+\-@]+/, '').trim().slice(0, max);
}

function toInt(v) {
  if (v === '' || v === null || v === undefined || typeof v === 'boolean') return NaN;
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
}

// ===== Dates (YYYY-MM-DD strings, compared as text) =====
function isDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function weekdayOf(date) {
  return new Date(date + 'T00:00:00Z').getUTCDay(); // 0 = Sunday
}

function nextSunday(date) {
  return addDays(date, 7 - weekdayOf(date));
}

function maxDate(a, b) {
  return a > b ? a : b;
}

function byFrom(a, b) {
  return a.from < b.from ? -1 : a.from > b.from ? 1 : 0;
}

// "Mon, Mar 1"
function fmtDay(date) {
  const d = new Date(date + 'T00:00:00Z');
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return days[d.getUTCDay()] + ', ' + months[d.getUTCMonth()] + ' ' + d.getUTCDate();
}

function fail(message, code) {
  const e = new Error(message);
  e.userMessage = message;
  e.code = code || '';
  throw e;
}

function failAuth() {
  fail('Your session has ended. Log in again.', 'AUTH');
}
