/* Kontrolli i tokenëve dhe qasjes — ekzekutohet brenda çdo faqeje në shfletues. */
(function () {
  var Q = new URLSearchParams(location.search);
  var MODE = Q.get('kontroll');
  var FS = ['label', 'desk', 'body', 'title-s', 'title', 'display'];
  var SP = ['0', '1', '2', '3', '4', '6', '8', '12', '16'];
  var RAD = ['0', 'xs', 's', 'm', 'l', 'xl', 'pill'];
  var BW = ['0', '1', '2', '3', '4'];
  var root = document.documentElement;

  function rootPx() { return parseFloat(getComputedStyle(root).fontSize) || 16; }
  function toPx(v) {
    v = v.trim();
    var c = /^clamp\(\s*([\d.]+)rem\s*,\s*([\d.]+)rem\s*\+\s*([\d.]+)vw\s*,\s*([\d.]+)rem\s*\)$/.exec(v);
    if (c) return Math.min(Math.max(c[1] * rootPx(), c[2] * rootPx() + c[3] * window.innerWidth / 100), c[4] * rootPx());
    if (/rem$/.test(v)) return parseFloat(v) * rootPx();
    return parseFloat(v);
  }
  function tokens() {
    var cs = getComputedStyle(root), t = { fs: {}, sp: {}, rad: {}, bw: {} };
    FS.forEach(function (n) { t.fs[n] = toPx(cs.getPropertyValue('--fs-' + n)); });
    SP.forEach(function (n) { t.sp[n] = toPx(cs.getPropertyValue('--sp-' + n)); });
    var desk = document.querySelector('.desk');
    if (desk) {
      var wg = getComputedStyle(desk).getPropertyValue('--work-gutter');
      if (wg && wg.trim()) t.sp['work-gutter'] = toPx(wg);
    }
    RAD.forEach(function (n) { t.rad[n] = toPx(cs.getPropertyValue('--r-' + n)); });
    BW.forEach(function (n) { t.bw[n] = toPx(cs.getPropertyValue('--bw-' + n)); });
    return t;
  }
  function inSet(px, set) { for (var k in set) if (Math.abs(set[k] - px) < 0.06) return k; return null; }
  function name(el) {
    var c = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '';
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + c;
  }
  function add(map, key, el) { if (!map[key]) map[key] = { n: 0, eg: name(el) }; map[key].n++; }
  function hasText(el) {
    if (el.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]), select, textarea')) return true;
    for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 && n.nodeValue.trim()) return true;
    return false;
  }
  function rendered(el) { return el.getClientRects().length > 0; }

  function audit() {
    var T = tokens(), r = {
      state: location.hash.slice(1) || '(fillestare)', width: window.innerWidth, locale: (window.Radha && Radha.locale) || '',
      sizes: {}, weights: {}, pairs: {}, offSize: {}, offSpace: {}, offRadius: {}, offStroke: {},
      inline: document.querySelectorAll(':root[style], head[style], head [style], body[style], body [style]').length,
      styleTags: document.querySelectorAll('head style, body style').length,
      elements: 0
    };
    var all = document.body.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.closest('svg') || /^(SCRIPT|STYLE|LINK|META|TITLE|BR|OPTION|SYMBOL|DEFS)$/.test(el.tagName) || !rendered(el)) continue;
      r.elements++;
      var cs = getComputedStyle(el);
      if (hasText(el)) {
        var px = parseFloat(cs.fontSize), k = inSet(px, T.fs);
        add(r.sizes, px, el);
        if (!k) add(r.offSize, px + 'px', el);
        add(r.weights, cs.fontWeight, el);
        if (cs.fontWeight !== '400' && cs.fontWeight !== '600') add(r.offSize, 'pesha ' + cs.fontWeight, el);
        add(r.pairs, px + '/' + (cs.lineHeight === 'normal' ? 'normal' : parseFloat(cs.lineHeight)), el);
      }
      ['marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'rowGap', 'columnGap'].forEach(function (p) {
        var v = cs[p];
        if (!v || v === 'normal' || v === 'auto') return;
        var n = parseFloat(v);
        if (isNaN(n) || inSet(n, T.sp)) return;
        add(r.offSpace, p + ' ' + v, el);
      });
      if (el.matches('input[type=checkbox], input[type=radio], input[type=file], progress')) continue;
      ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'].forEach(function (p) {
        var n = parseFloat(cs[p]);
        if (isNaN(n) || inSet(n, T.rad)) return;
        add(r.offRadius, cs[p], el);
      });
      ['borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'].forEach(function (p) {
        var n = parseFloat(cs[p]);
        if (isNaN(n) || inSet(n, T.bw)) return;
        add(r.offStroke, cs[p], el);
      });
    }
    r.nSizes = Object.keys(r.sizes).length;
    r.nWeights = Object.keys(r.weights).length;
    r.hscroll = root.scrollWidth > window.innerWidth + 1;
    r.overflow = [];
    document.querySelectorAll('.app .btn, .app .chip, .app .tag, .app .m-nav a, .app .choice, .app th, .app .facts > div, .app h1, .app h2').forEach(function (el) {
      if (rendered(el) && el.scrollWidth > el.clientWidth + 1) r.overflow.push(name(el));
    });
    var m = window.Radha ? Radha.measure(true) : { all: 0, small: 0, under44: 0 };
    r.targets = m.all; r.small = m.small; r.under44 = m.under44;
    var nav = document.querySelectorAll('.m-nav a');
    r.member = !!document.querySelector('.member');
    r.navLast = nav.length ? nav[nav.length - 1].textContent.trim() : null;
    r.headHelp = !!document.querySelector('.m-top a[href*="#help"], .m-top [data-public-help-now], .m-top [data-v135-help], .m-top a[href*="sherbimi-06"]');
    r.autocomplete = [];
    document.querySelectorAll('.app input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden])').forEach(function (i) {
      if (rendered(i)) r.autocomplete.push((i.id || i.type) + '=' + (i.getAttribute('autocomplete') || 'NONE'));
    });
    r.langParts = document.querySelectorAll('.app [lang]').length;
    r.pass = !Object.keys(r.offSize).length && !Object.keys(r.offSpace).length && !Object.keys(r.offRadius).length && !Object.keys(r.offStroke).length &&
      r.nSizes <= 4 && r.nWeights <= 2 && !r.inline && !r.styleTags;
    return r;
  }

  function focusCheck() {
    var nav = document.querySelector('.m-nav'), out = { checked: 0, hidden: [], partly: [] };
    if (!nav || getComputedStyle(nav).position !== 'sticky') return out;
    document.querySelectorAll('.member main a, .member main button, .member main input, .member main select, .member main textarea').forEach(function (el) {
      if (!rendered(el) || el.disabled) return;
      el.focus();
      if (document.activeElement !== el) return;
      out.checked++;
      var a = el.getBoundingClientRect(), b = nav.getBoundingClientRect();
      if (a.bottom <= b.top || a.top >= b.bottom) return;
      if (a.top >= b.top - 1) out.hidden.push(name(el)); else out.partly.push(name(el));
    });
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    window.scrollTo(0, 0);
    return out;
  }

  function summary(r) {
    function list(o) { return Object.keys(o).map(function (k) { return k + ' ×' + o[k].n + ' (' + o[k].eg + ')'; }).join('; '); }
    var s = (r.pass ? 'KALOI' : 'DËSHTOI') + ' · ' + r.elements + ' elemente · madhësitë ' + Object.keys(r.sizes).sort(function (a, b) { return a - b; }).join(', ') + ' px (' + r.nSizes + ' nga maksimumi 4) · peshat ' + Object.keys(r.weights).join(', ');
    if (Object.keys(r.offSize).length) s += ' · JO TOKEN SHKRIMI: ' + list(r.offSize);
    if (Object.keys(r.offSpace).length) s += ' · JO TOKEN HAPËSIRE: ' + list(r.offSpace);
    if (Object.keys(r.offRadius).length) s += ' · JO TOKEN RREZEJE: ' + list(r.offRadius);
    if (Object.keys(r.offStroke).length) s += ' · JO TOKEN VIJE: ' + list(r.offStroke);
    if (r.inline) s += ' · ' + r.inline + ' atribute style';
    if (r.styleTags) s += ' · ' + r.styleTags + ' blloqe <style>';
    if (r.hscroll) s += ' · rrëshqitje horizontale';
    if (r.overflow.length) s += ' · tekst i tejkaluar: ' + r.overflow.join(', ');
    if (r.small) s += ' · ' + r.small + ' kontrolle nën 24 px';
    return s;
  }

  var btn = document.getElementById('proto-audit');
  if (btn) btn.addEventListener('click', function () {
    var r = audit(), out = document.getElementById('proto-audit-out');
    out.textContent = summary(r);
    out.className = r.pass ? '' : 'audit-fail';
  });

  if (!MODE || window.parent === window) return;
  if (MODE === 'spacing') root.dataset.textspacing = '1';
  var states = window.STATES ? window.STATES.map(function (s) { return s.id; }) : [null];
  var results = [], n = 0;
  function step() {
    var r = audit();
    if (MODE === 'tokens') r.focus = focusCheck();
    results.push(r);
    n++;
    if (n >= states.length) {
      window.parent.postMessage({ radhaAudit: true, page: location.pathname.split('/').pop(), search: location.search, mode: MODE, width: window.innerWidth, locale: (window.Radha && Radha.locale) || '', title: document.title, lang: root.lang, results: results }, '*');
      return;
    }
    location.hash = states[n];
    setTimeout(step, 150);
  }
  function start() {
    if (states[0] && location.hash.slice(1) !== states[0]) location.hash = states[0];
    setTimeout(step, 250);
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(start, start); else start();
})();
