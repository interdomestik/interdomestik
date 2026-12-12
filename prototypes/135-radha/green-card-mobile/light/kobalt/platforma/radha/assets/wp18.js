/* WP-18 · Rrjedha e zyrës së Shkupit — Faza 4 ("Drita Civile").
   Rasti, anëtarja, llogaritë dhe veprimet e ushtrimit janë sintetike.
   Një rast (CASE.ref), dy punonjës (P.p1, P.p2), një ditë pune: e hënë, 30 nëntor 2026, Europe/Skopje. */
(function () {
  var F = window.RadhaFormat, R = window.Radha, esc = R.esc;
  var DAY = '2026-11-30';

  function iso(hm, day) { return (day || DAY) + 'T' + hm + ':00+01:00'; }
  function time(hm) { return '<time class="num" datetime="' + iso(hm) + '">' + F.time(iso(hm), 'sq') + '</time>'; }
  function day(d) { return '<time class="num" datetime="' + d + '">' + F.day(d, 'sq') + '</time>'; }
  function stamp(hm, d) { return '<time class="muted num" datetime="' + iso(hm, d) + '">' + F.shortTime(iso(hm, d), 'sq') + '</time>'; }
  function chip(when) {
    if (when === 0) return '<span class="chip chip-today">Sot</span>';
    if (!when) return '<span class="chip chip-none">Pa datë</span>';
    return '<span class="chip">' + F.day(when, 'sq') + '</span>';
  }

  var P = {
    op: { n: 'Operatori (për t’u caktuar)', i: 'OP', role: 'operator i platformës', scope: 'mjedisi i provës' },
    ad: { n: 'Administratori i subjektit (për t’u caktuar)', i: 'AD', role: 'administratore e entitetit', scope: 'Interdomestik DOOEL Shkup' },
    mg: { n: 'Gazmend Abazi', i: 'GA', role: 'kryeasistent i zyrës', scope: 'dega Shkup Qendër' },
    p1: { n: 'Punonjësja 1 (për t’u caktuar)', i: 'P1', role: 'Punonjësja 1', scope: 'dega Shkup Qendër' },
    p2: { n: 'Punonjësi 2 (për t’u caktuar)', i: 'P2', role: 'Punonjësi 2', scope: 'dega Shkup Qendër' },
    cv: { n: 'Zëvendësuesja (për t’u caktuar)', i: 'ZV', role: 'zëvendësuese', scope: 'dega Shkup Qendër' }
  };
  var CASE = {
    ref: 'CLM-MK-2026-000164',
    title: 'Green Card: aksident me veturë me targa të huaja, Çair',
    member: 'Liridona Saliu',
    memberNo: 'ANT-MK-2026-000418',
    outside: 'Korrespondenti Delta',
    insurer: 'Siguruesi Delta',
    foreign: 'CLM-MK-2026-000907'
  };
  var PARTY = { office: 'Radha jonë', member: 'Radha e anëtarit', third: 'Presim palën tjetër' };

  function asg(k) { return '<span class="asg">' + P[k].i + '</span> ' + esc(P[k].n); }
  function sub(k, hm) {
    return asg(k) + (k === 'mg' ? ' · ' + P[k].role : '') + ' · ' + P[k].scope + ' · ' + F.weekday(DAY, 'sq') + ' · përditësuar ' + time(hm);
  }
  function side(k, cur) {
    var links = k === 'mg'
      ? [['shift', 'calendar', 'Turni i sotëm', 'wp18-shift.html#close']]
      : [['queue', 'list', 'Radha ime', 'wp18-queue.html#' + k + '-start'], ['find', 'search', 'Gjej anëtarin', 'wp18-find.html?as=' + k + '#search']];
    return '<span class="wordmark">Interdomestik</span><h2>' + (k === 'mg' ? 'Zyra' : 'Puna ime') + '</h2>' + links.map(function (l) {
      return '<a href="' + l[3] + '"' + (l[0] === cur ? ' aria-current="page"' : '') + '><span>' + R.icon(l[1], 'i-s') + l[2] + '</span></a>';
    }).join('') + '<h2>Prova</h2><a href="wp18.html"><span>' + R.icon('flag', 'i-s') + 'Rrjedha e provës</span></a><a href="index.html"><span>' + R.icon('house', 'i-s') + 'Të gjitha ekranet</span></a>';
  }
  function mod(items, extra) {
    /* Kalimi B: klasa «mod» e fsheh këtë kuti kur rishikuesi fik «Mjetet e moderatorit» te shiriti i prototipit. */
    return '<div class="demo mod"><p class="cap">Prototip · vetëm për moderatorin: ndërrim seance dhe ngjarje të simuluara</p>' + (extra || '') +
      '<div class="btn-row btn-row-end">' + items.map(function (i) { return '<a class="btn btn-s" href="' + i[1] + '">' + esc(i[0]) + '</a>'; }).join('') + '</div></div>';
  }
  function kv(pairs) {
    return '<dl class="kv">' + pairs.map(function (p) { return '<dt>' + p[0] + '</dt><dd>' + p[1] + '</dd>'; }).join('') + '</dl>';
  }
  function note(kind, mark, title, body, btns) {
    return '<div class="note' + (kind ? ' note-' + kind : '') + '">' + R.mark(mark) + '<div><b>' + title + '</b>' + body + '</div>' +
      (btns ? '<div class="btn-row btn-row-end">' + btns + '</div>' : '') + '</div>';
  }
  function relay(party) {
    var list = [['member', 'Anëtari'], ['office', 'Zyra jonë'], ['third', 'Pala tjetër']];
    return '<div class="relay" aria-label="Stafeta e radhës">' + list.map(function (it) {
      return '<div class="relay-item" data-party="' + it[0] + '" data-active="' + (it[0] === party ? '1' : '0') + '">' +
        R.mark(it[0], 'mark-s') + '<span>' + it[1] + '</span></div>';
    }).join('') + '</div>';
  }
  function mem(k, d) { try { var v = sessionStorage.getItem('wp18-' + k); return v == null || v === '' ? d : v; } catch (e) { return d; } }
  function put(k, v) {
    var key = 'wp18-' + k, value = String(v);
    try {
      sessionStorage.setItem(key, value);
      return sessionStorage.getItem(key) === value;
    } catch (e) { return false; }
  }

  function dateOnly(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var date = new Date(value + 'T00:00:00Z');
    return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }
  function parsedRecord(value) { try { return JSON.parse(value); } catch (e) { return null; } }
  function filled(value) { return typeof value === 'string' && value.trim() !== ''; }

  var contactExample = 'Të dijë çfarë pritet prej saj.';
  var documentRequestExample = { reason: 'Për t’ia dërguar kërkesën palës që e trajton dëmin.', when: '2026-12-02' };
  function validDocumentRequest(record) { return record && filled(record.reason) && dateOnly(record.when); }
  function savedDocumentRequest() {
    var record = parsedRecord(mem('doc-request', ''));
    return validDocumentRequest(record) ? record : null;
  }
  function storeDocumentRequest(record) { return validDocumentRequest(record) && put('doc-request', JSON.stringify(record)); }

  var handoverExample = {
    why: 'Ndërrim turni: turni im mbaron në 12:30.',
    done: 'Shqyrtimi fillestar u krye. Dokumenti që mungonte erdhi dhe u kontrollua.',
    left: 'Dërgimi i kërkesës te pala e jashtme dhe ndjekja e përgjigjes.',
    next: 'Dërgo kërkesën te pala e jashtme',
    check: '2026-12-03'
  };
  function validHandover(record) {
    return record && (record.to === 'p2' || record.to === 'cv') &&
      ['why', 'done', 'left', 'next'].every(function (key) { return filled(record[key]); }) &&
      (record.check === '' || dateOnly(record.check));
  }
  function handover() {
    var next = mem('h-next', handoverExample.next), record = parsedRecord(next);
    if (record && record.version === 1 && validHandover(record)) return record;
    var check = mem('h-check', handoverExample.check);
    return {
      why: mem('h-why', handoverExample.why), done: mem('h-done', handoverExample.done),
      left: mem('h-left', handoverExample.left), next: next, check: dateOnly(check) ? check : ''
    };
  }
  function storeHandover(record) {
    /* Çelësi i vjetër i hapit pasues mban tani gjithë dorëzimin në një shkrim. */
    return validHandover(record) && put('h-next', JSON.stringify(Object.assign({ version: 1 }, record)));
  }

  var outcomeExample = {
    reason: 'Përgjigjja e palës së jashtme, 30 nëntor, 15:12',
    message: 'Pala tjetër e konfirmoi: sigurimi i veturës tjetër ishte i vlefshëm në ditën e aksidentit. Kjo nuk është vendim për dëmshpërblimin. Vendimin e merr siguruesi; për të nuk kemi datë.',
    when: '2026-12-14',
    attempt: 'first'
  };
  var outcomeFixture = Object.assign({}, outcomeExample, { reason: 'Përgjigjja e palës së jashtme, 15:12' });

  function validOutcome(r) {
    return r && filled(r.reason) && filled(r.message) && dateOnly(r.when) && (r.attempt === 'first' || r.attempt === 'retry');
  }

  function resultState() {
    var raw = mem('save', '');
    if (raw === 'first' || raw === 'retry') {
      return { saved: Object.assign({}, outcomeFixture, { message: mem('o-msg', outcomeFixture.message), attempt: raw }), draft: null };
    }
    var state = parsedRecord(raw);
    return {
      saved: state && validOutcome(state.saved) ? state.saved : null,
      draft: state && validOutcome(state.draft) ? state.draft : null
    };
  }

  function storeOutcome(record, pending) {
    if (!validOutcome(record)) return false;
    var state = pending ? { saved: resultState().saved, draft: record } : { saved: record, draft: null };
    return put('save', JSON.stringify(state));
  }

  /* Kalimi B: shënim që e sheh vetëm rishikuesi (klasa .rv). Nuk i shfaqet as stafit, as anëtarit në pamjen e rolit. */
  function rv(text) { return '<p class="rv rv-note"><b>Pamja e rishikuesit.</b> ' + text + '</p>'; }
  /* Kalimi B: lista po lexohet. Skeleti shfaqet pas një sekonde; numrat nuk shfaqen si zero gjatë leximit. */
  function loading(label) {
    return '<div aria-busy="true"><p role="status">' + label + '</p><div class="stack"><div class="sk sk-title"></div><div class="sk sk-line"></div><div class="sk sk-line"></div><div class="sk sk-block"></div></div></div>';
  }

  window.WP18 = { DAY: DAY, P: P, CASE: CASE, PARTY: PARTY, iso: iso, time: time, day: day, stamp: stamp, chip: chip, asg: asg, sub: sub, side: side, mod: mod, kv: kv, note: note, relay: relay, mem: mem, put: put, rv: rv, loading: loading,
    contactExample: contactExample, documentRequestExample: documentRequestExample, savedDocumentRequest: savedDocumentRequest,
    storeDocumentRequest: storeDocumentRequest, handoverExample: handoverExample, handover: handover, storeHandover: storeHandover,
    outcomeExample: outcomeExample, outcomeFixture: outcomeFixture, resultState: resultState, storeOutcome: storeOutcome };
})();
