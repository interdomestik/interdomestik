/* Pjesët e përbashkëta të ekraneve të anëtarit ("Drita Civile").
   Një burim i vetëm që ndihma dhe struktura të jenë gjithmonë në të njëjtin vend (WCAG 3.2.6). */
(function () {
  var F = window.RadhaFormat;
  function loc() {
    var l = (window.Radha && typeof window.Radha.contentLocale === 'function' ? window.Radha.contentLocale() : null) ||
      document.documentElement.dataset.uiLocale ||
      new URLSearchParams(location.search).get('loc') || 'sq';
    return ['sq', 'mk', 'en', 'sr'].includes(l) ? l : 'sq';
  }
  function tr(sq, mk, en, sr) {
    var l = loc();
    return l === 'mk' ? mk : l === 'sr' ? sr : l === 'en' ? en : sq;
  }
  var HOURS = 'hën–pre ' + F.time('2026-11-30T08:00:00+01:00', 'sq') + '–' + F.time('2026-11-30T16:00:00+01:00', 'sq');
  function callBtn() { return '<a class="btn btn-s" href="tel:+38920000000" data-icon="phone"><span data-i18n="call">' + tr('Telefono', 'Јавете се', 'Call', 'Pozovite') + '</span></a>'; }
  function helpTarget() {
    var screen = document.body.dataset.screen;
    if (screen === 'member-case') return '';
    if (screen === 'member-documents') {
      var ref = new URLSearchParams(location.search).get('ref');
      if (ref) return 'member-case.html?ref=' + encodeURIComponent(ref) + '#messages';
    }
    if (screen === 'member-intake' || activeOwnerKey() !== 'arta') return 'member-account.html?teme=anetaresia#support';
    return '';
  }
  function writeLink(supportHref) {
    var q = location.pathname.endsWith('member-case.html') ? location.search : '';
    var href = supportHref || 'member-case.html' + q + '#messages';
    var label = href.startsWith('member-case.html') ? '<span data-i18n="write">' + tr('Mesazhet e rastit', 'Пораки за предметот', 'Case messages', 'Poruke o predmetu') + '</span>' : tr('Shkruaj', 'Пиши', 'Write', 'Piši');
    return '<a class="btn btn-s" href="' + window.Radha.esc(href) + '" data-icon="msg">' + label + '</a>';
  }
  var DEFAULT_PROFILE = {
    name: 'Arta Krasniqi',
    email: 'arta.k@shembull.test',
    memberNo: 'MK-2026-001402',
    invoiceRef: 'FAT-MK-2026-001402',
    plan: 'Anëtarësi vjetore',
    amount: 20,
    currency: 'EUR',
    paidAt: '2026-11-30',
    paidTime: '11:06',
    validFrom: '2026-11-30',
    validTo: '2027-11-30',
    renewAt: '2027-11-30',
    paymentStatus: 'active',
    emailSent: true
  };
  function hashNum(s) {
    var h = 1402;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9000;
    return String(1000 + h).slice(-4);
  }
  function profile() {
    try {
      var sRaw = sessionStorage.getItem('radha-member-signup');
      if (sRaw === '__DEMO__') return null;
      if (sRaw) return Object.assign({}, DEFAULT_PROFILE, JSON.parse(sRaw));
      var raw = localStorage.getItem('radha-member-signup');
      if (raw) return Object.assign({}, DEFAULT_PROFILE, JSON.parse(raw));
    } catch (e) {}
    return null;
  }
  function demoProfile() {
    return profile() || Object.assign({}, DEFAULT_PROFILE);
  }
  function unconfirmedCheckoutStatus() {
    var payment = profile()?.paymentStatus;
    return ['pending', 'failed', 'closed'].includes(payment) ? payment : null;
  }
  function saveProfile(patch) {
    var cur = demoProfile();
    var next = Object.assign({}, cur, patch);
    if (patch && (patch.name || patch.email) && !patch.memberNo) {
      var code = '00' + hashNum((next.name || '') + '|' + (next.email || ''));
      next.memberNo = next.email === DEFAULT_PROFILE.email ? DEFAULT_PROFILE.memberNo : 'MK-2026-' + code;
      next.invoiceRef = next.email === DEFAULT_PROFILE.email ? DEFAULT_PROFILE.invoiceRef : 'FAT-MK-2026-' + code;
    }
    try {
      sessionStorage.setItem('radha-member-signup', JSON.stringify(next));
      localStorage.setItem('radha-member-signup', JSON.stringify(next));
    } catch (e) {}
    return next;
  }
  function downloadPdf(kind, openTab) {
    var p = demoProfile();
    if (window.RadhaPdf) return window.RadhaPdf.download(kind, p, F, openTab);
    return Promise.resolve(isInvName(kind, p));
  }
  function isInvName(kind, p) {
    return kind === 'invoice' ? 'fatura-' + p.invoiceRef + '.pdf' : 'deshmia-' + p.memberNo + '.pdf';
  }
  function activeOwnerKey() {
    if (window.RadhaMatrix && sessionStorage.getItem('radha-matrix-ctx')) {
      return window.RadhaMatrix.getCtx().userId || 'arta';
    }
    var p = profile();
    if (p && p.email === 'arta.k@shembull.test') return 'arta';
    if (p && p.memberNo) return p.memberNo;
    return 'arta';
  }
  function activeTenantId() {
    if (window.RadhaMatrix && sessionStorage.getItem('radha-matrix-ctx')) {
      return window.RadhaMatrix.getCtx().tenantId || 'tenant_mk';
    }
    return 'tenant_mk';
  }
  function dateInLocalCalendar(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
  }
  function membershipAccessState() {
    try {
      var owner = activeOwnerKey();
      var key = ['radha-membership-access', activeTenantId(), owner].map(encodeURIComponent).join(':');
      var example = sessionStorage.getItem(key);
      if (example === 'ended' || example === 'pastdue') return example;
      var current = demoProfile();
      var cancellation = JSON.parse(sessionStorage.getItem('radha-cancel-' + owner) || 'null');
      var confirmedEnd = cancellation?.ref ? cancellation.endDate : null;
      var now = dateInLocalCalendar(new Date());
      function expired(stamp) { return typeof stamp === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(stamp) && stamp < now; }
      if (expired(confirmedEnd)) return 'ended';
      if (current.paymentStatus === 'pastdue' && /^\d{4}-\d{2}-\d{2}$/.test(current.renewAt || '')) {
        var grace = new Date(current.renewAt + 'T12:00:00');
        grace.setDate(grace.getDate() + 14);
        if (Number.isFinite(grace.getTime())) return expired(dateInLocalCalendar(grace)) ? 'ended' : 'pastdue';
      }
      return expired(current.validTo) ? 'ended' : 'active';
    } catch (error) {}
    return 'active';
  }
  function submittedCases() {
    var owner = activeOwnerKey();
    var tenant = activeTenantId();
    try {
      var list = window.RadhaMatrix?.readSubmissions?.(true);
      if (!list) {
        var raw = JSON.parse(sessionStorage.getItem('radha-submitted') || 'null');
        list = Array.isArray(raw) ? raw : (raw && raw.ref ? [raw] : []);
      }
      return list.filter(function (x) {
        return x && x.ref && (x.memberId || 'arta') === owner && (x.tenantId || 'tenant_mk') === tenant;
      });
    } catch (e) {}
    return [];
  }
  function downloadCaseConfirmation(ref) {
    var dossier = submittedCases().find(function (item) { return item.ref === ref; });
    if (!dossier || !window.RadhaPdf) return Promise.reject(new Error('Konfirmimi nuk është i disponueshëm'));
    return window.RadhaPdf.downloadCaseConfirmation(dossier, F);
  }
  function incidentFacts(dossier) {
    var esc = window.Radha.esc;
    return (dossier.date ? '<div><dt>Data e ngjarjes</dt><dd>' + F.date(dossier.date, 'sq') + '</dd></div>' : '') +
      (dossier.place ? '<div><dt>Vendi i ngjarjes</dt><dd>' + esc(dossier.place) + '</dd></div>' : '') +
      (dossier.desc ? '<div><dt>Përshkrimi</dt><dd>' + esc(dossier.desc) + '</dd></div>' : '');
  }
  function uploadReceiptKey(ref) {
    return ['radha-member-upload', activeTenantId(), activeOwnerKey(), ref].map(encodeURIComponent).join(':');
  }
  function uploadReceipts(ref) {
    try {
      var receipts = JSON.parse(sessionStorage.getItem(uploadReceiptKey(ref)) || '[]');
      return Array.isArray(receipts) ? receipts : [];
    } catch (err) {
      return [];
    }
  }
  function saveUploadReceipt(ref, receipt) {
    var receipts = uploadReceipts(ref);
    var existing = receipts.find(function (item) {
      return item.name === receipt.name && item.size === receipt.size && item.modifiedAt === receipt.modifiedAt;
    });
    if (existing) return existing;
    receipts.push(receipt);
    sessionStorage.setItem(uploadReceiptKey(ref), JSON.stringify(receipts));
    return receipt;
  }
  function discardIntakeDraft(kind, expected) {
    if (window.RadhaMatrix?.getCtx().role !== 'member' || !['regular', 'flight'].includes(kind)) throw new Error('Drafti nuk është i disponueshëm.');
    var owner = activeOwnerKey(), tenant = activeTenantId();
    var key = (kind === 'flight' ? 'radha-vonesa-draft-' : 'radha-intake-draft-') + owner;
    var local = localStorage.getItem(key);
    var session = sessionStorage.getItem(key);
    var draft = JSON.parse(local || session || 'null');
    var scoped = draft && draft.memberId === owner && draft.tenantId === tenant;
    var legacy = draft && !local && !draft.memberId && !draft.tenantId && kind === 'regular';
    if ((!scoped && !legacy) || !expected || (draft.draftId || draft.savedAt) !== expected) throw new Error('Drafti ka ndryshuar.');
    if (draft.unknown || draft.regularUnknown || (draft.regularUnknown == null && draft.pendingRegularRef)) throw new Error('Kontrolloni fillimisht statusin e kërkesës.');
    if (draft.draftId) localStorage.setItem(key + '-submitted-' + encodeURIComponent(draft.draftId), 'discarded');
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
    if (draft.draftId && kind === 'regular') {
      Object.values(draft.documents || {}).forEach(function (group) {
        Object.values(group.uploads || {}).forEach(function (receipt) {
          if (/^draft-file-[0-9a-f]{32}$/.test(receipt?.fileId || '')) {
            window.RadhaDocumentFollowup?.forgetDraftOriginal?.(draft.draftId, receipt.fileId).catch(function () {});
          }
        });
      });
    }
  }
  function surveyKey(id, ref) {
    if (window.RadhaMatrix?.getCtx().role !== 'member' || !id || !ref) return '';
    return ['radha-survey', activeTenantId(), activeOwnerKey(), ref, id].map(encodeURIComponent).join(':');
  }
  function surveyResult(answer) {
    return '<p role="status" tabindex="-1" data-radha-survey-result>' +
      (answer === 'skip' ? 'Në rregull. E kapërcyet këtë pyetje.' :
      '<b>Faleminderit.</b> Përgjigjja juaj (' + window.Radha.esc(String(answer)) + ') u ruajt në këtë shfletues.') + '</p>';
  }
  function saveSurvey(form, value) {
    try {
      var key = surveyKey(form.id, form.dataset.surveyRef);
      if (!key) throw new Error('Pyetësori nuk është i disponueshëm.');
      localStorage.setItem(key, String(value));
      if (localStorage.getItem(key) !== String(value)) throw new Error('Ruajtja nuk u konfirmua.');
      var card = form.closest('section');
      form.outerHTML = surveyResult(value);
      card.querySelector('[data-radha-survey-result]').focus();
    } catch (error) {
      form.querySelector('[data-radha-survey-error]').textContent = 'Nuk arritëm ta ruajmë zgjedhjen. Provoni përsëri.';
    }
  }
  var M = {
    HOURS: HOURS,
    profile: profile,
    demoProfile: demoProfile,
    saveProfile: saveProfile,
    activeOwnerKey: activeOwnerKey,
    activeTenantId: activeTenantId,
    unconfirmedCheckoutStatus: unconfirmedCheckoutStatus,
    membershipAccessState: membershipAccessState,
    membershipEnded: function () { return membershipAccessState() === 'ended'; },
    submittedCases: submittedCases,
    downloadPdf: downloadPdf,
    downloadCaseConfirmation: downloadCaseConfirmation,
    incidentFacts: incidentFacts,
    uploadReceipts: uploadReceipts,
    saveUploadReceipt: saveUploadReceipt,
    discardIntakeDraft: discardIntakeDraft,
    membershipCard: function () {
      var p = demoProfile();
      var state = membershipAccessState();
      var label = state === 'ended' ? 'E përfunduar' : state === 'pastdue' ? 'Në periudhën e pritjes' : 'Aktive';
      var mark = state === 'ended' ? 'draft' : state === 'pastdue' ? 'warn' : 'done';
      return '<section class="membership-id" id="karta" tabindex="-1" aria-labelledby="karta-h">' +
        '<header class="membership-id-heading"><span class="membership-id-brand" data-icon="card">Interdomestik</span>' +
        '<span class="tag tag-' + mark + '"><span data-mark="' + mark + '" data-size="mark-s"></span>' + label + '</span></header>' +
        '<h3 id="karta-h">Karta digjitale e anëtarësisë</h3>' +
        '<dl class="membership-id-details">' +
        '<div><dt>Anëtare</dt><dd id="card-name">' + window.Radha.esc(p.name) + '</dd></div>' +
        '<div><dt>Numri i anëtarit</dt><dd class="num" id="card-num">' + window.Radha.esc(p.memberNo) + '</dd></div>' +
        '<div><dt>Plani</dt><dd id="card-plan">' + window.Radha.esc(p.plan) + '</dd></div>' +
        '<div><dt>Periudha e vlefshmërisë</dt><dd class="num" id="card-valid">' + F.date(p.validFrom, 'sq') + ' – ' + F.date(p.validTo, 'sq') + '</dd></div>' +
        '</dl></section>';
    },
    reach: function (lead, supportHref) {
      var target = supportHref || helpTarget();
      var general = target.startsWith('member-account.html');
      return '<div class="reach"><p class="ph"><span' + (general ? '' : ' data-i18n="reach"') + '>' +
        (lead || 'Keni pyetje? ' + (general ? 'Zyra përgjigjet ' : 'Ekipi i rastit përgjigjet ') + HOURS + '.') + '</span></p><div class="btn-row">' +
        CALL + writeLink(target) + '</div></div>';
    },
    reachCard: function (lead, supportHref) {
      var target = supportHref || helpTarget();
      var general = target.startsWith('member-account.html') || target.startsWith('member-join.html');
      return '<section class="card support-card" aria-labelledby="reach-h"><h2 class="sec" id="reach-h">' +
        (general ? tr('Flisni me zyrën', 'Разговарајте со канцеларијата', 'Speak with the office', 'Razgovarajte sa kancelarijom') : tr('Flisni me Ekipin e rastit', 'Разговарајте со тимот за предметот', 'Speak to the case team', 'Razgovarajte sa timom za predmet')) +
        '</h2><p class="ph">' + (lead || (tr('Përgjigjemi ', 'Одговараме ', 'We reply ', 'Odgovaramo ') + tr(HOURS, 'пон–пет 08:00–16:00', 'Mon–Fri 08:00–16:00', 'pon–pet 08:00–16:00') + '.')) + '</p><div class="btn-row">' + callBtn() + writeLink(target) + '</div></section>';
    },
    /* Stafeta e Radhës kompakte: tregon menjëherë kush e ka radhën (consolidated ownership indicator) */
    relay: function (activeParty) {
      var list = [
        ['member', 'Ju'],
        ['office', 'Zyra'],
        ['third', 'Pala tjetër']
      ];
      return '<div class="relay" aria-label="Stafeta e radhës">' + list.map(function (it) {
        var on = it[0] === activeParty;
        return '<div class="relay-item" data-party="' + it[0] + '" data-active="' + (on ? '1' : '0') + '">' +
          '<span data-mark="' + it[0] + '" data-size="mark-s"></span><span>' + it[1] + '</span></div>';
      }).join('') + '</div>';
    },
    tpl: function (o, i18n) {
      function row(k, label, v) {
        var ph = o.ph && o.ph.indexOf(k) > -1 ? ' class="ph"' : '';
        return '<div><dt' + (i18n ? ' data-i18n="t_' + k + '"' : '') + '>' + label + '</dt><dd><span' + ph + (i18n && o.i18n ? ' data-i18n="v_' + k + '"' : '') + '>' + v + '</span></dd></div>';
      }
      var context = row('what', 'Çfarë ndodhi', o.what) + row('who', 'Kush vepron', o.who);
      var next = row('you', 'Nga ju', o.you || 'Asgjë tani.') + row('next', 'Lajmi i radhës', o.next);
      return '<dl class="tpl' + (o.nextFirst ? ' tpl-next' : '') + '">' + (o.nextFirst ? next + context : context + next) + '</dl>';
    },
    who: function (kind, label, i18n, stepText) {
      return '<div class="task-head"><p class="task-who"><span data-mark="' + kind + '" data-size="mark-s"></span><b' + (i18n ? ' data-i18n="who"' : '') + '>' + label + '</b></p>' +
        (stepText ? '<span class="task-stage meta">' + stepText + '</span>' : '') + '</div>';
    },
    sos: function () {
      return '<div class="sos"><span data-icon="sos"></span><p><b>' + tr('Jeni në rrezik ose ka të lënduar?', 'Дали сте во опасност или има повредени?', 'Are you in danger or is someone injured?') + '</b> ' + tr('Thirrni', 'Јавете се на', 'Call') + ' <a href="tel:112" class="ph"><b>112</b></a> ' + tr('tani', 'веднаш', 'now') + '. <a href="public.html#help">' + tr('Ndihmë tani', 'Помош сега', 'Help now') + '</a></p></div>';
    },
    ask: function (id, kind, question, n, low, high, ref) {
      ref = ref || new URLSearchParams(location.search).get('ref') || '';
      var key = surveyKey(id, ref), saved = null, esc = window.Radha.esc;
      if (!key) return '';
      try { saved = localStorage.getItem(key); } catch (error) {}
      var h = '<section class="card" aria-labelledby="' + id + '-h"><p class="eyebrow"><span class="ph">Pyetje nga ne · sipas dëshirës · ' + kind + '</span></p><h2 id="' + id + '-h">' + question + '</h2>';
      if (saved === 'skip' || (/^\d$/.test(saved) && Number(saved) >= 1 && Number(saved) <= n)) return h + surveyResult(saved) + '</section>';
      h += '<form class="flow" id="' + id + '" data-survey-ref="' + esc(ref) + '"><div class="scale" role="radiogroup" aria-labelledby="' + id + '-h">';
      for (var i = 1; i <= n; i++) h += '<label><input type="radio" name="' + id + '" value="' + i + '"><span>' + i + '</span></label>';
      return h + '</div><p class="scale-ends hint"><span>1 = ' + low + '</span><span>' + n + ' = ' + high + '</span></p><div class="pair"><button class="btn btn-s" type="submit">Dërgo përgjigjen</button><button class="btn btn-s" type="button" data-skip>Kapërce</button></div>' +
        '<p data-radha-survey-error role="alert"></p><p class="hint">Përgjigjja ruhet në këtë shfletues dhe nuk ndikon te rasti.</p></form></section>';
    }
  };
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (!f.matches?.('form[data-survey-ref]')) return;
    e.preventDefault();
    var v = f.querySelector('input:checked');
    if (!v) {
      f.querySelector('[data-radha-survey-error]').textContent = 'Zgjidhni një numër, ose shtypni «Kapërce».';
      f.querySelector('input')?.focus();
      return;
    }
    saveSurvey(f, v.value);
  });
  document.addEventListener('click', function (e) {
    var form = e.target.closest('[data-skip]')?.closest('form[data-survey-ref]');
    if (form) saveSurvey(form, 'skip');
  });
  window.RadhaMember = M;
})();
