/* Rastet e provës për hyrjen me kod (Radha B). Të dhëna sintetike.
   I njëjti skedar ekzekutohet në shfletues (prova-hyrja.html) dhe në Node (prova/hyrja.prove.cjs),
   që të dy provat të kontrollojnë saktësisht të njëjtat pritje. Nuk ka DOM dhe nuk ka rrjet. */
(function (root) {
  'use strict';

  /* id · pse · pyetja · pritja. «to» null = mbetet në të njëjtin ekran me mesazh gabimi. */
  var CASES = [
    { id: 'H01', pse: 'Kodi i vlefshëm i hyrjes, anëtare sintetike e përshtatshme: hyrja përfundon te hapësira e anëtarit', q: { scenario: 'sherbim-kod', purpose: 'signin', code: '246810' }, pret: { ok: true, outcome: 'accepted', page: 'member-home.html', state: '' } },
    { id: 'H02', pse: 'I njëjti kod në hapjen publike', q: { scenario: 'publik', purpose: 'signin', code: '246810' }, pret: { ok: true, outcome: 'accepted', page: 'member-home.html', state: '' } },
    { id: 'H03', pse: 'Pa konfigurim: edhe kodi i vlefshëm i hyrjes mbetet i mbyllur', q: { scenario: '', purpose: 'signin', code: '246810' }, pret: { ok: false, outcome: 'signin-code-closed', page: 'member-join.html', state: 'signin-code-off' } },
    { id: 'H04', pse: 'Kodi i hyrjes ka skaduar: ekrani i kodit të ri të hyrjes, jo ai i anëtarësimit', q: { scenario: 'sherbim-kod', purpose: 'signin', code: '135790' }, pret: { ok: false, outcome: 'expired', page: 'member-join.html', state: 'signin-code-expired' } },
    { id: 'H05', pse: 'Kodi i anëtarësimit i shkruar te hyrja: refuzohet, mbetet te hyrja', q: { scenario: 'sherbim-kod', purpose: 'signin', code: '112233' }, pret: { ok: false, outcome: 'no-match', page: null, state: null } },
    { id: 'H06', pse: 'Kodi i skaduar i anëtarësimit i shkruar te hyrja: refuzohet njësoj', q: { scenario: 'publik', purpose: 'signin', code: '445566' }, pret: { ok: false, outcome: 'no-match', page: null, state: null } },
    { id: 'H07', pse: 'Kod që nuk është në tabelën sintetike: refuzohet', q: { scenario: 'sherbim-kod', purpose: 'signin', code: '000000' }, pret: { ok: false, outcome: 'no-match', page: null, state: null } },
    { id: 'H08', pse: 'Faza e shërbimit pa skenar të përshtatshëm: as kodi i vlefshëm nuk hap hyrjen me kod', q: { scenario: 'sherbim', purpose: 'signin', code: '246810' }, pret: { ok: false, outcome: 'signin-code-closed', page: 'member-join.html', state: 'signin-code-off' } },
    { id: 'H09', pse: 'Shitjet e mëvonshme: hyrja me kod nuk ofrohet', q: { scenario: 'shitje', purpose: 'signin', code: '246810' }, pret: { ok: false, outcome: 'signin-code-closed', page: 'member-join.html', state: 'signin-code-off' } },
    { id: 'H10', pse: 'Skenar i panjohur = konfigurimi mungon: rruga më e mbyllur', q: { scenario: 'nuk-ekziston', purpose: 'signin', code: '246810' }, pret: { ok: false, outcome: 'signin-code-closed', page: 'member-join.html', state: 'signin-code-off' } },
    { id: 'H11', pse: 'Emër skenari që përplaset me vetitë e objektit: trajtohet si i panjohur', q: { scenario: 'constructor', purpose: 'signin', code: '246810' }, pret: { ok: false, outcome: 'signin-code-closed', page: 'member-join.html', state: 'signin-code-off' } },
    { id: 'H12', pse: 'Kodi i lidhur me një identitet tjetër nga ai sintetik: refuzohet', q: { scenario: 'sherbim-kod', purpose: 'signin', code: '246810', identity: 'dikush@shembull.test' }, pret: { ok: false, outcome: 'no-match', page: null, state: null } },
    { id: 'A01', pse: 'Kodi i anëtarësimit ruan rrugën e vet: kontrolli para pagesës', q: { scenario: 'publik', purpose: 'signup', code: '112233' }, pret: { ok: true, outcome: 'accepted', page: 'member-join.html', state: 'review' } },
    { id: 'A02', pse: 'E njëjta gjë në pamjen e rishikimit të zgjedhur qartë', q: { scenario: 'rishikim', purpose: 'signup', code: '112233' }, pret: { ok: true, outcome: 'accepted', page: 'member-join.html', state: 'review' } },
    { id: 'A03', pse: 'Kodi i anëtarësimit ka skaduar: ekrani «Kodi nuk erdhi, ose skadoi»', q: { scenario: 'publik', purpose: 'signup', code: '445566' }, pret: { ok: false, outcome: 'expired', page: 'member-join.html', state: 'codehelp' } },
    { id: 'A04', pse: 'Kodi i hyrjes i shkruar tek anëtarësimi: refuzohet, pagesa nuk hapet', q: { scenario: 'publik', purpose: 'signup', code: '246810' }, pret: { ok: false, outcome: 'no-match', page: null, state: null } },
    { id: 'A05', pse: 'Faza e shërbimit: anëtarësimi i ri është i mbyllur edhe me kod të vlefshëm', q: { scenario: 'sherbim', purpose: 'signup', code: '112233' }, pret: { ok: false, outcome: 'signup-closed', page: 'member-join.html', state: 'mbyllur' } },
    { id: 'A06', pse: 'Skenari me hyrje me kod nuk e hap anëtarësimin', q: { scenario: 'sherbim-kod', purpose: 'signup', code: '112233' }, pret: { ok: false, outcome: 'signup-closed', page: 'member-join.html', state: 'mbyllur' } },
    { id: 'A07', pse: 'Shitjet e mëvonshme: blerja vetë-shërbyese mbetet e mbyllur', q: { scenario: 'shitje', purpose: 'signup', code: '112233' }, pret: { ok: false, outcome: 'signup-closed', page: 'member-join.html', state: 'mbyllur' } },
    { id: 'F01', pse: 'Pesë shifra', q: { scenario: 'publik', purpose: 'signin', code: '24681' }, pret: { ok: false, outcome: 'format', page: null, state: null } },
    { id: 'F02', pse: 'Shkronja', q: { scenario: 'publik', purpose: 'signin', code: 'abcdef' }, pret: { ok: false, outcome: 'format', page: null, state: null } },
    { id: 'F03', pse: 'Bosh', q: { scenario: 'publik', purpose: 'signup', code: '' }, pret: { ok: false, outcome: 'format', page: null, state: null } },
    { id: 'F04', pse: 'Numër në vend të tekstit', q: { scenario: 'publik', purpose: 'signin', code: 246810 }, pret: { ok: false, outcome: 'format', page: null, state: null } },
    { id: 'F05', pse: 'Qëllim i panjohur', q: { scenario: 'publik', purpose: 'checkout', code: '112233' }, pret: { ok: false, outcome: 'unknown-purpose', page: null, state: null } },
    { id: 'F06', pse: 'Pa qëllim', q: { scenario: 'publik', code: '246810' }, pret: { ok: false, outcome: 'unknown-purpose', page: null, state: null } }
  ];

  var EFFECTIVE = [
    ['sherbim', 'review', 'mbyllur'], ['sherbim', 'provider', 'mbyllur'], ['sherbim', 'price', 'mbyllur'], ['sherbim', 'code', 'mbyllur'],
    ['sherbim', 'active', 'mbyllur'], ['sherbim', 'signin', 'signin'], ['sherbim', 'signin-code', 'signin-code-off'],
    ['sherbim', 'signin-code-expired', 'signin-code-off'], ['sherbim', 'wp18', 'wp18'],
    ['sherbim-kod', 'signin-code', 'signin-code'], ['sherbim-kod', 'review', 'mbyllur'],
    ['shitje', 'review', 'mbyllur'], ['shitje', 'signin-code', 'signin-code-off'],
    ['publik', 'review', 'review'], ['publik', 'signin-code', 'signin-code'], ['publik', 'code', 'code'],
    ['rishikim', 'review', 'review'], ['rishikim', 'signin-code', 'signin-code'],
    ['', 'review', 'mbyllur'], ['', 'signin-code', 'signin-code-off'], [null, 'provider', 'mbyllur'],
    ['nuk-ekziston', 'review', 'mbyllur'], ['nuk-ekziston', 'signin-code', 'signin-code-off'], ['__proto__', 'provider', 'mbyllur']
  ];

  var SCENARIO_NAMES = ['', 'rishikim', 'sherbim', 'sherbim-kod', 'shitje', 'publik', 'nuk-ekziston', 'constructor', '__proto__', 'toString'];
  var CODE_POOL = ['246810', '135790', '112233', '445566', '000000', '999999', '123456', '24681', '2468100', 'abcdef', '', ' 246810', '246810 '];

  function show(r) {
    if (!r) return 'pa përgjigje';
    return (r.ok ? 'pranuar' : 'refuzuar') + ' · ' + r.outcome + ' · ' + (r.to ? r.to.page + (r.to.state ? '#' + r.to.state : '') : 'mbetet në ekran');
  }
  function want(p) {
    return (p.ok ? 'pranuar' : 'refuzuar') + ' · ' + p.outcome + ' · ' + (p.page ? p.page + (p.state ? '#' + p.state : '') : 'mbetet në ekran');
  }

  /* Shkelje e ndarjes: një degë hyrjeje që mbërrin te pagesa ose te hapat e anëtarësimit,
     ose një degë anëtarësimi që mbërrin te hapësira e anëtarit. */
  function violation(H, purpose, r) {
    if (!r || !r.to) return null;
    if (purpose === 'signin' && r.to.page === H.JOIN && H.FORBIDDEN_FOR_SIGNIN.indexOf(r.to.state) > -1) return 'hyrja çoi te ' + r.to.page + '#' + r.to.state;
    if (purpose === 'signin' && r.ok && r.to.page !== H.HOME) return 'hyrja u pranua pa mbaruar te hapësira e anëtarit';
    if (purpose === 'signup' && r.to.page === H.HOME) return 'anëtarësimi çoi te hapësira e anëtarit';
    if (purpose === 'signup' && r.ok && !(r.to.page === H.JOIN && r.to.state === 'review')) return 'anëtarësimi u pranua jashtë rrugës së vet';
    return null;
  }

  function sweep(H, fn) {
    var n = 0, bad = [];
    SCENARIO_NAMES.forEach(function (sc) {
      ['signin', 'signup'].forEach(function (purpose) {
        CODE_POOL.forEach(function (code) {
          n++;
          var v = violation(H, purpose, fn({ scenario: sc, purpose: purpose, code: code }));
          if (v) bad.push('[' + (sc || 'pa parametër') + ' · ' + purpose + ' · «' + code + '»] ' + v);
        });
      });
    });
    return { n: n, bad: bad };
  }

  /* Gjithë hapësira e kodeve me 6 shifra, për një skenar dhe një qëllim. */
  function exhaust(H, scenario, purpose) {
    var c = { accepted: [], expired: [], other: 0, bad: [] };
    for (var i = 0; i < 1000000; i++) {
      var code = ('00000' + i).slice(-6), r = H.resolve({ scenario: scenario, purpose: purpose, code: code });
      var v = violation(H, purpose, r);
      if (v) c.bad.push(code + ': ' + v);
      if (r.ok) c.accepted.push(code); else if (r.outcome === 'expired') c.expired.push(code); else c.other++;
    }
    return c;
  }

  function run(H) {
    var rows = [];
    function add(id, grup, pse, pret, mori, ok) { rows.push({ id: id, grup: grup, pse: pse, pret: pret, mori: mori, ok: !!ok }); }

    CASES.forEach(function (c) {
      var r = H.resolve(c.q), p = c.pret;
      var ok = r.ok === p.ok && r.outcome === p.outcome && (p.page === null ? r.to === null : !!r.to && r.to.page === p.page && r.to.state === p.state);
      add(c.id, 'Rastet', c.pse + ' [' + (c.q.scenario || 'pa parametër') + ' · ' + (c.q.purpose || 'pa qëllim') + ' · «' + c.q.code + '»]', want(p), show(r), ok);
    });

    var s = sweep(H, H.resolve);
    add('S01', 'Ndarja', 'Çdo skenar × çdo qëllim × çdo kod i grupit: asnjë degë nuk kalon në rrugën tjetër (' + s.n + ' kombinime)', '0 shkelje', s.bad.length + ' shkelje' + (s.bad.length ? ': ' + s.bad.slice(0, 3).join(' | ') : ''), s.bad.length === 0);

    var e1 = exhaust(H, 'sherbim-kod', 'signin');
    add('S02', 'Ndarja', 'Hyrja: të gjitha 1 000 000 vlerat me 6 shifra. Pranohet vetëm kodi sintetik i hyrjes', 'pranuar: 246810 · skaduar: 135790 · të tjerat refuzohen · 0 shkelje',
      'pranuar: ' + (e1.accepted.join(', ') || 'asnjë') + ' · skaduar: ' + (e1.expired.join(', ') || 'asnjë') + ' · të tjera: ' + e1.other + ' · ' + e1.bad.length + ' shkelje',
      e1.accepted.length === 1 && e1.accepted[0] === '246810' && e1.expired.length === 1 && e1.expired[0] === '135790' && e1.other === 999998 && !e1.bad.length);
    var e2 = exhaust(H, 'publik', 'signup');
    add('S03', 'Ndarja', 'Anëtarësimi: të gjitha 1 000 000 vlerat me 6 shifra. Pranohet vetëm kodi sintetik i anëtarësimit', 'pranuar: 112233 · skaduar: 445566 · të tjerat refuzohen · 0 shkelje',
      'pranuar: ' + (e2.accepted.join(', ') || 'asnjë') + ' · skaduar: ' + (e2.expired.join(', ') || 'asnjë') + ' · të tjera: ' + e2.other + ' · ' + e2.bad.length + ' shkelje',
      e2.accepted.length === 1 && e2.accepted[0] === '112233' && e2.expired.length === 1 && e2.expired[0] === '445566' && e2.other === 999998 && !e2.bad.length);
    var e3 = exhaust(H, 'sherbim', 'signin');
    add('S04', 'Ndarja', 'Faza e shërbimit pa skenar të përshtatshëm: asnjë nga 1 000 000 vlerat nuk hap hyrjen me kod', 'pranuar: asnjë', 'pranuar: ' + (e3.accepted.join(', ') || 'asnjë') + ' · ' + e3.bad.length + ' shkelje', e3.accepted.length === 0 && !e3.bad.length);

    var G = [
      ['signin', { page: H.JOIN, state: 'review' }, false], ['signin', { page: H.JOIN, state: 'provider' }, false], ['signin', { page: H.JOIN, state: 'code' }, false],
      ['signin', { page: H.JOIN, state: 'contact' }, false], ['signin', { page: H.JOIN, state: 'active' }, false], ['signin', { page: H.JOIN, state: 'price' }, false],
      ['signin', { page: H.HOME, state: '' }, true], ['signin', { page: H.JOIN, state: 'signin-code-expired' }, true],
      ['signup', { page: H.HOME, state: '' }, false], ['signup', { page: H.JOIN, state: 'review' }, true], ['signup', { page: H.JOIN, state: 'signin' }, false],
      ['tjeter', { page: H.HOME, state: '' }, false]
    ];
    var gbad = G.filter(function (g) { return H.routeAllowed(g[0], g[1]) !== g[2]; });
    add('G01', 'Roja', 'Rregulli i drejtimeve, i pyetur drejtpërdrejt (' + G.length + ' pyetje)', '0 mospërputhje', gbad.length + ' mospërputhje' + (gbad.length ? ': ' + gbad.map(function (g) { return g[0] + '→' + g[1].page + '#' + g[1].state; }).join(', ') : ''), gbad.length === 0);

    var ebad = EFFECTIVE.filter(function (t) { return H.effectiveState(t[0], t[1]) !== t[2]; });
    add('G02', 'Roja', 'Cila pamje vizatohet për një gjendje të hapur drejtpërdrejt (' + EFFECTIVE.length + ' çifte skenar · gjendje)', '0 mospërputhje', ebad.length + ' mospërputhje' + (ebad.length ? ': ' + ebad.map(function (t) { return t[0] + '·' + t[1] + '→' + H.effectiveState(t[0], t[1]); }).join(', ') : ''), ebad.length === 0);

    var pw = H.resolvePassword();
    add('P01', 'Fjalëkalimi', 'Hyrja me fjalëkalim mbaron te hapësira e anëtarit', 'pranuar · accepted · member-home.html', show(pw), pw.ok && pw.to && pw.to.page === H.HOME);

    /* Prova e provës: mbi modelin e sjelljes së bazës kontrolli duhet të gjejë shkelje. */
    var old = sweep(H, H.legacyResolve), oldCase = H.legacyResolve({ scenario: '', purpose: 'signin', code: '246810' });
    add('B01', 'Baza', 'Modeli i gabimit të bazës: hyrja me kod çon te kontrolli para pagesës', 'refuzuar nga kontrolli: hyrja çoi te member-join.html#review', violation(H, 'signin', oldCase) || 'nuk u kap', violation(H, 'signin', oldCase) === 'hyrja çoi te member-join.html#review');
    add('B02', 'Baza', 'I njëjti kontroll i ndarjes, mbi modelin e bazës, duhet të gjejë shkelje', 'të paktën 1 shkelje', old.bad.length + ' shkelje', old.bad.length > 0);

    var pass = rows.filter(function (r) { return r.ok; }).length;
    return { rows: rows, pass: pass, fail: rows.length - pass, total: rows.length };
  }

  root.RadhaHyrjaRaste = { CASES: CASES, EFFECTIVE: EFFECTIVE, SCENARIO_NAMES: SCENARIO_NAMES, CODE_POOL: CODE_POOL, violation: violation, sweep: sweep, exhaust: exhaust, run: run, show: show };
})(typeof self !== 'undefined' ? self : globalThis);
