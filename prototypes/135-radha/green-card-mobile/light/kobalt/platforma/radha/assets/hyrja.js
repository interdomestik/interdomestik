/* Hyrja me kod dhe anëtarësimi me kod: një vendimmarrës i vetëm për prototipin (Radha B).
   Të dhëna sintetike: kodet më poshtë janë të shpikura, vlejnë vetëm brenda këtij prototipi
   dhe nuk dërgohen askund. Ky skedar nuk ka DOM, rrjet apo ruajtje: vetëm vendos ku çon një kod.

   Rregulli që mbron:
   - një kod HYRJEJE mbaron te hapësira e anëtarit ose refuzohet; kurrë te pagesa ose te hapat e anëtarësimit;
   - një kod ANËTARËSIMI vazhdon te kontrolli para pagesës ose refuzohet; kurrë te hapësira e anëtarit;
   - kodi lidhet me qëllimin e vet: kodi i njërës rrugë nuk pranohet në tjetrën;
   - çdo vlerë që nuk është në tabelën sintetike refuzohet.

   Ngarkohet në shfletues (window.RadhaHyrja) dhe në Node përmes prova/hyrja.prove.cjs. */
(function (root) {
  'use strict';

  var JOIN = 'member-join.html';
  var HOME = 'member-home.html';

  /* Gjendjet e member-join.html sipas rrugës së cilës i përkasin. */
  var SIGNUP_STEPS = ['contact', 'code', 'codehelp'];
  var PAYMENT = ['review', 'provider', 'provider-unavailable', 'closed', 'failed', 'unknown', 'active', 'return'];
  var PURCHASE = ['price'].concat(SIGNUP_STEPS, PAYMENT);
  var SIGNIN_FAMILY = ['signin', 'signin-code', 'signin-code-expired', 'signin-code-off'];

  /* Konfigurimet e provës (DIRECTION.md, pjesa 6.1 dhe WP-19).
     «rishikim» kërkon përzgjedhje të qartë: ruan gjendjet e Fazës 4 për rishikuesin. */
  var SCENARIOS = {
    rishikim: { id: 'rishikim', label: 'Rishikim · të gjitha gjendjet e Fazës 4', signup: true, purchase: true, otpSignin: true, invite: false, officeSales: false },
    sherbim: { id: 'sherbim', label: 'Faza e shërbimit · me ftesë', signup: false, purchase: false, otpSignin: false, invite: true, officeSales: false },
    'sherbim-kod': { id: 'sherbim-kod', label: 'Faza e shërbimit · anëtare sintetike e përshtatshme për hyrje me kod', signup: false, purchase: false, otpSignin: true, invite: true, officeSales: false },
    shitje: { id: 'shitje', label: 'Shitjet e mëvonshme · arkë dhe faturë kompanie', signup: false, purchase: false, otpSignin: false, invite: true, officeSales: true },
    publik: { id: 'publik', label: 'Hapja publike', signup: true, purchase: true, otpSignin: true, invite: true, officeSales: false }
  };
  /* Emër i panjohur skenari = konfigurimi mungon: zbatohet rruga më e mbyllur. */
  var MISSING = { id: 'pa-konfigurim', label: 'Konfigurimi mungon · rruga më e mbyllur', signup: false, purchase: false, otpSignin: false, invite: true, officeSales: false };

  /* Tabela sintetike e kodeve. Asnjë kod tjetër nuk pranohet. */
  var IDENTITY = 'arta.k@shembull.test';
  var CODES = [
    { code: '246810', purpose: 'signin', status: 'valid', identity: IDENTITY },
    { code: '135790', purpose: 'signin', status: 'expired', identity: IDENTITY },
    { code: '112233', purpose: 'signup', status: 'valid', identity: IDENTITY },
    { code: '445566', purpose: 'signup', status: 'expired', identity: IDENTITY }
  ];

  // Çdo ridërgim ka kod tjetër vetëm brenda provës lokale.
  function issuedCode(purpose, generation) {
    if (!Number.isSafeInteger(generation) || generation < 0 || generation >= 100000) return null;
    if (purpose === 'signin') return generation ? String(800000 + generation) : '246810';
    if (purpose === 'signup') return generation ? String(900000 + generation) : '112233';
    return null;
  }

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function has(list, v) { return list.indexOf(v) > -1; }

  function scenario(name) {
    if (name == null || name === '') return MISSING;
    return own(SCENARIOS, name) ? SCENARIOS[name] : MISSING;
  }

  function find(code) {
    for (var i = 0; i < CODES.length; i++) if (CODES[i].code === code) return CODES[i];
    return null;
  }

  /* A lejohet ky drejtim për këtë qëllim? I vetmi vend ku shkruhet rregulli i ndarjes. */
  function routeAllowed(purpose, to) {
    if (!to) return true;
    if (purpose === 'signin') {
      if (to.page === HOME) return true;
      return to.page === JOIN && has(SIGNIN_FAMILY, to.state);
    }
    if (purpose === 'signup') {
      return to.page === JOIN && (has(PURCHASE, to.state) || to.state === 'mbyllur');
    }
    return false;
  }

  function refuse(outcome, to) { return { ok: false, outcome: outcome, to: to || null }; }

  /* Kontrolli i fundit para çdo përgjigjeje: një drejtim i palejuar kthehet në refuzim. */
  function guard(purpose, result) {
    if (routeAllowed(purpose, result.to)) return result;
    return refuse('blocked-route', purpose === 'signin' ? { page: JOIN, state: 'signin' } : { page: JOIN, state: 'price' });
  }

  /* q: { scenario, purpose: 'signin' | 'signup', code, identity (sipas dëshirës) } */
  function resolve(q) {
    q = q || {};
    var sc = scenario(q.scenario), purpose = q.purpose, code = typeof q.code === 'string' ? q.code : '';
    if (purpose !== 'signin' && purpose !== 'signup') return refuse('unknown-purpose', null);
    if (purpose === 'signin' && !sc.otpSignin) return guard(purpose, refuse('signin-code-closed', { page: JOIN, state: 'signin-code-off' }));
    if (purpose === 'signup' && !sc.signup) return guard(purpose, refuse('signup-closed', { page: JOIN, state: 'mbyllur' }));
    if (!/^\d{6}$/.test(code)) return refuse('format', null);
    var issued = issuedCode(purpose, q.generation == null ? 0 : q.generation);
    if (!issued) return refuse('no-match', null);
    var rec = code === issued ? { purpose: purpose, status: 'valid', identity: IDENTITY } : find(code);
    /* Kod i panjohur, i zëvendësuar, i rrugës tjetër ose i një identiteti tjetër: përgjigjja është e njëjtë. */
    if (!rec || rec.purpose !== purpose || (rec.status === 'valid' && code !== issued)) return refuse('no-match', null);
    var identity = purpose === 'signup' && typeof q.signupIdentity === 'string' ? q.signupIdentity : rec.identity;
    if (q.identity != null && q.identity !== identity) return refuse('no-match', null);
    if (rec.status === 'expired') {
      return guard(purpose, refuse('expired', { page: JOIN, state: purpose === 'signin' ? 'signin-code-expired' : 'codehelp' }));
    }
    return guard(purpose, { ok: true, outcome: 'accepted', to: purpose === 'signin' ? { page: HOME, state: '' } : { page: JOIN, state: 'review' } });
  }

  /* Hyrja me fjalëkalim mbetet rruga e fazës së shërbimit. Edhe ajo kalon nga i njëjti kontroll. */
  function resolvePassword() {
    return guard('signin', { ok: true, outcome: 'accepted', to: { page: HOME, state: '' } });
  }

  /* Cila pamje vizatohet për një gjendje të kërkuar, sipas skenarit. */
  function effectiveState(name, state) {
    var sc = scenario(name);
    if (has(PURCHASE, state) && !sc.purchase) return 'mbyllur';
    if ((state === 'signin-code' || state === 'signin-code-expired') && !sc.otpSignin) return 'signin-code-off';
    return state;
  }

  /* VETËM PËR PROVË: modeli i sjelljes së bazës (member-join.html, rreshtat 231 dhe 253 të bazës),
     ku lidhja «Hyr me kod» hapte ekranin e kodit të anëtarësimit dhe çdo kod me 6 shifra çonte te #review.
     Përdoret që prova të tregojë se e kap gabimin; asnjë faqe nuk e thërret. */
  function legacyResolve(q) {
    q = q || {};
    if (!/^\d{6}$/.test(typeof q.code === 'string' ? q.code : '')) return refuse('format', null);
    return { ok: true, outcome: 'accepted', to: { page: JOIN, state: 'review' } };
  }

  function href(to, search) {
    return to.page + (search || '') + (to.state ? '#' + to.state : '');
  }

  root.RadhaHyrja = {
    SYNTHETIC: true,
    JOIN: JOIN, HOME: HOME,
    SIGNUP_STEPS: SIGNUP_STEPS, PAYMENT: PAYMENT, PURCHASE: PURCHASE, SIGNIN_FAMILY: SIGNIN_FAMILY,
    /* Gjendjet ku një degë hyrjeje nuk guxon të mbërrijë as të lidhet. */
    FORBIDDEN_FOR_SIGNIN: SIGNUP_STEPS.concat(PAYMENT),
    SCENARIOS: SCENARIOS, MISSING: MISSING, IDENTITY: IDENTITY,
    CODE: { signinValid: '246810', signinExpired: '135790', signupValid: '112233', signupExpired: '445566' },
    codes: function () { return CODES.map(function (c) { return { code: c.code, purpose: c.purpose, status: c.status, identity: c.identity }; }); },
    scenario: scenario, issuedCode: issuedCode, resolve: resolve, resolvePassword: resolvePassword, routeAllowed: routeAllowed,
    effectiveState: effectiveState, legacyResolve: legacyResolve, href: href
  };
})(typeof self !== 'undefined' ? self : globalThis);
