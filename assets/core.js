// Store logic with no DOM access. Used by app.js, backend/build.cjs and backend/test.cjs.
(function (root) {
  'use strict';
  var BILLING = { month: 'شهر', once: 'مرة واحدة', unit: 'القطعة' };
  var GROUPS = [['month', 'اشتراكات شهرية'], ['once', 'مرة واحدة'], ['unit', 'بالقطعة']];
  var MAX_QTY = 50, MONTHS = [1, 2, 3];

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; });
  }
  function money(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  function validItem(x) {
    return !!x && /^[\w-]{2,20}$/.test(x.c) && typeof x.n === 'string' && x.n.length > 0 && typeof x.d === 'string' &&
      !!BILLING[x.b] && Number.isInteger(x.p) && x.p > 0 && x.p <= 1000000 && Array.isArray(x.g);
  }
  // Returns the usable items, or null when the payload is broken, so the caller keeps the prices it has.
  function cleanCatalog(data) {
    if (!data || !Array.isArray(data.items)) return null;
    var seen = {}, items = data.items.filter(function (x) {
      if (!validItem(x) || seen[x.c]) return false;
      return (seen[x.c] = true);
    });
    return items.length ? items : null;
  }

  function clamp(v, min, max) { v = Math.floor(Number(v)); return v >= min ? Math.min(v, max) : min; }

  // Brings a saved cart in line with the current catalogue.
  function reconcile(cart, items) {
    var by = index(items), seen = {}, out = [], removed = 0, changed = 0;
    (Array.isArray(cart) ? cart : []).forEach(function (l) {
      if (!l || typeof l.c !== 'string' || seen[l.c]) return;
      seen[l.c] = true;
      var x = by[l.c];
      if (!x) { removed++; return; }
      if (l.p !== x.p) changed++;
      out.push({ c: x.c, q: clamp(l.q, 1, MAX_QTY), m: x.b === 'month' ? clamp(l.m, 1, 3) : 1, p: x.p });
    });
    return { cart: out, removed: removed, changed: changed };
  }
  function index(items) { var by = {}; items.forEach(function (x) { by[x.c] = x; }); return by; }

  function totals(cart, items) {
    var by = index(items), t = { count: 0, monthly: 0, once: 0, total: 0, from: false };
    cart.forEach(function (l) {
      var x = by[l.c];
      if (!x) return;
      t.count += l.q;
      if (x.s) t.from = true;
      if (x.b === 'month') t.monthly += x.p * l.q; else t.once += x.p * l.q;
      t.total += x.p * l.q * (x.b === 'month' ? l.m : 1);
    });
    return t;
  }

  function months(n) { return n === 1 ? 'شهر واحد' : n === 2 ? 'شهرين' : n + ' شهور'; }
  function services(n) { return n === 1 ? 'خدمة واحدة' : n === 2 ? 'خدمتين' : n <= 10 ? n + ' خدمات' : n + ' خدمة'; }

  function orderId(date, rand) {
    var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < 4; i++) s += abc[Math.floor(rand() * abc.length)];
    var two = function (n) { return ('0' + n).slice(-2); };
    return 'TVS-' + two(date.getFullYear() % 100) + two(date.getMonth() + 1) + two(date.getDate()) + '-' + s;
  }

  function message(order, cart, items) {
    var by = index(items), t = totals(cart, items), out = ['طلب جديد من موقع تكنو فيجن سوليوشنز', 'رقم الطلب: ' + order.id];
    if (order.name) out.push('الاسم: ' + order.name);
    if (order.phone) out.push('الموبايل: ' + order.phone);
    out.push('');
    cart.forEach(function (l, i) {
      var x = by[l.c], month = x.b === 'month', sum = x.p * l.q * (month ? l.m : 1);
      var parts = [];
      if (l.q > 1) parts.push('العدد ' + l.q);
      if (month) parts.push('المدة ' + months(l.m));
      out.push((i + 1) + '. ' + x.n + (parts.length ? ' (' + parts.join('، ') + ')' : '') + ': ' + money(sum) + ' ج.م');
    });
    out.push('');
    if (t.monthly) out.push('المطلوب كل شهر: ' + money(t.monthly) + ' ج.م');
    if (t.once) out.push('المطلوب مرة واحدة: ' + money(t.once) + ' ج.م');
    out.push('إجمالي الطلب: ' + money(t.total) + ' ج.م');
    if (t.from) out.push('فيه أسعار بتبدأ من، والسعر النهائي بعد الاتفاق.');
    return out.join('\n');
  }

  function row(x) {
    return '<li class="dish" data-c="' + esc(x.c) + '" data-g="' + esc(x.g.join(' ')) + '"' + (x.f ? '' : ' data-more') + '>' +
      '<div class="dish-top"><h4>' + esc(x.n) + '</h4><span class="dots"></span>' +
      '<p class="price">' + (x.s ? '<small>من</small> ' : '') + '<b>' + money(x.p) + '</b> <small>ج.م' +
      (x.b === 'month' ? ' / شهر' : x.b === 'unit' ? ' / القطعة' : '') + '</small></p></div>' +
      '<div class="dish-low"><p>' + esc(x.d) + '</p>' +
      '<button type="button" class="add" data-add="' + esc(x.c) + '" aria-label="ضيف ' + esc(x.n) + ' للطلب"><span>ضيف</span></button></div></li>';
  }
  function menu(items) {
    return GROUPS.map(function (g) {
      var list = items.filter(function (x) { return x.b === g[0]; });
      if (!list.length) return '';
      return '<section class="course" data-b="' + g[0] + '"><h3>' + g[1] + '</h3><ul>' + list.map(row).join('') + '</ul></section>';
    }).join('');
  }

  var api = {
    BILLING: BILLING, MAX_QTY: MAX_QTY, MONTHS: MONTHS, esc: esc, money: money, cleanCatalog: cleanCatalog, reconcile: reconcile,
    index: index, totals: totals, months: months, services: services, orderId: orderId, message: message, row: row, menu: menu
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TVS = api;
})(typeof self !== 'undefined' ? self : this);
