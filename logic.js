/**
 * Practice Tracker: pure rules shared by the page (index.html) and the tests.
 * Nothing here touches the page or the network. Dates are 'YYYY-MM-DD' strings
 * and months are 'YYYY-MM'; all arithmetic is done in UTC so results never
 * depend on the device's time zone. The server decides what "today" is.
 *
 * A student looks like:
 *   { id, firstName, lastName, email, voicePart, joined, goals: [{from, type, goal}], entries: {date: minutes} }
 * A class looks like:
 *   { id, name, code, start, end }
 *
 *   goal history ──► segments (one per run of the same goal TYPE)
 *                       │
 *                       ▼
 *   periods of a segment (days, or Sun–Sat weeks) ──► met | missed | open
 *                       │
 *                       ▼
 *   walk: met +1 · first miss = at risk · second miss in a row = reset
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_DAY_MINUTES = 720;
  const VOICE_PARTS = ['Soprano', 'Mezzo-soprano', 'Alto', 'Tenor', 'Baritone', 'Bass', 'Not sure yet'];

  // ===== Dates =====
  const pad = n => String(n).padStart(2, '0');
  const toUTC = date => new Date(date + 'T00:00:00Z');
  const iso = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  function addDays(date, n) { const d = toUTC(date); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
  const dayOfWeek = date => toUTC(date).getUTCDay(); // 0 = Sunday
  const weekStart = date => addDays(date, -dayOfWeek(date)); // weeks run Sunday to Saturday
  const nextSunday = date => addDays(weekStart(date), 7);
  const minDate = (a, b) => (a < b ? a : b);
  const maxDate = (a, b) => (a > b ? a : b);
  function daysBetween(a, b) { return Math.round((toUTC(b) - toUTC(a)) / 86400000); } // b - a
  function daysIn(m) { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).getUTCDate(); }
  const lastDay = m => `${m}-${pad(daysIn(m))}`;
  function monthDates(m) { const out = []; for (let d = 1; d <= daysIn(m); d++) out.push(`${m}-${pad(d)}`); return out; }
  function shiftMonth(m, n) { const [y, mo] = m.split('-').map(Number); return iso(new Date(Date.UTC(y, mo - 1 + n, 1))).slice(0, 7); }
  function isDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && iso(toUTC(s)) === s; }

  // ===== Time entry =====
  // Hours and minutes come from two boxes. Either may be blank (0). Minutes over 59
  // are fine: 90 minutes is 1 h 30 min. Returns { ok, minutes } or { ok: false, error }.
  function parseDuration(hours, minutes) {
    const h = String(hours == null ? '' : hours).trim();
    const m = String(minutes == null ? '' : minutes).trim();
    if ((h && !/^\d+$/.test(h)) || (m && !/^\d+$/.test(m))) return { ok: false, error: 'Use whole numbers for hours and minutes.' };
    const total = (h ? Number(h) : 0) * 60 + (m ? Number(m) : 0);
    if (total === 0) return { ok: false, error: 'Enter some minutes.' };
    if (total > MAX_DAY_MINUTES) return { ok: false, error: 'That’s more than 12 hours in a day.' };
    return { ok: true, minutes: total };
  }
  function formatDuration(total) {
    const h = Math.floor(total / 60), m = total % 60;
    if (!h) return `${m} min`;
    return m ? `${h} h ${m} min` : `${h} h`;
  }

  // ===== Goals =====
  // goals are oldest first; each applies from its `from` date until the next one.
  // Dates before the first goal use the first goal (class dates may move earlier).
  function goalOn(goals, date) {
    let g = goals[0];
    for (const x of goals) if (x.from <= date) g = x;
    return g;
  }
  function goalText(g) { return `${g.goal} min a ${g.type === 'weekly' ? 'week' : 'day'}`; }
  const recordStart = (cls, joined) => maxDate(cls.start, joined || cls.start);
  // The last day that can count: today, or the class end if it has finished.
  const lastCounted = (cls, today) => minDate(today, cls.end);

  // Runs of the same goal type, each with the date range it covers inside the record.
  function segments(student, cls, today) {
    const rs = recordStart(cls, student.joined), last = lastCounted(cls, today);
    if (last < rs) return [];
    const goals = student.goals.slice().sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
    const out = [];
    let type = goalOn(goals, rs).type, from = rs;
    for (const g of goals) {
      if (g.from <= rs || g.from > last || g.type === type) continue;
      out.push({ type, from, to: addDays(g.from, -1) });
      type = g.type; from = g.from;
    }
    out.push({ type, from, to: last });
    return out.filter(s => s.from <= s.to);
  }

  function sumMinutes(entries, from, to) {
    let n = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) n += entries[d] || 0;
    return n;
  }

  // A week's goal: the weekly goal in effect on its last counted day, scaled down
  // when the week is cut short by the record start or the class end.
  function weekGoal(student, cls, ws, today) {
    const rs = recordStart(cls, student.joined), we = addDays(ws, 6);
    const from = maxDate(ws, rs), to = minDate(we, cls.end);
    const days = daysBetween(from, to) + 1;
    const ref = minDate(to, maxDate(from, today));
    const g = goalOn(student.goals, ref);
    const goal = days >= 7 ? g.goal : Math.ceil(g.goal * days / 7);
    return { goal, full: g.goal, days, short: days < 7, from, to };
  }

  // Periods of one segment up to the last counted day, each met / missed / open.
  function periods(student, cls, seg, today) {
    const out = [];
    const over = date => date < today; // a period is judged once it's in the past
    if (seg.type === 'daily') {
      for (let d = seg.from; d <= seg.to; d = addDays(d, 1)) {
        const goal = goalOn(student.goals, d).goal, done = student.entries[d] || 0;
        const status = done >= goal ? 'met' : (over(d) ? 'missed' : 'open');
        out.push({ start: d, end: d, goal, done, status });
      }
    } else {
      for (let ws = weekStart(seg.from); ws <= seg.to; ws = addDays(ws, 7)) {
        const wg = weekGoal(student, cls, ws, today);
        const from = maxDate(wg.from, seg.from), to = minDate(wg.to, seg.to);
        const done = sumMinutes(student.entries, from, to);
        const status = done >= wg.goal ? 'met' : (over(wg.to) ? 'missed' : 'open');
        out.push({ start: ws, end: addDays(ws, 6), goal: wg.goal, full: wg.full, short: wg.short, done, status });
      }
    }
    return out;
  }

  function walk(list) {
    let current = 0, longest = 0, atRisk = false;
    for (const p of list) {
      if (p.status === 'met') { current++; atRisk = false; longest = Math.max(longest, current); }
      else if (p.status === 'missed') {
        if (atRisk || current === 0) { current = 0; atRisk = false; }
        else atRisk = true; // forgiven if the next period is met
      }
      // open: today or this week, which never breaks a streak
    }
    return { current, longest, atRisk };
  }

  // { current, longest, atRisk, unit } for the goal type in effect now.
  function streak(student, cls, today) {
    const segs = segments(student, cls, today);
    if (!segs.length) {
      const g = goalOn(student.goals, recordStart(cls, student.joined));
      return { current: 0, longest: 0, atRisk: false, unit: g.type === 'weekly' ? 'week' : 'day' };
    }
    let longest = 0, now = null;
    segs.forEach((s, i) => {
      const r = walk(periods(student, cls, s, today));
      longest = Math.max(longest, r.longest);
      if (i === segs.length - 1) now = { ...r, unit: s.type === 'weekly' ? 'week' : 'day' };
    });
    if (today > cls.end) now.atRisk = false; // a class can end at risk; the count stands
    return { ...now, longest };
  }

  // ===== Stats =====
  // Daily-equivalent goal: a weekly goal counts as a seventh of itself per day.
  function dayShare(student, date) {
    const g = goalOn(student.goals, date);
    return g.type === 'weekly' ? g.goal / 7 : g.goal;
  }
  function inClass(cls, date) { return date >= cls.start && date <= cls.end; }

  function monthStats(student, cls, today, m) {
    const rs = recordStart(cls, student.joined);
    let total = 0, goal = 0, daysPracticed = 0;
    for (const d of monthDates(m)) {
      if (!inClass(cls, d)) continue;
      const w = student.entries[d] || 0;
      total += w;
      if (w > 0) daysPracticed++;
      if (d >= rs) goal += dayShare(student, d);
    }
    goal = Math.round(goal);
    return { total, goal, daysPracticed, pct: goal ? Math.floor(total / goal * 100) : 0 };
  }

  // Progress toward the goal that covers today: the day, or this week.
  function progress(student, cls, today) {
    const g = goalOn(student.goals, today);
    if (g.type === 'weekly') {
      const wg = weekGoal(student, cls, weekStart(today), today);
      return { type: 'weekly', label: 'This week', goal: wg.goal, short: wg.short, done: sumMinutes(student.entries, wg.from, today) };
    }
    return { type: 'daily', label: 'Today', goal: g.goal, short: false, done: student.entries[today] || 0 };
  }

  // Goal record across the whole class so far, by goal type.
  function goalRecord(student, cls, today) {
    const r = { daysMet: 0, days: 0, weeksMet: 0, weeks: 0 };
    for (const s of segments(student, cls, today)) {
      for (const p of periods(student, cls, s, today)) {
        if (p.status === 'open') continue;
        if (s.type === 'weekly') { r.weeks++; if (p.status === 'met') r.weeksMet++; }
        else { r.days++; if (p.status === 'met') r.daysMet++; }
      }
    }
    const n = r.days + r.weeks;
    r.pct = n ? Math.round((r.daysMet + r.weeksMet) / n * 100) : 0;
    return r;
  }

  // Weeks to list under the calendar for month m (weekly-goal weeks only).
  function weekRows(student, cls, today, m) {
    const rows = [], first = `${m}-01`, last = lastDay(m);
    for (const s of segments(student, cls, today)) {
      if (s.type !== 'weekly') continue;
      for (const p of periods(student, cls, s, today)) {
        if (p.end < first || p.start > last) continue;
        rows.push(p);
      }
    }
    return rows;
  }

  function lastPracticed(student, cls) {
    let best = null;
    for (const d in student.entries) if (student.entries[d] > 0 && inClass(cls, d) && (!best || d > best)) best = d;
    return best;
  }
  function daysSincePractice(student, cls, today) {
    const lp = lastPracticed(student, cls);
    return lp ? daysBetween(lp, minDate(today, cls.end)) : null;
  }
  function classTotal(student, cls) {
    let n = 0;
    for (const d in student.entries) if (inClass(cls, d)) n += student.entries[d];
    return n;
  }

  // ===== Classes =====
  function classStatus(cls, today) {
    const weeks = Math.ceil((daysBetween(cls.start, cls.end) + 1) / 7);
    if (today < cls.start) return { key: 'upcoming', days: daysBetween(today, cls.start), weeks };
    if (today > cls.end) return { key: 'finished', weeks };
    return { key: 'running', week: Math.floor(daysBetween(cls.start, today) / 7) + 1, weeks };
  }
  function classMonths(cls) {
    const out = [];
    for (let m = cls.start.slice(0, 7); m <= cls.end.slice(0, 7); m = shiftMonth(m, 1)) out.push(m);
    return out;
  }

  // ===== Names =====
  function fullName(s) { return [s.firstName, s.lastName].filter(Boolean).join(' '); }
  const byText = (a, b) => String(a).localeCompare(String(b), 'en', { sensitivity: 'base' });
  // Last name, then first name: the order a teacher's class list uses.
  const byLastName = (a, b) => byText(a.lastName || '', b.lastName || '') || byText(a.firstName || '', b.firstName || '');

  // ===== Roster =====
  // "Needs a nudge": never practiced first, then most days since practice, then by name.
  // Rows need firstName and lastName; "by name" means by last name.
  function sortRoster(rows, key) {
    const byName = byLastName;
    const cmp = {
      nudge: (a, b) => {
        const da = a.daysSince == null ? Infinity : a.daysSince, db = b.daysSince == null ? Infinity : b.daysSince;
        return db - da || byName(a, b);
      },
      name: byName,
      streak: (a, b) => b.streak.current - a.streak.current || byName(a, b),
      total: (a, b) => b.total - a.total || byName(a, b),
    }[key] || byName;
    return rows.slice().sort(cmp);
  }

  function rosterRow(student, cls, today) {
    return {
      id: student.id,
      name: fullName(student),
      firstName: student.firstName || '',
      lastName: student.lastName || '',
      voicePart: student.voicePart || '',
      goal: goalOn(student.goals, minDate(today, cls.end)),
      progress: today >= cls.start && today <= cls.end ? progress(student, cls, today) : null,
      streak: streak(student, cls, today),
      total: classTotal(student, cls),
      lastPracticed: lastPracticed(student, cls),
      daysSince: daysSincePractice(student, cls, today),
    };
  }

  // ===== Report =====
  const SUMMARY_HEADERS = ['First name', 'Last name', 'Email', 'Voice part', 'Joined', 'Current goal', 'Total minutes', 'Days practiced',
    'Avg min per practice day', 'Days met', 'Weeks met', 'Goal met %', 'Current streak', 'Longest streak', 'Last practiced'];
  const LOG_HEADERS = ['First name', 'Last name', 'Date', 'Minutes'];

  function unitText(n, unit) { return `${n} ${unit}${n === 1 ? '' : 's'}`; }

  function reportRows(cls, students, today) {
    const sorted = students.slice().sort(byLastName);
    const summary = sorted.map(s => {
      const total = classTotal(s, cls);
      let practiced = 0;
      for (const d in s.entries) if (inClass(cls, d) && s.entries[d] > 0) practiced++;
      const rec = goalRecord(s, cls, today), sk = streak(s, cls, today);
      return [
        s.firstName || '', s.lastName || '', s.email || '', s.voicePart || '', s.joined || '', goalText(goalOn(s.goals, minDate(today, cls.end))),
        total, practiced, practiced ? Math.round(total / practiced) : 0,
        rec.days ? `${rec.daysMet} of ${rec.days}` : '', rec.weeks ? `${rec.weeksMet} of ${rec.weeks}` : '',
        rec.pct, unitText(sk.current, sk.unit), unitText(sk.longest, sk.unit), lastPracticed(s, cls) || '',
      ];
    });
    const log = [];
    for (const s of sorted) {
      Object.keys(s.entries).filter(d => inClass(cls, d) && s.entries[d] > 0).sort()
        .forEach(d => log.push([s.firstName || '', s.lastName || '', d, s.entries[d]]));
    }
    return { summary: [SUMMARY_HEADERS].concat(summary), log: [LOG_HEADERS].concat(log) };
  }

  return {
    MAX_DAY_MINUTES, VOICE_PARTS,
    pad, addDays, dayOfWeek, weekStart, nextSunday, daysBetween, daysIn, lastDay, monthDates, shiftMonth, isDate, minDate, maxDate,
    parseDuration, formatDuration,
    goalOn, goalText, recordStart, lastCounted, segments, weekGoal, periods, walk, streak,
    monthStats, progress, goalRecord, weekRows, lastPracticed, daysSincePractice, classTotal,
    classStatus, classMonths, fullName, sortRoster, rosterRow, reportRows, unitText,
  };
});
