// Runs the app on your computer with Code.gs in a fake, in-memory Sheet. Nothing touches Google.
//   npm run dev                     today is Thu 2027-03-18
//   TODAY=2027-05-25 npm run dev    pretend it's another day
// Then open http://localhost:8080. Logins (email / password):
//   hall@studio.test / teacher1          admin
//   maya@example.com / secret1           student
//   brooks@example.com / secret1 or secret2   siblings Theo and Ava share an email; the password picks
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./fake-apps-script.js');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT) || 8080;
const TODAY = process.env.TODAY || '2027-03-18';
const FILES = { '/': 'index.html', '/index.html': 'index.html', '/logic.js': 'logic.js', '/xlsx-writer.js': 'xlsx-writer.js' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

const h = load({ quiet: false });

function must(r) { if (!r.ok) throw new Error(r.error); return r; }

// ===== Demo data =====
function seed() {
  h.setToday('2027-02-01');
  h.ctx.createOrUpdateAdmin('hall@studio.test', 'Ann', 'Hall', 'teacher1');
  const admin = must(h.call('login', { email: 'hall@studio.test', password: 'teacher1' })).token;
  const make = (name, start, end) => {
    const r = must(h.call('createClass', { token: admin, name, start, end }));
    return r.classes.find(c => c.id === r.created);
  };
  const spring = make('Spring Voice', '2027-03-01', '2027-05-21');
  const winter = make('Winter Choir', '2026-11-02', '2027-02-26');
  make('Summer Intensive', '2027-06-07', '2027-07-30');

  // Students join on the first day of their class, so every day counts toward the streak.
  h.setToday('2026-11-02');
  must(h.call('register', { code: winter.code, firstName: 'Ezra', lastName: 'Kim', email: 'ezra@example.com', password: 'secret1', goalType: 'daily', goal: 20, voicePart: 'Baritone' }));
  h.setToday('2027-03-01');
  const join = (name, email, goalType, goal, voicePart, password = 'secret1') => {
    const [firstName, lastName] = name.split(' ');
    return must(h.call('register', { code: spring.code, firstName, lastName, email, password, goalType, goal, voicePart })).token;
  };
  const maya = join('Maya Rossi', 'maya@example.com', 'daily', 30, 'Soprano');
  const theo = join('Theo Brooks', 'brooks@example.com', 'daily', 20, 'Tenor');
  const ava = join('Ava Brooks', 'brooks@example.com', 'weekly', 150, 'Alto', 'secret2'); // Theo's sister
  join('Liam Shah', 'liam@example.com', 'daily', 15, 'Not sure yet');
  h.setToday('2027-03-09');
  const zoe = join('Zoe Park', 'zoe@example.com', 'daily', 25, 'Mezzo-soprano'); // a late joiner

  h.setToday(TODAY);
  const log = (token, days) => Object.entries(days).forEach(([d, m]) => { if (d <= TODAY) must(h.call('saveEntry', { token, date: d, minutes: m })); });
  // Maya: the approved mockup's March.
  log(maya, { '2027-03-01': 35, '2027-03-02': 30, '2027-03-03': 40, '2027-03-04': 15, '2027-03-05': 30, '2027-03-06': 45,
    '2027-03-08': 30, '2027-03-09': 32, '2027-03-10': 30, '2027-03-11': 10, '2027-03-12': 30, '2027-03-13': 60, '2027-03-14': 30,
    '2027-03-15': 35, '2027-03-16': 30, '2027-03-17': 40, '2027-03-18': 20 });
  // Theo: a strong start, then two quiet weeks.
  log(theo, { '2027-03-01': 25, '2027-03-02': 20, '2027-03-03': 30, '2027-03-04': 20 });
  // Ava: weekly goal, met the first two weeks.
  log(ava, { '2027-03-01': 60, '2027-03-03': 50, '2027-03-05': 45, '2027-03-08': 70, '2027-03-10': 90, '2027-03-15': 40 });
  // Zoe: practiced yesterday, not today; missed the day before, so her streak is at risk.
  log(zoe, { '2027-03-09': 25, '2027-03-10': 30, '2027-03-11': 25, '2027-03-12': 40, '2027-03-13': 25, '2027-03-14': 30, '2027-03-16': 10 });
  // Ezra's finished class, logged on its last day.
  h.setToday('2027-02-26');
  const ezra = must(h.call('login', { email: 'ezra@example.com', password: 'secret1' })).token;
  for (let d = '2026-11-02'; d <= '2027-02-26'; d = require('../logic.js').addDays(d, 1)) {
    if (d.charCodeAt(9) % 3) must(h.call('saveEntry', { token: ezra, date: d, minutes: 20 + (d.charCodeAt(9) % 4) * 5 }));
  }
  h.setToday(TODAY);
}

seed();

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST' && url.pathname === '/api') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      const out = h.ctx.doPost({ postData: { contents: body } });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(out.getContent());
    });
    return;
  }
  // GET /__today?date=YYYY-MM-DD moves the fake clock, for testing the date rollover.
  if (url.pathname === '/__today' && /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('date') || '')) {
    h.setToday(url.searchParams.get('date'));
    res.end('today is ' + url.searchParams.get('date'));
    return;
  }
  const file = FILES[url.pathname];
  if (!file) { res.writeHead(404); res.end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(path.join(ROOT, file)));
}).listen(PORT, () => console.log(`Practice Tracker (fake Sheet, today ${TODAY}): http://localhost:${PORT}`));
