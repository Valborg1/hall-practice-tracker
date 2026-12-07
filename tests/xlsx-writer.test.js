// Tests for xlsx-writer.js: the zip is valid and the sheets hold what we wrote.
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { buildXlsx, crc32, colName } = require('../xlsx-writer.js');

// Read a stored (uncompressed) zip back into { name: text }.
function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = bytes.length - 22;
  assert.equal(v.getUint32(eocd, true), 0x06054b50, 'end of central directory');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = {};
  for (let i = 0; i < count; i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50, 'central entry');
    const crc = v.getUint32(p + 16, true), size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true);
    const name = Buffer.from(bytes.slice(p + 46, p + 46 + nameLen)).toString('utf8');
    assert.equal(v.getUint32(local, true), 0x04034b50, 'local header');
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = bytes.slice(start, start + size);
    assert.equal(crc32(data), crc, `crc for ${name}`);
    out[name] = Buffer.from(data).toString('utf8');
    p += 46 + nameLen;
  }
  return out;
}

test('crc32 matches Node', () => {
  const data = new TextEncoder().encode('Practice Tracker ♪');
  assert.equal(crc32(data), zlib.crc32(Buffer.from(data)));
});

test('colName', () => {
  assert.deepEqual([0, 25, 26, 27, 701, 702].map(colName), ['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
});

test('builds a workbook with every part, bold frozen header, numbers as numbers', () => {
  const files = unzip(buildXlsx([
    { name: 'Summary', rows: [['Student', 'Total minutes'], ['Maya & Co <3>', 230], ['Theo', 0]] },
    { name: 'Daily log', rows: [['Student', 'Date', 'Minutes']] },
  ]));
  for (const part of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml',
    'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) assert.ok(files[part], part);
  assert.match(files['xl/workbook.xml'], /<sheet name="Summary" sheetId="1" r:id="rId1"\/><sheet name="Daily log" sheetId="2"/);
  const s1 = files['xl/worksheets/sheet1.xml'];
  assert.match(s1, /<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">Student<\/t>/);
  assert.match(s1, /<c r="B2"><v>230<\/v><\/c>/);
  assert.match(s1, /<c r="B3"><v>0<\/v><\/c>/);
  assert.match(s1, /Maya &amp; Co &lt;3&gt;/);
  assert.match(s1, /state="frozen"/);
  assert.match(files['xl/styles.xml'], /<font><b\/>/);
  assert.doesNotMatch(files['xl/worksheets/sheet2.xml'], /frozen/); // header only: nothing to freeze
});

test('sheet names are cleaned and capped at 31 characters', () => {
  const files = unzip(buildXlsx([{ name: 'A/B: a very long class name that goes on', rows: [['x']] }]));
  const name = files['xl/workbook.xml'].match(/<sheet name="([^"]*)"/)[1];
  assert.ok(name.length <= 31);
  assert.ok(!/[\/:]/.test(name));
});
