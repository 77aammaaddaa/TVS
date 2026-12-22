/**
 * TVS store backend.
 * Bound to the Google Sheet «متجر موقع TVS - الأسعار والطلبات».
 *
 * GET  -> JSON catalogue (names, descriptions, prices). Never returns cost, margin or orders.
 * POST -> logs one order in «الطلبات». Totals are recomputed here, the browser's totals are ignored.
 *
 * Setup steps: backend/README.md
 */
var TAB = { store: 'المتجر', settings: 'الإعدادات', orders: 'الطلبات' };
var COL = {
  code: 'الكود', name: 'اسم الخدمة', desc: 'الوصف', goals: 'الأهداف', billing: 'نوع السعر', style: 'شكل السعر',
  source: 'مصدر السعر', manual: 'السعر اليدوي', cost: 'كود التكلفة', featured: 'يظهر في الأول',
  show: 'يظهر على الموقع', order: 'الترتيب', live: 'السعر الظاهر على الموقع', note: 'ملاحظة السكريبت'
};
var BILLING = { 'شهري': 'month', 'مرة واحدة': 'once', 'بالقطعة': 'unit' };
var GOALS = { 'عملاء أكتر': 'grow', 'بيع أونلاين': 'sell', 'محتوى وبراند': 'brand', 'تنظيم الشغل': 'run' };
var FROM_COST = 'شيت التكاليف';
var CACHE_KEY = 'tvs-catalog';
var CACHE_SECONDS = 300;
var MAX_PRICE = 1000000;
var MAX_ORDERS_PER_HOUR = 60;

/* ---------- web app ---------- */

function doGet() {
  try {
    return json_(getCatalog_(false));
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'catalog_unavailable' });
  }
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents;
    if (!raw || raw.length > 8000) return json_({ ok: false, error: 'bad_request' });
    var body = JSON.parse(raw);
    if (body && body.website) return json_({ ok: true }); // hidden field: only bots fill it
    var catalog = getCatalog_(false);
    if (!catalog.settings.logOrders) return json_({ ok: true, logged: false });
    var order = buildOrder_(body, catalog.items);
    if (!order.ok) return json_(order);
    return json_(saveOrder_(order));
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'order_failed' });
  }
}

function json_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- catalogue ---------- */

function getCatalog_(fresh) {
  var cache = CacheService.getScriptCache();
  if (!fresh) {
    var hit = cache.get(CACHE_KEY);
    if (hit) return JSON.parse(hit);
  }
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var settings = readSettings_(book.getSheetByName(TAB.settings).getDataRange().getValues());
  var sheet = book.getSheetByName(TAB.store);
  var values = sheet.getDataRange().getValues();
  var cost = { prices: {}, error: '' };
  if (needsCost_(values)) cost = readCostPrices_(settings.costSheetId);
  var built = buildCatalog_(values, cost);
  writeBack_(sheet, built);
  var out = {
    ok: true,
    updatedAt: new Date().toISOString(),
    settings: { whatsapp: settings.whatsapp, banner: settings.banner, priceNote: settings.priceNote, logOrders: settings.logOrders },
    items: built.items
  };
  cache.put(CACHE_KEY, JSON.stringify(out), CACHE_SECONDS);
  return out;
}

function readSettings_(rows) {
  var map = {};
  rows.forEach(function (r) { map[text_(r[0])] = text_(r[1]); });
  var wa = digits_(map['رقم واتساب']);
  return {
    whatsapp: /^\d{10,15}$/.test(wa) ? wa : '',
    banner: (map['نص الشريط العلوي'] || '').slice(0, 160),
    priceNote: (map['ملاحظة الأسعار'] || '').slice(0, 200),
    costSheetId: map['شيت التكاليف'] || '',
    logOrders: map['تسجيل الطلبات'] !== 'لا'
  };
}

function needsCost_(values) {
  var i = values[0].map(text_).indexOf(COL.source);
  return values.some(function (r, n) { return n > 0 && text_(r[i]) === FROM_COST; });
}

/** Reads two columns only from the cost sheet: service_id and final_price. */
function readCostPrices_(id) {
  try {
    var sheet = SpreadsheetApp.openById(id).getSheetByName('PRICE');
    var head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(text_);
    var a = head.indexOf('service_id') + 1, b = head.indexOf('final_price') + 1;
    if (!a || !b) return { prices: {}, error: 'عمود service_id أو final_price مش موجود في شيت التكاليف' };
    var n = sheet.getLastRow() - 1;
    if (n < 1) return { prices: {}, error: 'تبويب PRICE فاضي' };
    var ids = sheet.getRange(2, a, n, 1).getValues(), finals = sheet.getRange(2, b, n, 1).getValues();
    var prices = {};
    ids.forEach(function (r, i) { if (text_(r[0])) prices[text_(r[0])] = finals[i][0]; });
    return { prices: prices, error: '' };
  } catch (err) {
    console.error(err);
    return { prices: {}, error: 'شيت التكاليف مش بيفتح: راجع الـ ID والصلاحية' };
  }
}

/** Pure: sheet rows in, public items plus the two write-back columns out. */
function buildCatalog_(values, cost) {
  var head = values[0].map(text_), at = {};
  Object.keys(COL).forEach(function (k) {
    at[k] = head.indexOf(COL[k]);
    if (at[k] < 0) throw new Error('missing column: ' + COL[k]);
  });
  var seen = {}, items = [], live = [], notes = [];
  values.slice(1).forEach(function (r) {
    var get = function (k) { return text_(r[at[k]]); };
    var code = get('code'), notesHere = [], last = price_(r[at.live]);
    if (!code) { live.push(r[at.live]); notes.push(get('name') ? 'الكود فاضي، الخدمة مش ظاهرة' : ''); return; }

    var fromCost = get('source') === FROM_COST, price;
    if (fromCost) {
      price = price_(cost.prices[get('cost')]);
      if (!price) notesHere.push(cost.error || 'كود التكلفة مش موجود أو سعره فاضي');
    } else {
      price = price_(r[at.manual]);
      if (!price) notesHere.push('السعر اليدوي فاضي أو مش رقم سليم');
    }
    if (!price && last) { price = last; notesHere.push('معروض آخر سعر سليم'); }

    var billing = BILLING[get('billing')];
    var visible = get('show') === 'نعم';
    if (seen[code]) { notesHere.push('الكود متكرر، الصف ده مش ظاهر'); visible = false; }
    if (!billing) { notesHere.push('نوع السعر مش معروف'); visible = false; }
    if (!get('name')) { notesHere.push('اسم الخدمة فاضي'); visible = false; }
    if (!price) visible = false;
    seen[code] = true;

    live.push(price || '');
    notes.push(notesHere.join('. '));
    if (!visible) return;
    items.push({
      c: code, n: get('name').slice(0, 80), d: get('desc').slice(0, 200),
      g: get('goals').split(/[،,]/).map(function (x) { return GOALS[x.trim()]; }).filter(Boolean),
      b: billing, p: price, s: get('style') === 'يبدأ من' ? 1 : 0, f: get('featured') === 'نعم' ? 1 : 0,
      o: Number(r[at.order]) || 9999
    });
  });
  items.sort(function (x, y) { return x.o - y.o; });
  items.forEach(function (x) { delete x.o; });
  return { items: items, live: live, notes: notes, at: at, before: values.slice(1) };
}

/** Saves the last good price and any warning, only when something changed. */
function writeBack_(sheet, built) {
  [['live', built.live], ['note', built.notes]].forEach(function (pair) {
    var col = built.at[pair[0]], next = pair[1];
    var same = next.every(function (v, i) { return String(v) === String(built.before[i][col]); });
    if (!same && next.length) sheet.getRange(2, col + 1, next.length, 1).setValues(next.map(function (v) { return [v]; }));
  });
}

/* ---------- orders ---------- */

/** Pure: validates the order and recomputes every total from the sheet's prices. */
function buildOrder_(body, items) {
  var bad = function (why) { return { ok: false, error: why }; };
  if (!body || !/^TVS-\d{6}-[A-Z0-9]{4}$/.test(body.id)) return bad('bad_id');
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 30) return bad('bad_items');
  var byCode = {}, used = {}, lines = [], monthly = 0, once = 0, total = 0;
  items.forEach(function (x) { byCode[x.c] = x; });
  for (var i = 0; i < body.items.length; i++) {
    var line = body.items[i] || {}, item = byCode[line.c];
    if (!item || used[line.c]) return bad('unknown_item');
    used[line.c] = true;
    var qty = int_(line.q, 1, 50), months = item.b === 'month' ? int_(line.m, 1, 12) : 1;
    if (!qty || !months) return bad('bad_quantity');
    var sum = item.p * qty * months;
    if (item.b === 'month') monthly += item.p * qty; else once += sum;
    total += sum;
    lines.push(item.n + ' (' + item.c + ')' + (qty > 1 ? ' × ' + qty : '') +
      (item.b === 'month' ? '، المدة بالشهور: ' + months : '') + ' = ' + sum);
  }
  var phone = digits_(body.phone);
  if (phone && !/^\d{8,15}$/.test(phone)) phone = '';
  var seenTotal = Number(body.total);
  return {
    ok: true, id: body.id, name: safe_(body.name, 60), phone: phone, lines: lines.join('\n'),
    monthly: monthly, once: once, total: total,
    note: seenTotal !== total ? 'العميل شاف إجمالي ' + (seenTotal || 0) + '، السعر اتغير' : ''
  };
}

function saveOrder_(o) {
  var cache = CacheService.getScriptCache();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: 'busy' };
  try {
    var hour = 'orders-' + Math.floor(Date.now() / 3600000);
    var count = Number(cache.get(hour)) || 0;
    if (count >= MAX_ORDERS_PER_HOUR) return { ok: false, error: 'too_many' };
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TAB.orders);
    var row = nextRow_(sheet);
    if (row > 2 && sheet.getRange(2, 1, row - 2, 1).getValues().some(function (r) { return r[0] === o.id; })) {
      return { ok: true, id: o.id, duplicate: true };
    }
    sheet.getRange(row, 4).setNumberFormat('@');
    sheet.getRange(row, 1, 1, 10).setValues([[o.id, new Date(), o.name, o.phone, o.lines, o.monthly, o.once, o.total, 'جديد', o.note]]);
    cache.put(hour, String(count + 1), 3600);
    return { ok: true, id: o.id };
  } finally {
    lock.releaseLock();
  }
}

function nextRow_(sheet) {
  var last = Math.max(sheet.getLastRow(), 1);
  var ids = sheet.getRange(1, 1, last, 1).getValues();
  while (last > 1 && !text_(ids[last - 1][0])) last--;
  if (last + 1 > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 100);
  return last + 1;
}

/* ---------- helpers ---------- */

function text_(v) { return v === null || v === undefined ? '' : String(v).trim(); }
function digits_(v) {
  return text_(v).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }).replace(/[^\d]/g, '');
}
/** A usable price is a whole number between 1 and MAX_PRICE. Anything else is 0. */
function price_(v) {
  if (typeof v !== 'number') {
    v = text_(v).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }).replace(/[,٬\s]/g, '').replace('٫', '.');
    if (!/^\d+(\.\d+)?$/.test(v)) return 0;
    v = Number(v);
  }
  v = Math.round(v);
  return isFinite(v) && v >= 1 && v <= MAX_PRICE ? v : 0;
}
function int_(v, min, max) { v = Number(v); return Math.floor(v) === v && v >= min && v <= max ? v : 0; }
/** Text from the browser. A leading = + - @ would run as a formula in the sheet, so it is quoted. */
function safe_(v, max) {
  var t = text_(v).replace(/[\u0000-\u001f]/g, ' ').slice(0, max);
  return /^[=+\-@]/.test(t) ? "'" + t : t;
}

/* ---------- sheet menu ---------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('موقع TVS')
    .addItem('حدّث أسعار الموقع دلوقتي', 'refreshPrices')
    .addToUi();
}

function refreshPrices() {
  var out = getCatalog_(true);
  SpreadsheetApp.getActiveSpreadsheet().toast('على الموقع دلوقتي ' + out.items.length + ' خدمة. راجع عمود «ملاحظة السكريبت» لو فيه تنبيه.', 'اتحدّث');
}

/** Editing the store or the settings clears the cache, so the site sees the change on its next load. */
function onEdit(e) {
  var name = e && e.range && e.range.getSheet().getName();
  if (name === TAB.store || name === TAB.settings) CacheService.getScriptCache().remove(CACHE_KEY);
}
