// node backend/test.cjs : checks the store logic and the Apps Script with fake Google services.
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const core = require('../assets/core.js');
const items = require('./catalog.json');
let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

/* ---------- fake Google ---------- */
class Sheet {
  constructor(name, rows, max = 1000) { this.name = name; this.rows = rows.map(r => [...r]); this.max = max; this.writes = 0; }
  getName() { return this.name; }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return Math.max(...this.rows.map(r => r.length)); }
  getMaxRows() { return this.max; }
  insertRowsAfter(_, k) { this.max += k; }
  getDataRange() { return this.getRange(1, 1, this.rows.length, this.getLastColumn()); }
  getRange(r, c, h = 1, w = 1) {
    const s = this;
    if (r + h - 1 > s.max) throw new Error('outside grid');
    return {
      getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => (s.rows[r - 1 + i] || [])[c - 1 + j] ?? '')),
      setValues(v) { s.writes++; v.forEach((row, i) => row.forEach((x, j) => { (s.rows[r - 1 + i] ||= [])[c - 1 + j] = x; })); },
      setNumberFormat() {}
    };
  }
}
const HEAD = ['الكود', 'اسم الخدمة', 'الوصف', 'الأهداف', 'نوع السعر', 'شكل السعر', 'مصدر السعر', 'السعر اليدوي', 'كود التكلفة', 'يظهر في الأول', 'يظهر على الموقع', 'الترتيب', 'السعر الظاهر على الموقع', 'ملاحظة السكريبت'];
const manual = (c, p, o = {}) => [c, o.n ?? 'خدمة ' + c, 'وصف', 'عملاء أكتر، بيع أونلاين', o.b ?? 'شهري', 'ثابت', 'يدوي', p, '', 'نعم', o.show ?? 'نعم', o.o ?? 10, o.last ?? '', ''];
const cost = (c, id, o = {}) => [c, 'خدمة ' + c, 'وصف', 'محتوى وبراند', 'بالقطعة', 'ثابت', 'شيت التكاليف', '', id, 'لا', 'نعم', o.o ?? 20, o.last ?? '', ''];
function google(rows, opt = {}) {
  const cache = new Map();
  const book = {
    'المتجر': new Sheet('المتجر', [HEAD, ...rows]),
    'الإعدادات': new Sheet('الإعدادات', [['الإعداد', 'القيمة'], ['رقم واتساب', '201014878034'], ['شيت التكاليف', 'cost-id'], ['تسجيل الطلبات', opt.log ?? 'نعم']]),
    'الطلبات': new Sheet('الطلبات', [['رقم الطلب']], opt.maxOrders)
  };
  const price = new Sheet('PRICE', opt.price ?? [['service_id', 'total_cost', 'final_price', 'net_profit_egp'], ['TVS-SRV-001', 111, 260, 99], ['TVS-SRV-002', 111, '', 99], ['', 5000, 9999, 1]]);
  const ctx = {
    console: { error() {} }, book, cache, price,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: k => book[k], toast() {} }),
      openById: () => { if (opt.costDown) throw new Error('no access'); return { getSheetByName: () => price }; }
    },
    CacheService: { getScriptCache: () => ({ get: k => cache.get(k) ?? null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => !opt.locked, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => JSON.parse(t) }) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8'), ctx);
  ctx.post = b => ctx.doPost({ postData: { contents: typeof b === 'string' ? b : JSON.stringify(b) } });
  return ctx;
}
const order = o => ({ id: 'TVS-261222-AB23', items: [{ c: 'A1', q: 2, m: 3 }], total: 6000, ...o });

/* ---------- Apps Script ---------- */
test('reads manual and cost-sheet prices, sorted', () => {
  const out = google([cost('B1', 'TVS-SRV-001', { o: 5 }), manual('A1', 1000)]).doGet();
  assert.deepEqual(out.items.map(x => [x.c, x.p]), [['B1', 260], ['A1', 1000]]);
  assert.deepEqual(out.items[1].g, ['grow', 'sell']);
});
test('never exposes cost, profit, orders or the cost sheet id', () => {
  const s = JSON.stringify(google([cost('B1', 'TVS-SRV-001')]).doGet());
  for (const bad of ['111', '99', 'cost-id', 'profit', 'TVS-SRV']) assert(!s.includes(bad), bad);
});
test('accepts Arabic digits, rejects text, zero, negative and huge prices', () => {
  const g = google([]);
  assert.equal(g.price_('٣٬٥٠٠'), 3500); assert.equal(g.price_('3,500'), 3500);
  for (const v of ['', 'abc', '#REF!', 0, -5, 1e9, NaN, null]) assert.equal(g.price_(v), 0);
});
test('broken price falls back to the last good one with a warning', () => {
  const g = google([cost('B1', 'TVS-SRV-002', { last: 270 }), cost('B2', 'NOPE')]), out = g.doGet();
  assert.deepEqual(out.items.map(x => [x.c, x.p]), [['B1', 270]]);
  assert(g.book['المتجر'].rows[1][13].includes('آخر سعر سليم'));
});
test('cost sheet offline: site keeps last good prices', () => {
  const out = google([cost('B1', 'TVS-SRV-001', { last: 255 }), manual('A1', 1000)], { costDown: true }).doGet();
  assert.deepEqual(out.items.map(x => x.p), [1000, 255]);
});
test('duplicate code, hidden row, bad billing and empty name stay off the site', () => {
  const out = google([manual('A1', 1000), manual('A1', 5), manual('A2', 5, { show: 'لا' }), manual('A3', 5, { b: 'x' }), manual('A4', 5, { n: '' })]).doGet();
  assert.deepEqual(out.items.map(x => [x.c, x.p]), [['A1', 1000]]);
});
test('writes the live price once, then leaves the sheet alone', () => {
  const g = google([manual('A1', 1000)]); g.doGet(); g.refreshPrices();
  assert.equal(g.book['المتجر'].rows[1][12], 1000); assert.equal(g.book['المتجر'].writes, 1);
});
test('editing the store clears the cache', () => {
  const g = google([manual('A1', 1000)]); g.doGet(); g.book['المتجر'].rows[1][7] = 1200;
  assert.equal(g.doGet().items[0].p, 1000);
  g.onEdit({ range: { getSheet: () => g.book['المتجر'] } });
  assert.equal(g.doGet().items[0].p, 1200);
});
test('order totals come from the sheet, not the browser', () => {
  const g = google([manual('A1', 1000)]);
  assert.equal(g.post(order({ total: 1 })).ok, true);
  const r = g.book['الطلبات'].rows[1];
  assert.deepEqual([r[0], r[5], r[6], r[7], r[8]], ['TVS-261222-AB23', 2000, 0, 6000, 'جديد']);
  assert(r[9].includes('السعر اتغير'));
});
test('same order twice is stored once', () => {
  const g = google([manual('A1', 1000)]); g.post(order()); assert.equal(g.post(order()).duplicate, true);
  assert.equal(g.book['الطلبات'].rows.length, 2);
});
test('formula text in the name is neutralised', () => {
  const g = google([manual('A1', 1000)]); g.post(order({ name: '=IMPORTXML("http://x")' }));
  assert(g.book['الطلبات'].rows[1][2].startsWith("'="));
});
test('bad orders are refused', () => {
  const g = google([manual('A1', 1000)]);
  for (const b of ['', '{', 'x'.repeat(9000), 'null', order({ id: 'x' }), order({ items: [] }), order({ items: [{ c: 'ZZ', q: 1, m: 1 }] }),
    order({ items: [{ c: 'A1', q: -1, m: 1 }] }), order({ items: [{ c: 'A1', q: 1.5, m: 1 }] }), order({ items: [{ c: 'A1', q: 1, m: 99 }] }),
    order({ items: [{ c: 'A1', q: 1, m: 1 }, { c: 'A1', q: 1, m: 1 }] })]) assert.equal(g.post(b).ok, false);
  assert.equal(g.book['الطلبات'].rows.length, 1);
});
test('bots, order logging off, lock and hourly cap', () => {
  const g = google([manual('A1', 1000)]); g.post(order({ website: 'x' })); assert.equal(g.book['الطلبات'].rows.length, 1);
  const off = google([manual('A1', 1000)], { log: 'لا' }); assert.equal(off.post(order()).logged, false);
  assert.equal(google([manual('A1', 1000)], { locked: true }).post(order()).error, 'busy');
  const abc = 'ABCDEFGHJK'; let last;
  for (let i = 0; i < 61; i++) last = g.post(order({ id: 'TVS-261222-AA' + abc[Math.floor(i / 10)] + abc[i % 10] }));
  assert.equal(last.error, 'too_many');
});
test('orders tab grows when it is full', () => {
  const g = google([manual('A1', 1000)], { maxOrders: 1 }); assert.equal(g.post(order()).ok, true);
});

/* ---------- browser logic ---------- */
test('saved catalogue is valid and every row has a unique code', () => {
  assert.equal(core.cleanCatalog({ items }).length, items.length);
});
test('broken catalogue is rejected as a whole, bad rows are skipped', () => {
  for (const v of [null, {}, { items: [] }, { items: [{ c: 'A1', p: '5' }] }]) assert.equal(core.cleanCatalog(v), null);
  assert.equal(core.cleanCatalog({ items: [items[0], { ...items[1], p: -1 }, items[0]] }).length, 1);
});
test('totals split monthly from one-time', () => {
  const by = b => items.find(x => x.b === b), m = by('month'), o = by('once'), u = by('unit');
  const t = core.totals([{ c: m.c, q: 1, m: 3 }, { c: o.c, q: 1, m: 1 }, { c: u.c, q: 4, m: 1 }], items);
  assert.deepEqual([t.monthly, t.once, t.total, t.count], [m.p, o.p + u.p * 4, m.p * 3 + o.p + u.p * 4, 6]);
});
test('browser and sheet agree on the total', () => {
  const cart = items.slice(0, 5).map((x, i) => ({ c: x.c, q: i + 1, m: x.b === 'month' ? 2 : 1 }));
  assert.equal(google([]).buildOrder_({ id: 'TVS-261222-AB23', items: cart, total: 0 }, items).total, core.totals(cart, items).total);
});
test('saved cart is repaired: gone items, new prices, silly quantities', () => {
  const [a, b] = items;
  const r = core.reconcile([{ c: a.c, q: 'x', m: 9, p: 1 }, { c: 'GONE', q: 1 }, { c: b.c, q: 999, m: 1, p: b.p }, { c: b.c, q: 1 }, null], items);
  assert.deepEqual([r.removed, r.changed, r.cart.length, r.cart[0].q, r.cart[0].m, r.cart[0].p, r.cart[1].q], [1, 1, 2, 1, 3, a.p, 50]);
  assert.deepEqual(core.reconcile('junk', items).cart, []);
});
test('order id fits what the sheet accepts, and text is escaped', () => {
  assert(/^TVS-261222-[A-Z0-9]{4}$/.test(core.orderId(new Date(2026, 11, 22), Math.random)));
  assert(!core.row({ ...items[0], n: '<img onerror=x>' }).includes('<img'));
});
console.log(n + ' checks passed');
