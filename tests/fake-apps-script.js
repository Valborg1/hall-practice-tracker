// An in-memory stand-in for the parts of Apps Script that Code.gs uses, so the server
// can run under `node --test`. load() returns a fresh copy of Code.gs with its own Sheet.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');

// ===== Spreadsheet =====
class FakeRange {
  constructor(sheet, row, col, rows, cols) { Object.assign(this, { sheet, row, col, rows, cols }); }
  getValues() {
    const out = [];
    for (let r = 0; r < this.rows; r++) {
      const line = this.sheet.data[this.row - 1 + r] || [];
      const vals = [];
      for (let c = 0; c < this.cols; c++) { const v = line[this.col - 1 + c]; vals.push(v === undefined ? '' : v); }
      out.push(vals);
    }
    return out;
  }
  setValues(values) {
    if (values.length !== this.rows || values.some(v => v.length !== this.cols)) throw new Error('Range size mismatch');
    values.forEach((line, r) => line.forEach((v, c) => this.sheet.set(this.row + r, this.col + c, v)));
    return this;
  }
  setValue(v) { return this.setValues([[v]]); }
  setNumberFormat() { return this; }
}

class FakeSheet {
  constructor(name) { this.name = name; this.data = []; this.frozen = 0; }
  set(row, col, v) {
    while (this.data.length < row) this.data.push([]);
    const line = this.data[row - 1];
    while (line.length < col) line.push('');
    line[col - 1] = v;
  }
  getLastRow() { return this.data.length; }
  getLastColumn() { return this.data.reduce((m, r) => Math.max(m, r.length), 0); }
  getRange(a, b, c, d) {
    if (typeof a === 'string') return new FakeRange(this, 1, 1, 0, 0); // only used for 'A:Z' formats
    return new FakeRange(this, a, b, c || 1, d || 1);
  }
  getDataRange() { return new FakeRange(this, 1, 1, this.getLastRow(), this.getLastColumn()); }
  appendRow(values) { this.data.push(values.slice()); return this; }
  deleteRow(row) { if (row < 1 || row > this.data.length) throw new Error('Bad row ' + row); this.data.splice(row - 1, 1); }
  setFrozenRows(n) { this.frozen = n; }
  // Test helper: rows as objects keyed by header.
  objects() { const [h = [], ...rows] = this.data; return rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i] === undefined ? '' : r[i]]))); }
}

class FakeSpreadsheet {
  constructor() { this.sheets = {}; }
  getSheetByName(name) { return this.sheets[name] || null; }
  insertSheet(name) { return (this.sheets[name] = new FakeSheet(name)); }
}

// ===== Dates =====
function formatDate(date, tz, pattern) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(p => [p.type, p.value]));
  return pattern
    .replace('yyyy', parts.year).replace('MM', parts.month).replace('dd', parts.day)
    .replace('HH', parts.hour).replace('mm', parts.minute).replace('ss', parts.second)
    .replace(/'/g, '');
}

// ===== Loader =====
function load(options = {}) {
  let clock = new Date(options.now || '2027-03-10T18:00:00Z');
  const log = [];              // lock events, in order
  let lockHeld = false;
  const cache = new Map();     // key -> { value, expires }
  const ss = new FakeSpreadsheet();
  let ui = null;               // set with setUi(); null means "no UI" (the script editor)

  const SpreadsheetApp = {
    getActiveSpreadsheet: () => ss,
    getUi: () => { if (!ui) throw new Error('Cannot call SpreadsheetApp.getUi() from this context.'); return ui; },
  };
  const Utilities = {
    getUuid: () => crypto.randomUUID(),
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    // Apps Script returns signed bytes.
    computeDigest: (alg, text) => Array.from(crypto.createHash(alg).update(String(text), 'utf8').digest(), b => (b > 127 ? b - 256 : b)),
    base64Encode: bytes => Buffer.from(bytes.map(b => b & 255)).toString('base64'),
    formatDate,
  };
  const LockService = {
    getScriptLock: () => ({
      waitLock() { if (lockHeld) throw new Error('Lock already held'); lockHeld = true; log.push('acquire'); },
      releaseLock() { if (lockHeld) { lockHeld = false; log.push('release'); } },
    }),
  };
  const CacheService = {
    getScriptCache: () => ({
      get(key) { const e = cache.get(key); if (!e || e.expires <= clock.getTime()) return null; return e.value; },
      put(key, value, seconds = 600) { cache.set(key, { value: String(value), expires: clock.getTime() + seconds * 1000 }); },
      remove(key) { cache.delete(key); },
    }),
  };
  const ContentService = {
    MimeType: { JSON: 'application/json' },
    createTextOutput: text => ({ text, getContent() { return this.text; }, setMimeType() { return this; } }),
  };

  const context = vm.createContext({
    SpreadsheetApp, Utilities, LockService, CacheService, ContentService,
    console: { log() {}, error: options.quiet === false ? console.error : () => {} },
  });
  vm.runInContext(CODE, context, { filename: 'Code.gs' });
  context.now = () => new Date(clock.getTime());

  const h = {
    ctx: context,
    // Evaluate inside Code.gs's world, e.g. h.eval('Math') for its own built-ins.
    eval: code => vm.runInContext(code, context),
    ss,
    log,
    get lockHeld() { return lockHeld; },
    sheet: name => ss.getSheetByName(name),
    rows: name => (ss.getSheetByName(name) ? ss.getSheetByName(name).objects() : []),
    setNow(iso) { clock = new Date(iso); },
    // Noon in the app's time zone (America/Chicago) on that day.
    setToday(date) { clock = new Date(`${date}T18:00:00Z`); },
    advance(ms) { clock = new Date(clock.getTime() + ms); },
    setUi(next) { ui = next; },
    // POST an action the way the page does, and parse the reply.
    call(action, body = {}) {
      const out = context.doPost({ postData: { contents: JSON.stringify({ action, ...body }) } });
      return JSON.parse(out.getContent());
    },
  };
  return h;
}

// A scripted getUi(): answers prompts in order and records alerts.
function scriptedUi(answers) {
  const alerts = [], queue = answers.slice();
  return {
    alerts,
    ButtonSet: { OK_CANCEL: 'OK_CANCEL' },
    Button: { OK: 'OK', CANCEL: 'CANCEL' },
    prompt() { const a = queue.shift(); return { getSelectedButton: () => (a === null ? 'CANCEL' : 'OK'), getResponseText: () => a }; },
    alert(msg) { alerts.push(msg); },
    createMenu() { const m = { items: [], addItem(t, f) { m.items.push([t, f]); return m; }, addToUi() { alerts.push('menu'); return m; } }; return m; },
  };
}

module.exports = { load, scriptedUi, formatDate };
