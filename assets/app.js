(function () {
  'use strict';
  var T = window.TVS, CFG = window.TVS_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };
  var calm = matchMedia('(prefers-reduced-motion: reduce)');
  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode: the page still works */ } }
  };
  var K = { cart: 'tvs-cart-2', catalog: 'tvs-catalog-2', consent: 'tvs-consent-2' };
  var DAY = 86400000;

  var items = T.cleanCatalog(JSON.parse($('catalog').textContent));
  var whatsapp = CFG.whatsapp, logOrders = true;
  var goal = 'all', expanded = false, sent = null;
  var cart = [], news = {};

  /* ---------- catalogue ---------- */
  function applyCatalog(data) {
    var next = T.cleanCatalog(data);
    if (!next) return false;
    var changed = JSON.stringify(next) !== JSON.stringify(items);
    items = next;
    var s = data.settings || {};
    if (/^\d{10,15}$/.test(s.whatsapp)) whatsapp = s.whatsapp;
    logOrders = s.logOrders !== false;
    $('banner').textContent = s.banner || '';
    $('banner').hidden = !s.banner;
    if (s.priceNote) { $('price-note').textContent = s.priceNote; $('cart-note').textContent = s.priceNote; }
    if (changed) $('menu').innerHTML = T.menu(items);
    if (changed) filter();
    syncCart();
    links();
    return true;
  }
  function loadCatalog() {
    var saved = store.get(K.catalog);
    // The last sheet prices go first: checking the cart against older saved prices could drop a valid service.
    if (!(CFG.api && saved && saved.at > Date.now() - 30 * DAY && applyCatalog(saved.data))) syncCart();
    if (!CFG.api) return;
    var stop = new AbortController();
    var timer = setTimeout(function () { stop.abort(); }, 12000);
    fetch(CFG.api, { signal: stop.signal, credentials: 'omit' })
      .then(function (r) { return r.json(); })
      .then(function (data) { if (data.ok && applyCatalog(data)) store.set(K.catalog, { at: Date.now(), data: data }); })
      .catch(function () { /* keep the prices already on the page */ })
      .then(function () { clearTimeout(timer); });
  }
  function links() {
    document.querySelectorAll('[data-wa]').forEach(function (a) { a.href = wa('السلام عليكم، عايز أستفسر عن خدمات تكنو فيجن سوليوشنز.'); });
  }
  function go(url) {
    var a = document.createElement('a');
    a.href = url; a.target = '_blank'; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
  }
  function wa(text) { return 'https://wa.me/' + whatsapp + '?text=' + encodeURIComponent(text); }

  /* ---------- filter ---------- */
  function filter() {
    var menu = $('menu'), all = goal === 'all';
    menu.classList.toggle('short', all && !expanded);
    menu.querySelectorAll('.dish').forEach(function (d) { d.hidden = !all && d.dataset.g.split(' ').indexOf(goal) < 0; });
    menu.querySelectorAll('.course').forEach(function (c) {
      c.hidden = !c.querySelector(all && !expanded ? '.dish:not([data-more])' : '.dish:not([hidden])');
    });
    document.querySelectorAll('#goals button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.goal === goal)); });
    var hiddenRows = menu.querySelectorAll('.dish[data-more]').length;
    $('more').hidden = !all || expanded || !hiddenRows;
    $('more').textContent = 'اعرض كل الخدمات (' + items.length + ')';
    marks();
  }
  function change(fn) {
    if (document.startViewTransition && !calm.matches) document.startViewTransition(fn); else fn();
  }
  function setGoal(g) { change(function () { goal = g; filter(); say(document.querySelectorAll('.dish:not([hidden])').length + ' خدمة في القايمة'); }); }

  /* ---------- cart ---------- */
  function syncCart() {
    var r = T.reconcile(cart, items), notes = [];
    cart = r.cart;
    news.changed = news.changed || r.changed > 0;
    news.removed = news.removed || r.removed > 0;
    if (news.changed) notes.push('سعر خدمة أو أكتر اتحدّث، والإجمالي تحت بالسعر الجديد.');
    if (news.removed) notes.push('فيه خدمة مبقتش متاحة واتشالت من طلبك.');
    $('alert').textContent = notes.join(' ');
    $('alert').hidden = !notes.length;
    save();
  }
  function save() { store.set(K.cart, cart); draw(); }
  function find(c) { return cart.find(function (l) { return l.c === c; }); }
  function touch() { sent = null; }
  function say(t) { $('live').textContent = t; }

  function add(code, button) {
    var x = T.index(items)[code];
    if (!x) return;
    if (find(code)) { open(); return; }
    cart.push({ c: code, q: 1, m: 1, p: x.p });
    touch(); save(); say(x.n + ' اتضاف للطلب');
    fly(button);
  }
  function fly(button) {
    if (calm.matches || !button.animate) return;
    var a = button.getBoundingClientRect(), b = $('bar').getBoundingClientRect(), el = document.createElement('span');
    el.className = 'fly'; el.textContent = 'ضيف'; el.setAttribute('aria-hidden', 'true');
    el.style.left = a.left + 'px'; el.style.top = a.top + 'px';
    document.body.appendChild(el);
    var dx = b.left + b.width / 2 - a.left - a.width / 2, dy = b.top + b.height / 2 - a.top;
    el.animate([{ transform: 'none' }, { transform: 'translate(' + dx * .4 + 'px,' + (Math.min(dy * .2, 0) - 60) + 'px) rotate(-8deg)', offset: .4 }, { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.35)', opacity: .2 }],
      { duration: 620, easing: 'cubic-bezier(.4,0,.3,1)' }).finished.catch(function () {}).then(function () {
      el.remove();
      $('bar-total').classList.remove('bump'); void $('bar-total').offsetWidth; $('bar-total').classList.add('bump');
    });
  }
  function marks() {
    var by = T.index(items);
    document.querySelectorAll('.add').forEach(function (b) {
      var on = !!find(b.dataset.add), title = by[b.dataset.add] ? by[b.dataset.add].n : '';
      b.classList.toggle('in', on);
      b.firstChild.textContent = on ? 'في طلبك' : 'ضيف';
      b.setAttribute('aria-label', on ? 'في طلبك: ' + title + '. افتح الطلب' : 'ضيف ' + title + ' للطلب');
    });
  }

  function lineHTML(l, x) {
    var month = x.b === 'month', c = T.esc(x.c), n = T.esc(x.n);
    var btn = function (act, val, text, label, extra) { return '<button type="button" data-act="' + act + '" data-c="' + c + '" data-v="' + val + '" aria-label="' + label + '"' + (extra || '') + '>' + text + '</button>'; };
    return '<li class="line"><div><h3>' + n + '</h3><b>' + T.money(x.p * l.q * (month ? l.m : 1)) + ' ج.م</b></div><div>' +
      '<div class="ctl" role="group" aria-label="العدد">' + btn('q', -1, '−', 'قلل عدد ' + n, l.q === 1 ? ' disabled' : '') + '<output>' + l.q + '</output>' + btn('q', 1, '+', 'زود عدد ' + n, l.q === T.MAX_QTY ? ' disabled' : '') + '</div>' +
      (month ? '<div class="ctl" role="group" aria-label="المدة">' + T.MONTHS.map(function (m) { return btn('m', m, m === 1 ? 'شهر' : m === 2 ? 'شهرين' : '3 شهور', n + '، ' + T.months(m), ' aria-pressed="' + (l.m === m) + '"'); }).join('') + '</div>' : '') +
      '<div class="ctl"><button type="button" class="del" data-act="x" data-c="' + c + '" aria-label="شيل ' + n + '">شيل</button></div></div></li>';
  }
  function draw() {
    var by = T.index(items), t = T.totals(cart, items), has = cart.length > 0;
    var from = t.from ? 'من ' : '', egp = function (n) { return from + T.money(n) + ' ج.م'; };
    $('count').textContent = cart.length;
    $('bar').hidden = !has;
    document.body.classList.toggle('has-cart', has);
    $('bar-count').textContent = T.services(cart.length);
    $('bar-total').textContent = egp(t.total);
    $('lines').innerHTML = cart.map(function (l) { return lineHTML(l, by[l.c]); }).join('');
    var rows = [];
    if (t.monthly) rows.push(['المطلوب كل شهر', t.monthly, '']);
    if (t.once) rows.push(['المطلوب مرة واحدة', t.once, '']);
    rows.push(['إجمالي الطلب', t.total, 'all']);
    $('sum').innerHTML = rows.map(function (r) { return '<div class="' + r[2] + '"><dt>' + r[0] + '</dt><dd>' + egp(r[1]) + '</dd></div>'; }).join('');
    $('empty').hidden = has;
    $('order').hidden = !has || !!sent;
    $('done').hidden = !has || !sent;
    marks();
  }
  function open() { sent = null; draw(); if (!$('cart').open) $('cart').showModal(); $('cart-title').focus(); }

  $('lines').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var c = b.dataset.c, act = b.dataset.act, v = Number(b.dataset.v), l = find(c);
    if (act === 'x') cart = cart.filter(function (y) { return y.c !== c; });
    else if (act === 'q') l.q = Math.min(T.MAX_QTY, Math.max(1, l.q + v));
    else l.m = v;
    touch(); save();
    var again = act !== 'x' && $('lines').querySelector('[data-act="' + act + '"][data-c="' + c + '"][data-v="' + v + '"]:not(:disabled)');
    (again || $('cart-title')).focus();
    say('الإجمالي ' + T.money(T.totals(cart, items).total) + ' جنيه');
  });

  /* ---------- checkout ---------- */
  function phoneOk(v) { return !v || /^\+?[\d٠-٩]{8,15}$/.test(v.replace(/[\s()-]/g, '')); }
  $('order').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!cart.length) return;
    var name = $('o-name').value.trim(), phone = $('o-phone').value.trim(), ok = phoneOk(phone);
    $('o-err').textContent = ok ? '' : 'رقم الموبايل ناقص أو فيه حروف. اكتبه زي 01012345678 أو سيبه فاضي.';
    $('o-phone').setAttribute('aria-invalid', String(!ok));
    if (!ok) { $('o-phone').focus(); return; }
    var order = { id: T.orderId(new Date(), Math.random), name: name, phone: phone };
    var link = wa(T.message(order, cart, items));
    go(link);
    sent = order;
    $('done-id').textContent = order.id; $('again').href = link;
    $('alert').hidden = true;
    draw(); $('cart-title').focus();
    if (CFG.api && logOrders) {
      fetch(CFG.api, {
        method: 'POST', mode: 'no-cors', keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ id: order.id, name: name, phone: phone, website: $('o-web').value, total: T.totals(cart, items).total, items: cart.map(function (l) { return { c: l.c, q: l.q, m: l.m }; }) })
      }).catch(function () { /* the WhatsApp message carries the whole order */ });
    }
  });
  $('edit').addEventListener('click', open);
  $('fresh').addEventListener('click', function () { cart = []; touch(); save(); $('cart').close(); });
  $('close').addEventListener('click', function () { $('cart').close(); });
  $('browse').addEventListener('click', function () { $('cart').close(); $('store').scrollIntoView(); });
  $('cart').addEventListener('click', function (e) { if (e.target === $('cart')) $('cart').close(); });
  $('cart').addEventListener('close', function () { news = {}; $('alert').hidden = true; });

  $('ask').addEventListener('submit', function (e) {
    e.preventDefault();
    var text = $('ask-text').value.trim(), name = $('ask-name').value.trim();
    $('ask-err').textContent = text ? '' : 'اكتب محتاج إيه الأول، ولو سطر واحد.';
    $('ask-text').setAttribute('aria-invalid', String(!text));
    if (!text) { $('ask-text').focus(); return; }
    go(wa((name ? 'السلام عليكم، أنا ' + name + '.\n' : 'السلام عليكم.\n') + text));
  });

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-add],[data-open],[data-goal]');
    if (!b) return;
    if (b.dataset.add) add(b.dataset.add, b);
    else if (b.dataset.goal) setGoal(b.dataset.goal);
    else open();
  });
  $('more').addEventListener('click', function () {
    var first = document.querySelector('.dish[data-more] .add');
    change(function () { expanded = true; filter(); if (first) first.focus({ preventScroll: true }); });
  });

  /* ---------- hero replay ---------- */
  if (!calm.matches && $('board').animate) {
    $('replay').hidden = false;
    $('replay').addEventListener('click', function () {
      $('board').getAnimations({ subtree: true }).forEach(function (a) { a.cancel(); a.play(); });
    });
  }

  /* ---------- analytics, only after consent ---------- */
  function script(src) { var s = document.createElement('script'); s.async = true; s.src = src; document.head.appendChild(s); }
  function analytics() {
    if (window.dataLayer) return;
    window.dataLayer = [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date()); window.gtag('config', 'G-L13LZW4TWD');
    script('https://www.googletagmanager.com/gtag/js?id=G-L13LZW4TWD');
    window.hj = function () { (window.hj.q = window.hj.q || []).push(arguments); };
    window._hjSettings = { hjid: 6579335, hjsv: 6 };
    script('https://static.hotjar.com/c/hotjar-6579335.js?sv=6');
  }
  function consent(v) { store.set(K.consent, v); $('consent').hidden = true; if (v === 'yes') analytics(); else if (window.dataLayer) location.reload(); }
  var choice = store.get(K.consent);
  if (choice === 'yes') analytics();
  else if (choice !== 'no') addEventListener('scroll', function () { $('consent').hidden = false; }, { once: true, passive: true });
  $('yes').addEventListener('click', function () { consent('yes'); });
  $('no').addEventListener('click', function () { consent('no'); });
  $('cookies').addEventListener('click', function () { $('consent').hidden = false; $('yes').focus(); });

  /* ---------- start ---------- */
  $('goals').hidden = false;
  cart = store.get(K.cart);
  loadCatalog(); filter(); links();
  // Lay out the rest of the page in small steps, so in-page links land in the right place.
  var idle = window.requestIdleCallback || function (f) { setTimeout(f, 60); };
  var later = [].slice.call(document.querySelectorAll('main > section:not(.hero)'));
  addEventListener('load', function next() {
    var s = later.shift();
    if (s) { s.style.contentVisibility = 'visible'; idle(next); }
  });
  addEventListener('storage', function (e) { if (e.key === K.cart) { cart = T.reconcile(store.get(K.cart), items).cart; draw(); } });
})();
