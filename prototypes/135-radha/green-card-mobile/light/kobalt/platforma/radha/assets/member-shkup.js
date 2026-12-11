/* Skopje service pilot, with synthetic member and dossier data and browser-only persistence. */
(function () {
  'use strict';

  const R = window.Radha;
  const F = R.F;
  const matrix = window.RadhaMatrix;
  const files = window.RadhaDocumentFollowup;
  const copy = window.RadhaShkupMemberCopy;
  const importTrial = window.RadhaImportTrial;
  const greenTrial = window.GreenCardTrial;
  const greenRef = greenTrial.caseRef;
  const report = 'CLM-MK-2026-000142';
  const roof = 'CLM-MK-2026-000148';
  const closed = 'CLM-MK-2025-000091';
  const archiveCases = {
    [roof]: { title: 'case148', document: 'roofEstimate', file: 'preventivi-riparimit-catise.pdf', date: '2026-11-29' },
    [closed]: { title: 'case091', document: 'closureLetter', file: 'letra-perfundimtare-2025.pdf', date: '2027-02-02' },
  };
  const requestedAt = '2026-11-28T14:05:00+01:00';
  const memberDeadline = '2026-12-02';
  const insurerDeadline = '2026-12-18';
  const fixture = importTrial.fixture;
  const membership = { name: fixture.name, number: fixture.memberNo, validTo: fixture.validUntil };
  const correctionKey = 'radha-shkup-fable-correction:' + encodeURIComponent(fixture.memberNo);
  const correctionFields = { name: 'correctionName', contact: 'correctionContact' };
  const accept = '.pdf,.jpg,.jpeg,.png,.heic,.heif';
  const locales = { sq: 0, mk: 1, en: 2, sr: 3 };
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: F.TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  });

  function locale() {
    const params = new URLSearchParams(location.search);
    const preferred = params.get('loc') || params.get('lang') || R.locale;
    if (preferred === 'sr-Latn') return 'sr';
    return Object.hasOwn(locales, preferred) ? preferred : 'en';
  }

  function t(key) {
    return copy[key][locales[locale()]] || copy[key][locales.en];
  }

  function params() {
    return new URLSearchParams(location.search);
  }

  function href(page, hash, ref, extra) {
    const url = new URL(page + '.html', location.href);
    url.searchParams.set('pilot', 'shkup');
    url.searchParams.set('loc', locale());
    const serviceCatalogue = window.RadhaServiceCatalogue;
    serviceCatalogue?.carry(url.searchParams, serviceCatalogue.release(params()));
    const preview = params().getAll('vonesa');
    if (preview.length === 1 && preview[0] === '1') url.searchParams.set('vonesa', '1');
    if (ref) url.searchParams.set('ref', ref);
    if (params().get('membership') === 'expired') url.searchParams.set('membership', 'expired');
    if (extra) Object.entries(extra).forEach(([k, v]) => url.searchParams.set(k, v));
    if (hash) url.hash = hash;
    return R.esc(url.pathname + url.search + url.hash);
  }

  function caseHref(hash, ref = report) {
    return href('member-case', hash, ref);
  }

  function pilotSession() {
    try {
      const state = sessionStorage.getItem('radha-shkup-fable-import-session');
      return (state === 'activated' || state === 'signed-in') && importTrial.credential() ? state : null;
    } catch (error) {
      return null;
    }
  }

  function allowed(ref) {
    if (!pilotSession()) return false;
    const context = matrix.getCtx();
    return context.key === 'arta' && context.role === 'member' && matrix.checkAccess('member', ref, context).allowed;
  }

  function receipts() {
    return allowed(report) ? files.memberReceived(report).filter((receipt) => receipt.kind === 'direct') : [];
  }

  function heading(label) {
    return '<h1 class="page" id="pilot-heading" tabindex="-1">' + t(label) + '</h1>';
  }

  function action(label, url, primary = false) {
    return '<a class="btn' + (primary ? ' btn-pri btn-l' : ' btn-s') + '" href="' + url + '">' + t(label) + '</a>';
  }

  function time(iso, style = 'dateTime') {
    return '<span class="pilot-time">' + F.el(iso, locale(), style) + '</span>';
  }

  function nextBusinessDate(iso) {
    const parts = Object.fromEntries(dateParts.formatToParts(new Date(iso)).map(({ type, value }) => [type, value]));
    const day = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day));
    do {
      day.setUTCDate(day.getUTCDate() + 1);
    } while ([0, 6].includes(day.getUTCDay()));
    return day.toISOString().slice(0, 10);
  }

  function caseMessagePrefix(ref) {
    return allowed(ref) ? R.caseMessages.prefix(matrix.findDossier(ref), ref) : '';
  }

  function historyForCase(ref) {
    const prefix = caseMessagePrefix(ref);
    return prefix ? R.caseMessages.readResult(prefix, []) : { messages: [], unavailable: true };
  }

  function receiptCard(receipt, showFileName) {
    const response = historyForCase(report).messages.find((entry) => entry.from === 'Ekipi i rastit' &&
      Number.isFinite(Date.parse(entry.at)) && Date.parse(entry.at) >= Date.parse(receipt.receivedAt));
    const minutes = response ? Math.floor((Date.parse(response.at) - Date.parse(receipt.receivedAt)) / 60000) : null;
    return '<section class="card flow" data-pilot-receipt data-ref="' + report + '">' +
      '<h2>' + (showFileName ? R.esc(receipt.name) : t('receiptTitle')) + '</h2>' +
      (showFileName ? '' : '<p class="row"><span data-mark="done"></span>' + R.esc(receipt.name) + '</p><p data-pilot-receipt-copy>' + t('receipt') + '</p>') +
      '<dl class="kv"><dt>' + t('receivedBy') + '</dt><dd data-pilot-recipient>' + t('sender') + '</dd>' +
      '<dt>' + t('savedAt') + '</dt><dd data-pilot-received-at>' + time(receipt.receivedAt) + '</dd>' +
      '<dt>' + t('sharing') + '</dt><dd data-pilot-sharing>' + t('notShared') + '</dd>' +
      (showFileName ? '' : '<dt>' + t('target') + '</dt><dd data-pilot-next-business-day>' +
        time(nextBusinessDate(receipt.receivedAt), 'date') + ' · 16:00</dd>' +
        (response ? '<dt>' + t('firstReply') + '</dt><dd data-pilot-first-reply>' + time(response.at) + '</dd>' +
          '<dt>' + t('elapsed') + '</dt><dd data-pilot-elapsed>' + minutes + ' ' + t('minutes') + '</dd>' : '')) +
      '</dl>' + (showFileName ? '' : '<p>' + t('noDecision') + '</p>') + simulated('WP-11') + '</section>';
  }

  function reportRequest(mode) {
    const home = mode === 'home';
    return '<section class="task pilot-letter" data-party="member" aria-labelledby="pilot-task-title"' +
      (home ? '' : ' data-pilot-case-request') + '>' +
      '<p class="pilot-turn-tab"><span data-mark="member" aria-hidden="true"></span>' + t('memberTurn') + '</p>' +
      '<p' + (home ? '' : ' class="pilot-request-sender"') + '>' + t('sender') + ' · ' + time(requestedAt, 'date') + '</p>' +
      '<h2 id="pilot-task-title">' + t('uploadTitle') + '</h2><p>' + t('uploadWhy') + '</p>' +
      '<p data-pilot-member-deadline><strong>' + t('deadline') + '</strong> · ' + time(memberDeadline, 'date') + '</p>' +
      '<p>' + t('lateOpen') + '</p>' +
      (home ? action('openRequest', caseHref('yours'), true) + externalDeadline(true) :
        '<a class="btn btn-pri btn-l" href="#upload" id="pilot-open-upload">' + t('upload') + '</a>' +
        '<a class="btn btn-s" href="#no-document">' + t('noDoc') + '</a>') + '</section>';
  }

  function externalDeadline(onHome = false) {
    const title = onHome ? 'h3' : 'h2';
    const classes = onHome ? 'pilot-external-date-inline' : 'card flow';
    return '<section class="' + classes + '" data-pilot-external-deadline aria-labelledby="pilot-external-title"><' +
      title + ' id="pilot-external-title">' + t('external') + '</' + title + '>' +
      '<p><strong>' + time(insurerDeadline, 'date') + '</strong></p><p>' + t('consequence') + '</p></section>';
  }

  function contact(ref) {
    const messages = ref ? action('communication', caseHref('messages', ref)) :
      action('conversations', href('member-home', 'messages'));
    return '<section class="card flow pilot-contact"><h2>' + t('contact') + '</h2><p>' + t('contactHours') + '</p>' +
      '<div class="btn-row">' + action('call', 'tel:+38920000000') + messages + '</div></section>';
  }

  function dossierList(includeReport, service) {
    const items = [
      ...(includeReport ? [[report, 'case142', receipts().length ? 'officeTurn' : 'memberTurn']] : []),
      ...(service ? [[greenRef, 'case164', service.closed ? 'caseClosed' :
        greenRequests(service).length ? 'memberTurn' : 'officeTurn']] : []),
      [roof, 'case148', 'officeTurn'],
      [closed, 'case091', 'caseClosed'],
    ];
    return '<div class="stack-s">' + items.filter(([ref]) => allowed(ref)).map(([ref, title, status]) =>
      '<a class="card crow" href="' + caseHref('yours', ref) + '">' +
      '<span data-mark="' + (status === 'caseClosed' ? 'done' : status === 'memberTurn' ? 'member' : 'office') + '"></span>' +
      '<span><span class="lbl">' + t(status) + '</span><b>' + t(title) + '</b><span class="d">' + R.esc(ref) + '</span></span>' +
      '<span data-icon="next" aria-hidden="true"></span></a>').join('') + '</div>';
  }

  function membershipState() {
    const mode = params().get('membership');
    if (mode === 'grace') return 'grace';
    const parts = Object.fromEntries(dateParts.formatToParts(new Date()).map(({ type, value }) => [type, value]));
    const day = mode === 'expired' ? '2027-12-01' : [parts.year, parts.month, parts.day].join('-');
    return membership.validTo < day ? 'expired' : 'active';
  }

  function membershipEnded() {
    return membershipState() === 'expired';
  }

  function membershipSummary() {
    const state = membershipState();
    if (state === 'grace') {
      return '<span data-pilot-membership-status="grace">' + t('graceStatus') + ' · ' + t('validTo') + ' ' +
        time(membership.validTo, 'date') + '</span>';
    }
    const ended = state === 'expired';
    const shownDate = ended ? '2026-11-15' : membership.validTo;
    return '<span data-pilot-membership-status="' + (ended ? 'expired' : 'active') + '">' +
      t(ended ? 'expired' : 'active') + ' · ' + t(ended ? 'expiredOn' : 'validTo') + ' ' +
      time(shownDate, 'date') + '</span>';
  }

  function membershipCard() {
    const state = membershipState();
    const ended = state === 'expired';
    const theme = 'light';
    const palette = 'kobalt';
    const stateUrl = (nextState) => {
      const u = new URL(location.href);
      if (nextState === 'active') u.searchParams.delete('membership');
      else u.searchParams.set('membership', nextState);
      return R.esc(u.pathname + u.search + '#membership');
    };
    return heading('membership') + '<section class="card flow" data-pilot-membership>' +
      '<h2>' + R.esc(membership.name) + '</h2><p class="muted">' + t('planName') + '</p>' +
      '<p>' + membershipSummary() + '</p>' +
      '<dl class="kv"><dt>' + t('memberNumber') + '</dt><dd>' + R.esc(membership.number) + '</dd></dl>' +
      (ended ? '<p>' + t('afterExpiry') + '</p>' : state === 'grace' ? '<p>' + t('graceNote') + '</p>' : '') +
      '<div class="btn-row">' + action('rights', href('member-account', 'rights')) +
      action('ownCorrection', href('member-account', 'correction')) +
      '<button type="button" class="btn btn-s" id="pilot-sign-out" data-signout-href="' +
      R.esc('public.html?pilot=shkup&loc=' + locale() + '&theme=' + theme + '&palette=' + palette + '#entry') + '">' +
      t('signOut') + '</button></div></section>' +
      '<section class="card flow" id="renewal" data-pilot-renewal aria-labelledby="pilot-renewal-title">' +
      '<h2 id="pilot-renewal-title">' + t('renewalTitle') + '</h2>' +
      '<p>' + t('renewalTerms') + '</p>' +
      '<p>' + (state === 'grace' ? t('graceNote') : t('afterExpiry')) + '</p>' +
      '<div class="btn-row">' + action('seeOffer', href('member-join', 'price', undefined, { from: 'membership' })) +
      (state !== 'active' ? action('activeExample', stateUrl('active')) : '') +
      (state !== 'grace' ? action('graceExample', stateUrl('grace')) : '') +
      (state !== 'expired' ? action('expiredExample', stateUrl('expired')) : '') + '</div></section>' +
      '<p>' + action('backHome', href('member-home', 'turn')) + '</p>';
  }

  function rightsView() {
    return heading('rights') + '<section class="card flow" data-pilot-rights>' +
      '<p>' + t('rightsBody') + '</p>' +
      '<div class="btn-row">' + action('ownCorrection', href('member-account', 'correction')) +
      action('membership', href('member-account', 'membership')) + '</div></section>';
  }

  function correctionRecord() {
    const record = JSON.parse(localStorage.getItem(correctionKey) || 'null');
    if (record && (record.memberNo !== membership.number || !Object.hasOwn(correctionFields, record.field) ||
        !Number.isFinite(Date.parse(record.at)))) throw new Error('Invalid correction record');
    return record;
  }

  function correctionView() {
    let content;
    try {
      const pending = correctionRecord();
      content = pending ? '<section class="card flow" data-pilot-correction-record><h2>' + t('correctionSaved') + '</h2>' +
        '<p>' + t(correctionFields[pending.field]) + ' · ' + time(pending.at) + '</p>' +
        simulated('WP-13') + '</section>' :
        '<form id="pilot-correction-form" class="card flow pilot-form"><label for="pilot-correction-field">' +
        t('correctionTarget') + '</label><select id="pilot-correction-field" name="field" required>' +
        Object.keys(correctionFields).map(field => '<option value="' + field + '">' + t(correctionFields[field]) + '</option>').join('') +
        '</select><label for="pilot-correction-text">' + t('reason') + '</label>' +
        '<textarea id="pilot-correction-text" name="text" rows="3" maxlength="600" required></textarea>' +
        '<p>' + t('correctionReview') + '</p><button class="btn btn-pri" type="submit">' + t('send') + '</button></form>';
    } catch (error) {
      content = '<p role="alert">' + t('readFailure') + '</p>';
    }
    return heading('ownCorrection') + '<p>' + R.esc(membership.name) + ' · <span class="num">' +
      R.esc(membership.number) + '</span></p>' + '<p id="pilot-correction-status" role="status" tabindex="-1" hidden></p>' +
      content + action('membership', href('member-account', 'membership'));
  }

  function serviceDirectHref(id, returnTo) {
    const catalogue = window.RadhaServiceCatalogue;
    const settings = catalogue ? catalogue.release(params()) : { demo: false, medicalOpen: false };
    const theme = 'light';
    const selected = document.documentElement.dataset.palette;
    const palette = 'kobalt';
    const lang = locale();
    const svcParams = new URLSearchParams({ loc: lang, theme, palette, from: 'member', returnTo });
    catalogue?.carry(svcParams, settings);
    if (window.RadhaVonesa?.enabled()) svcParams.set('vonesa', '1');
    return R.esc('../../../../../sherbimi-' + id + '/?' + svcParams);
  }

  function valueCard(returnTo) {
    const catalogue = window.RadhaServiceCatalogue;
    const settings = catalogue ? catalogue.release(params()) : { demo: false, medicalOpen: false };
    const entries = [
      ['04', 'svc04Title', 'svc04Desc', false],
      ['01', 'svc01Title', 'svc01Desc', true],
      ['02', 'svc02Title', 'svc02Desc', true],
      ['08', 'svc08Title', 'svc08DemoRow', false],
    ].filter(([id]) => !catalogue || !catalogue.reason(id, settings));
    if (!entries.length) return '';
    return '<section class="card flow pilot-value-card" aria-labelledby="pilot-value-title" data-pilot-value-card>' +
      '<h2 id="pilot-value-title">' + t('valueTitle') + '</h2>' +
      '<div class="stack-s">' + entries.map(([id, titleKey, descKey, isFree]) =>
        '<a class="card crow pilot-value-item" data-pilot-value-service="' + id + '" href="' + serviceDirectHref(id, returnTo) + '">' +
        '<span class="pilot-value-body">' +
        (!isFree ? '<span class="tag pilot-plan-tag">' + t('valueIncluded') + '</span>' : '') +
        '<b>' + t(titleKey) + '</b><span class="svc-assist-sub">' + t(descKey) + '</span></span>' +
        '<span data-icon="next" aria-hidden="true"></span></a>'
      ).join('') + '</div>' +
      '<p class="hint">' + t('svcNote') + '</p></section>';
  }

  function intakeHref(hash) {
    return href('member-intake', hash || 'list');
  }

  function savedIntakeDraft() {
    try {
      const owner = matrix.getCtx()?.key || 'arta';
      const key = 'radha-intake-draft-' + owner;
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const draft = JSON.parse(raw);
      if (!draft || !draft.draftId) return null;
      if (localStorage.getItem('radha-intake-completed-' + key + '-' + draft.draftId)) return null;
      return { step: draft.resumeStep || 'when', type: draft.type || 'car' };
    } catch {
      return null;
    }
  }

  function homeView(state, service) {
    const vonesa = window.RadhaVonesa?.enabled() ? window.RadhaVonesa : null;
    if (vonesa?.includes(state)) return vonesa.view(state, locale());
    const draftInfo = savedIntakeDraft();
    const intakeCta = draftInfo
      ? action('resumeDraft', intakeHref(draftInfo.step))
      : action('startNewCase', intakeHref('list'));
    if (state === 'messages') return conversations(service) + '<p>' + action('backHome', href('member-home', 'turn')) + '</p>';
    if (state === 'cases') return heading('cases') + (vonesa?.caseCard(locale()) || '') + dossierList(true, service) +
      '<div class="btn-row">' + intakeCta + action('backHome', href('member-home', 'turn')) + '</div>' + contact();
    if (state === 'help') return heading('help') + (window.renderMemberServiceCards?.(locale()) || '') +
      '<p>' + action('backHome', href('member-home', 'turn')) + '</p>' + contact();
    if (state === 'membership') return membershipCard() + contact();
    if (state === 'first' || state === 'invited') {
      return heading('greeting') +
        (state === 'invited' && pilotSession() === 'activated' ? '<p role="status">' + t('activation') + '</p>' : '') +
        valueCard('first') +
        '<section class="card flow" data-pilot-first-empty><p>' + t('firstEmpty') + '</p>' +
        '<div class="btn-row">' + (draftInfo ? action('resumeDraft', intakeHref(draftInfo.step), true) : action('startNewCase', intakeHref('list'), true)) + '</div></section>' +
        contact() +
        '<section class="card flow"><h2>' + t('membership') + '</h2><p>' + membershipSummary() + '</p>' +
        action('membership', href('member-account', 'membership')) + '</section>';
    }
    const saved = receipts();
    const greenTask = saved.length && service && greenRequests(service).length;
    return heading('greeting') +
      (greenTask ? greenRequest(service, 'home') : saved.length ?
        '<section class="card flow"><h2>' + t('officeTurn') + '</h2><p>' + t('receipt') + '</p>' +
          action('done', caseHref('ours'), true) + '</section>' : reportRequest('home')) +
      (vonesa?.entry(locale()) || '') +
      valueCard('turn') +
      '<div class="btn-row">' + action('conversations', href('member-home', 'messages')) +
      intakeCta + '</div>' +
      '<section><h2 class="sec">' + t('otherCases') + '</h2>' + dossierList(false, service) + '</section>' + contact() +
      '<section class="card flow"><h2>' + t('membership') + '</h2><p>' + membershipSummary() + '</p>' +
      action('membership', href('member-account', 'membership')) + '</section>';
  }

  function messagesView(ref, noDocument) {
    const history = historyForCase(ref);
    const opening = ref === report ? '<li class="card"><strong>' + t('sender') + '</strong> · ' + time(requestedAt) +
      '<p>' + t('uploadWhy') + '</p></li>' : '';
    const entries = history.messages.map((message) => '<li class="card"><strong>' +
      t(message.from === 'Ekipi i rastit' ? 'sender' : 'you') + '</strong>' +
      (Number.isFinite(Date.parse(message.at)) ? ' · ' + time(message.at) : '') + '<p dir="auto"' +
      (Object.hasOwn(locales, message.lang) ? ' lang="' + F.LANG[message.lang] + '"' : '') + '>' +
      R.esc(message.text) + '</p></li>').join('');
    return '<section class="card flow"><h2>' + t(noDocument ? 'noDoc' : 'communication') + '</h2>' +
      (noDocument ? '<p>' + t('noDocChoice') + '</p>' : '') +
      (history.unavailable ? '<p role="alert">' + t('readFailure') + '</p>' : '') +
      (opening || entries ? '<ol class="stack-s">' + opening + entries + '</ol>' : '<p>' + t('messagesEmpty') + '</p>') +
      (ref === closed ? '<p>' + t('caseClosed') + '</p>' :
      '<form id="pilot-message-form" class="flow pilot-form"><label for="pilot-message-text">' + t(noDocument ? 'reason' : 'write') +
      '</label><textarea id="pilot-message-text" rows="3" maxlength="2000" required></textarea>' +
      '<div id="pilot-message-status" role="status" aria-live="polite" tabindex="-1"></div>' +
      '<button type="submit" class="btn btn-pri btn-s">' + t('send') + '</button></form>') + '</section>';
  }

  function caseHead(key, ref) {
    return heading(key) + '<p class="muted num">' + R.esc(ref) + '</p>';
  }

  function originalPhoto() {
    return '<section class="card flow" data-pilot-fixture-document><h2>' + t('photo') + '</h2><dl class="kv">' +
      '<dt>' + t('sharing') + '</dt><dd data-pilot-fixture-sharing>' + t('shared') + ' ' + time('2026-12-01', 'date') +
      '</dd></dl>' +
      '<div class="btn-row">' +
      '<button type="button" class="btn btn-pri btn-s" data-pilot-doc-open="photo">' + t('docOpenFile') + '</button>' +
      '<button type="button" class="btn btn-s" data-pilot-doc-check="photo">' + t('docCheckState') + '</button></div>' +
      '<p id="pilot-doc-status-photo" role="status" hidden></p>' + simulated('WP-12') + '</section>';
  }

  function documentsView() {
    return heading('documents') + '<p>' + t('case142') + ' · <span class="num">' + report + '</span></p>' +
      '<section class="flow"><h2>' + t('fileList') + '</h2>' + receipts().map((receipt) => receiptCard(receipt, true)).join('') +
      originalPhoto() + '<section class="card flow"><h2>' + t('policeRequest') + '</h2><p>' + t('sender') + ' · ' +
      time(requestedAt) + '</p></section></section>' +
      '<div class="btn-row">' + action('back', caseHref('yours')) + action('backHome', href('member-home', 'turn')) + '</div>';
  }

  function archiveDocuments(ref) {
    const entry = archiveCases[ref];
    return heading('documents') + '<p>' + t(entry.title) + ' · <span class="num">' + ref + '</span></p>' +
      '<section class="card flow"><h2>' + t(entry.document) + '</h2><p>' + time(entry.date, 'date') + '</p>' +
      '<button type="button" class="btn btn-s" data-pilot-case-file>' + t('downloadPdf') + '</button>' +
      '<p id="pilot-case-file-status" role="status" hidden></p></section>' + action('back', caseHref('yours', ref));
  }

  function greenViewState() {
    if (!allowed(greenRef)) return null;
    try {
      const product = greenTrial.read('member', greenRef);
      return product.access && product.intake ? product : null;
    } catch (error) {
      return null;
    }
  }

  function simulated(wp) {
    return '<span class="tag pilot-simulated">' + t('previewNotice') + ' · ' + wp + '</span>';
  }

  function greenDocumentType(id) {
    return id === 'report' || id === 'card';
  }

  function greenDocuments(state) {
    const received = state.documents.filter(item => greenDocumentType(item.id));
    if (!received.length) return '<p>' + t('docsEmpty') + '</p>';
    return '<div class="flow">' + received.map(item => {
      const shares = item.sharedWith.filter(entry => ['bureau', 'insurer'].includes(entry.party));
      const shared = shares.length ? '<ul class="stack-s">' + shares.map(entry =>
        '<li data-pilot-shared-to="' + entry.party + '">' + t(entry.party) + ' · ' + t('sentOn') + ' ' + time(entry.at) + '</li>'
      ).join('') + '</ul>' : t('noShareRecord');
      return '<section class="card flow" data-pilot-green-document="' + item.id + '"><h2>' + t(item.id) + '</h2>' +
        '<dl class="kv"><dt>' + t('receivedBy') + '</dt><dd>' + t('sender') + '</dd>' +
        '<dt>' + t('savedAt') + '</dt><dd>' + time(item.at) + '</dd>' +
        '<dt>' + t('documentReview') + '</dt><dd>' + t('noReviewRecord') + '</dd>' +
        '<dt>' + t('sharing') + '</dt><dd>' + shared + '</dd></dl>' + simulated('WP-11') + '</section>';
    }).join('') + '</div>';
  }

  function greenRequests(state) {
    return state.request && !state.closed ? ['report', 'card'].filter(id =>
      !state.documents.some(item => item.id === id)
    ) : [];
  }

  function greenRequest(state, target) {
    const due = greenRequests(state);
    const needingReport = due.includes('report');
    const taskName = needingReport ? 'report' : 'card';
    if (!due.length) return '';
    return '<section class="task pilot-letter" data-party="member" aria-labelledby="pilot-green-task">' +
      '<p class="pilot-turn-tab"><span data-mark="member" aria-hidden="true"></span>' + t('memberTurn') + '</p>' +
      '<h2 id="pilot-green-task">' + t(taskName) + '</h2>' +
      (needingReport ? '<p dir="auto">' + R.esc(state.request.text) + '</p>' : '') +
      (needingReport && state.request.date ? '<p data-pilot-member-deadline><strong>' + t('deadline') +
        '</strong> · ' + time(state.request.date, 'date') + '</p><p>' + t('lateOpen') + '</p>' : '') +
      (target === 'home' ? action('greenCaseAction', caseHref('yours', greenRef), true) :
        target === 'case' ? action('upload', caseHref('upload', greenRef), true) +
          action('noDoc', caseHref('no-document', greenRef)) :
          '<form class="flow pilot-form" id="pilot-green-attach" data-pilot-green-action="attach">' +
          '<label for="pilot-green-document">' + t('greenDocument') + '</label><select id="pilot-green-document" name="document" required>' +
          '<option value="">' + t('greenSelect') + '</option>' + due.map(id =>
            '<option value="' + id + '">' + t(id) + '</option>'
          ).join('') + '</select><button class="btn btn-pri" type="submit">' + t('greenAttach') + '</button></form>') +
      simulated('WP-11') + '</section>';
  }

  function greenResponseTiming(clock) {
    if (!clock) return '';
    return '<dl class="kv"><dt>' + t('target') + '</dt><dd data-pilot-green-target>' +
      time(clock.until, 'date') + ' · 16:00</dd>' +
      (clock.firstReply ? '<dt>' + t('firstReply') + '</dt><dd data-pilot-green-first-reply>' + time(clock.firstReply) + '</dd>' : '') +
      (Number.isFinite(clock.elapsedMinutes) ? '<dt>' + t('elapsed') + '</dt><dd>' + clock.elapsedMinutes + ' ' + t('minutes') + '</dd>' : '') +
      '</dl>';
  }

  function greenStage(state) {
    if (state.closed) return '<section class="card flow" data-pilot-green-outcome><h2>' + t('closedOutcome') + '</h2>' +
      '<p dir="auto">' + R.esc(state.closed.text) + '</p><p>' + time(state.closed.at) + '</p>' +
      action('contactOutcome', href('member-home', 'help')) + simulated('WP-12') + '</section>';
    const status = ({
      'waiting-reply': 'greenWaiting',
      'follow-up': 'greenReply',
    })[state.phase] || 'greenReview';
    return '<section class="card flow" data-pilot-green-stage><h2>' + t(status) + '</h2>' +
      (state.documents.length ? '<p data-pilot-green-receipt>' + t('receipt') + '</p>' : '') +
      greenResponseTiming(state.responseClock) + simulated(['waiting-reply', 'follow-up'].includes(state.phase) ? 'WP-12' : 'WP-11') + '</section>';
  }

  function greenMessages(state, noDocument) {
    const messages = state.messages;
    const history = messages.length ? '<ol class="stack-s">' + messages.map(message =>
      '<li class="card"><strong>' + t(message.from === 'staff' ? 'sender' : 'you') + '</strong>' +
      (message.at ? ' · ' + time(message.at) : '') + '<p dir="auto"' +
      (Object.hasOwn(locales, message.language) ? ' lang="' + F.LANG[message.language] + '"' : '') + '>' +
      R.esc(message.text) + '</p></li>'
    ).join('') + '</ol>' : '<p>' + t('messagesEmpty') + '</p>';
    return '<section class="card flow" data-pilot-green-messages><h2>' + t(noDocument ? 'noDoc' : 'communication') + '</h2>' +
      (noDocument && !state.closed ? '<p>' + t('noDocChoice') + '</p>' : '') + history +
      greenResponseTiming(state.responseClock) +
      (state.closed ? action('contactOutcome', href('member-home', 'help')) :
        '<form id="pilot-green-message-form" class="flow pilot-form" data-pilot-green-action="memberMessage">' +
        '<label for="pilot-green-message-text">' + t(noDocument ? 'reason' : 'write') + '</label>' +
        '<textarea id="pilot-green-message-text" name="text" rows="3" maxlength="600" required></textarea>' +
        '<button class="btn btn-pri btn-s" type="submit">' + t('send') + '</button></form>') +
      simulated('WP-11') + '</section>';
  }

  function greenCase(state, view) {
    let content = '';
    if (view === 'messages' || view === 'no-document') content = greenMessages(state, view === 'no-document');
    else if (view === 'upload' && greenRequests(state).length) content = greenRequest(state, 'upload');
    else content = greenRequest(state, 'case') + greenStage(state) +
      (state.documents.length ? '<section class="flow"><h2 class="sec">' + t('fileList') + '</h2>' + greenDocuments(state) + '</section>' : '');
    return caseHead('case164', greenRef) + '<p id="pilot-green-status" role="status" tabindex="-1" hidden></p>' +
      content + '<div class="btn-row">' +
      action('documents', href('member-documents', 'case', greenRef)) +
      (view === 'messages' || view === 'no-document' ? action('back', caseHref('yours', greenRef)) :
        action('communication', caseHref('messages', greenRef)) + action('backCases', href('member-home', 'cases'))) + '</div>';
  }

  function conversations(state) {
    const entries = [[report, 'case142'], ...(state ? [[greenRef, 'case164']] : []),
      ...Object.entries(archiveCases).map(([ref, entry]) => [ref, entry.title])];
    return heading('conversations') + '<div class="stack-s">' + entries.filter(([ref]) => allowed(ref)).map(([reference, title]) =>
      '<a class="card crow" href="' + caseHref('messages', reference) + '"><span data-icon="msg"></span><span><b>' +
      t(title) + '</b><span class="d">' + R.esc(reference) + '</span></span><span data-icon="next"></span></a>'
    ).join('') + '</div>';
  }

  function inputStatus(state) {
    if (state === 'checking') return 'checking';
    if (state === 'received') return 'confirmed';
    return state;
  }

  function availablePath() {
    return params().getAll('ref').length <= 1;
  }

  function mount() {
    if (params().get('pilot') !== 'shkup') return false;
    const main = document.getElementById('main');
    const header = document.querySelector('.m-top');
    const nav = document.querySelector('.m-nav');
    const screen = document.body.dataset.screen;
    const uploadQueue = [];
    let uploadScenario = 'success';
    let running = false;
    let greenSaving = false;
    let draft = '';
    let messageAttempt;
    const validRefs = [report, greenRef, roof, closed];
    const initialNote = document.querySelector('.member > .pair');
    initialNote?.remove();
    if (params().get('controls') !== '1') document.querySelector('.proto')?.remove();

    document.body.classList.add('pilot-member');
    document.body.dataset.localeView = 'pilot-shkup';
    window.RADHA_TRANSLATED_VIEWS = ['pilot-shkup'];
    window.I18N = { sq: {}, mk: {}, en: {}, sr: {} };
    nav.removeAttribute('data-member-nav');
    nav.setAttribute('data-pilot-member-nav', '');
    new ResizeObserver(() => {
      if (!nav.hidden) document.documentElement.style.setProperty('--pilot-dock-height', nav.offsetHeight + 'px');
    }).observe(nav);

    function drawHeader() {
      header.innerHTML = '<span class="wordmark">Interdomestik</span>' +
        '<div class="pilot-language"><label for="pilot-member-lang">' + t('language') + '</label>' +
        '<select id="pilot-member-lang"><option value="sq" lang="sq">Shqip</option>' +
        '<option value="mk" lang="mk">Македонски</option><option value="en" lang="en">English</option><option value="sr" lang="sr-Latn">Srpski</option></select></div>';
      header.querySelector('select').value = locale();
    }

    function drawNav(active, ref, vonesaStep) {
      nav.hidden = !allowed(report);
      nav.toggleAttribute('data-vonesa-compact', vonesaStep);
      nav.setAttribute('aria-label', t('navLabel'));
      nav.innerHTML = [
        ['home', 'member-home', 'turn', 'house'],
        ['cases', 'member-home', 'cases', 'cases'],
        ['documents', 'member-documents', 'case', 'folder'],
        ['help', 'member-home', 'help', 'help'],
        ['membership', 'member-account', 'membership', 'card'],
      ].map(([key, page, hash, icon]) => {
        const short = vonesaStep ? window.RadhaVonesa.tab(key, locale()) : '';
        const target = screen === 'member-home' && page === 'member-home'
          ? '#' + hash
          : href(page, hash, key === 'documents' ? ref : undefined);
        return '<a href="' + target + '"' +
          (key === active ? ' aria-current="page"' : '') + (short ? ' aria-label="' + t(key) + '"' : '') +
          '><span class="tab-icon" data-icon="' + icon + '" aria-hidden="true"></span>' +
          '<span class="tab-label">' + t(key) + '</span>' +
          (short ? '<span class="vonesa-tab-short" aria-hidden="true">' + short + '</span>' : '') + '</a>';
      }).join('');
      window.RadhaIcons.hydrate(nav);
    }

    function uploadPanel() {
      return '<section class="card flow pilot-form" data-pilot-upload><h2>' + t('uploadTitle') + '</h2><p>' + t('fileHint') + '</p>' +
        '<div class="field"><label class="btn pilot-upload-file" for="pilot-file">' + t('select') +
        '<input type="file" id="pilot-file" class="vh" accept="' + accept + '" multiple></label>' +
        '<p id="pilot-upload-status" class="hint" role="status" aria-live="polite" tabindex="-1"></p></div>' +
        '<p class="hint">' + t('synthetic') + '</p>' +
        '<details id="pilot-simulation"><summary>' + t('scenario') + '</summary><fieldset id="pilot-upload-scenario">' +
        '<legend class="vh">' + t('scenario') + '</legend>' +
        ['success', 'failure', 'unknownBefore', 'unknownAfter', 'interruptSecond'].map((key) =>
          '<label><input type="radio" name="pilot-upload-scenario" value="' + key + '"' +
          (uploadScenario === key ? ' checked' : '') + '><span>' + t(key) + '</span></label>').join('') +
        '</fieldset></details>' +
        '<ul id="pilot-file-list"></ul><div id="pilot-receipt-link"></div></section>';
    }

    function renderUploadStatus(focusId) {
      const list = document.getElementById('pilot-file-list');
      if (!list) return;
      const control = document.getElementById('pilot-file');
      const blocked = running || uploadQueue.some((item) => ['unknown', 'checking', 'checkFailed'].includes(item.state));
      control.disabled = blocked;
      document.getElementById('pilot-upload-scenario').disabled = blocked;
      const status = document.getElementById('pilot-upload-status');
      const label = uploadQueue.map((item) => item.file.name + ' · ' + t(inputStatus(item.state))).join('. ') ||
        t('noFilesSelected');
      if (status.textContent !== label) status.textContent = label;
      const afterCheck = ['unknown', 'checkFailed', 'absent', 'saveFailed'];
      list.innerHTML = uploadQueue.map((item, index) => {
        const checked = item.state === 'unknown' || item.state === 'checkFailed';
        const actionKey = checked ? 'check' : 'retry';
        const canAct = afterCheck.includes(item.state) && (checked || !blocked);
        return '<li class="card" data-pilot-file-state="' + item.state + '"><b>' + R.esc(item.file.name) +
          '</b><p>' + t(inputStatus(item.state)) + (item.receipt ? ' · ' + time(item.receipt.receivedAt) : '') + '</p>' +
          (canAct ? '<button class="btn btn-s' + (checked ? ' btn-pri' : '') + '" type="button" id="pilot-file-action-' + index +
            '" data-pilot-file-action="' + index + '">' + t(actionKey) + '</button>' : '') + '</li>';
      }).join('');
      const link = document.getElementById('pilot-receipt-link');
      link.innerHTML = !blocked && receipts().length ? action('done', caseHref('ours'), true) : '';
      if (focusId !== undefined) (document.getElementById('pilot-file-action-' + focusId) || status).focus();
    }

    function dossierView(state, ref) {
      if (Object.hasOwn(archiveCases, ref)) {
        const lead = caseHead(archiveCases[ref].title, ref);
        if (state === 'messages') return lead + messagesView(ref, false) + action('back', caseHref('yours', ref));
        const status = ref === roof ? '<h2>' + t('officeTurn') + '</h2><p>' + t('roofStatus') + '</p>' :
          '<h2>' + t('caseClosed') + '</h2>';
        return lead + '<section class="card flow">' + status +
          action('fileList', href('member-documents', 'case', ref)) + '</section>' + contact(ref);
      }
      const accepted = receipts();
      const headingHtml = caseHead('case142', ref);
      if (state === 'upload') return headingHtml + uploadPanel() + externalDeadline() + action('back', '#yours') + contact(ref);
      if (state === 'messages' || state === 'no-document') return headingHtml +
        messagesView(ref, state === 'no-document') + action('back', '#yours');
      const docLink = action('documents', href('member-documents', 'case', report));
      return headingHtml +
        (accepted.length ? '<div class="flow">' + accepted.map((receipt) => receiptCard(receipt, false)).join('') +
          action('upload', '#upload') + '</div>' : reportRequest('case')) +
        externalDeadline() + originalPhoto() + '<div class="btn-row">' + docLink + action('backCases', href('member-home', 'cases')) + '</div>' + contact(ref);
    }

    function syncLanguageMetadata() {
      document.documentElement.lang = F.LANG[locale()];
      document.documentElement.dataset.uiLocale = locale();
    }

    function render(focusHeading) {
      let state = location.hash.slice(1);
      const page = screen.replace('member-', '');
      const vonesa = page === 'home' ? window.RadhaVonesa : null;
      if (vonesa && !allowed(report)) vonesa.clear();
      const vonesaStep = Boolean(vonesa?.includes(state));
      if (vonesa?.recognizes(state) && !vonesaStep) {
        state = 'turn';
        history.replaceState(history.state, '', '#turn');
      }
      const ref = params().get('ref') || report;
      const service = greenViewState();
      const supportsRef = ['case', 'documents'].includes(page) ? ref !== greenRef || service : ref === report;
      const canView = availablePath() && validRefs.includes(ref) && allowed(ref) && supportsRef;
      main.toggleAttribute('data-pilot-session-required', !pilotSession());
      drawHeader();
      if (!canView) {
        uploadQueue.length = 0;
        draft = '';
        messageAttempt = undefined;
        const resume = !pilotSession() && availablePath() && validRefs.includes(ref) &&
          window.RadhaPilotAccess?.resumeSignIn(screen, state || (page === 'home' ? 'turn' : 'yours'), ref);
        main.innerHTML = resume
          ? heading('sessionNeeded') + '<p>' + t('sessionResume') + '</p>' +
            action('signIn', R.esc(resume), true)
          : heading('missing') + action('signIn', href('member-join', 'signin'));
      } else if (page === 'home') main.innerHTML = homeView(state, service);
      else if (page === 'documents') main.innerHTML = ref === greenRef
        ? heading('documents') + '<p>' + t('case164') + ' · <span class="num">' + greenRef + '</span></p>' +
          greenDocuments(service) + '<p>' + action('back', caseHref('yours', greenRef)) + '</p>'
        : ref === report ? documentsView() : archiveDocuments(ref);
      else if (page === 'account') main.innerHTML = (state === 'correction' ? correctionView() : state === 'rights' ? rightsView() : membershipCard()) + contact();
      else main.innerHTML = ref === greenRef ? greenCase(service, state) : dossierView(state, ref);
      const homeTab = ['messages', 'vonesa-dosja'].includes(state) ? 'cases' : vonesaStep ? 'help' : ['cases', 'help', 'membership'].includes(state) ? state : 'home';
      drawNav(({ home: homeTab, case: 'cases', documents: 'documents', account: 'membership' })[page],
        canView ? ref : report, vonesaStep);
      if (!canView) {
        nav.hidden = true;
        nav.replaceChildren();
      } else {
        try {
          const key = 'radha-shkup-member-locale:arta';
          if (localStorage.getItem(key) !== locale()) localStorage.setItem(key, locale());
        } catch (error) { /* The interface remains usable when preferences cannot be stored. */ }
      }
      window.RadhaIcons.hydrate(main);
      if (state === 'upload') renderUploadStatus();
      const messageField = main.querySelector('#pilot-message-text, #pilot-green-message-text');
      if (messageField) messageField.value = draft;
      const pageTitle = document.getElementById('pilot-heading');
      document.title = pageTitle.textContent + ' · Radha';
      syncLanguageMetadata();
      const focusParam = params().get('focus');
      const focusId = focusParam && focusParam.startsWith('svc-') ? focusParam.slice(4) : null;
      const focusTarget = focusId
        ? main.querySelector('[data-pilot-value-service="' + focusId + '"], [data-member-service="' + focusId + '"]')
        : null;
      if (focusTarget) {
        focusTarget.focus();
      } else if (focusHeading) {
        window.scrollTo(0, 0);
        pageTitle.focus({ preventScroll: true });
      }
    }

    function verifyUploadAccess() {
      if (allowed(report)) return true;
      render(false);
      return false;
    }

    async function nextUpload() {
      if (!verifyUploadAccess()) return;
      if (running || uploadQueue.some((item) => ['unknown', 'checking', 'checkFailed'].includes(item.state))) return;
      const index = uploadQueue.findIndex((item) => item.state === 'waiting');
      if (index < 0) return;
      const item = uploadQueue[index];
      running = true;
      item.state = 'busy';
      renderUploadStatus();
      await new Promise((resolve) => setTimeout(resolve, 450));
      const simulation = item.scenario;
      item.scenario = 'success';
      try {
        if (!verifyUploadAccess()) return;
        // Distinguish a known simulated failure, an unanswered response, and a confirmed write.
        if (simulation === 'failure') item.state = 'saveFailed';
        else if (!navigator.onLine || simulation === 'unknownBefore') item.state = 'unknown';
        else {
          const receipt = await files.saveMemberUpload(report, item.file);
          if (!navigator.onLine || simulation === 'unknownAfter') item.state = 'unknown';
          else {
            item.receipt = receipt;
            item.state = 'received';
          }
        }
      } catch (error) {
        item.state = 'unknown';
      } finally {
        running = false;
      }
      if (!verifyUploadAccess()) return;
      renderUploadStatus(item.state === 'unknown' ? index : undefined);
      if (item.state !== 'unknown') nextUpload();
    }

    async function checkUpload(item, index) {
      if (!verifyUploadAccess()) return;
      item.state = 'checking';
      renderUploadStatus();
      try {
        if (!navigator.onLine) throw new Error('Offline');
        const receipt = await files.findMemberUpload(report, item.file);
        if (receipt) item.receipt = receipt;
        item.state = receipt ? 'received' : 'absent';
      } catch (error) {
        item.state = 'checkFailed';
      }
      if (!verifyUploadAccess()) return;
      renderUploadStatus(index);
      if (item.state === 'received') nextUpload();
    }

    main.addEventListener('change', (event) => {
      if (event.target.name === 'pilot-upload-scenario') uploadScenario = event.target.value;
      if (event.target.id !== 'pilot-file' || event.target.disabled || !verifyUploadAccess()) return;
      Array.from(event.target.files).forEach((file, index) => {
        const scenario = uploadScenario === 'interruptSecond' ? (index === 1 ? 'unknownBefore' : 'success') :
          index === 0 ? uploadScenario : 'success';
        uploadQueue.push({ file, scenario, state: files.uploadError(file) ? 'invalidFile' : 'waiting' });
      });
      event.target.value = '';
      uploadScenario = 'success';
      document.querySelector('#pilot-upload-scenario input[value="success"]').checked = true;
      renderUploadStatus();
      nextUpload();
    });

    main.addEventListener('click', (event) => {
      const signOutBtn = event.target.closest('#pilot-sign-out');
      if (signOutBtn) {
        try { sessionStorage.removeItem('radha-shkup-fable-import-session'); } catch {}
        location.assign(signOutBtn.dataset.signoutHref);
        return;
      }
      const docOpenBtn = event.target.closest('[data-pilot-doc-open]');
      if (docOpenBtn) {
        const status = document.getElementById('pilot-doc-status-' + docOpenBtn.dataset.pilotDocOpen);
        const mode = params().get('docState');
        if (mode === 'unavailable' || mode === 'error') {
          if (status) {
            status.hidden = false;
            status.setAttribute('role', mode === 'error' ? 'alert' : 'status');
            status.textContent = t(mode === 'error' ? 'docStateError' : 'docStateUnavailable');
          }
          return;
        }
        const ref = params().get('ref') || report;
        const archive = window.RadhaPdf?.downloadArchive;
        if (!status || ref !== report || !allowed(ref) || !availablePath()) return;
        const showDocumentStatus = (key, role) => {
          status.hidden = false;
          status.setAttribute('role', role);
          status.textContent = t(key);
        };
        if (!archive) {
          showDocumentStatus('docStateUnavailable', 'alert');
          return;
        }
        archive('fotot-e-vendit.zip').then(
          () => showDocumentStatus('docStateSaved', 'status'),
          () => showDocumentStatus('docStateUnavailable', 'alert')
        );
        return;
      }
      const docBtn = event.target.closest('[data-pilot-doc-check]');
      if (docBtn) {
        const status = document.getElementById('pilot-doc-status-' + docBtn.dataset.pilotDocCheck);
        if (status) {
          const mode = params().get('docState');
          status.hidden = false;
          status.setAttribute('role', mode === 'error' ? 'alert' : 'status');
          status.textContent = t(mode === 'error' ? 'docStateError' : mode === 'unavailable' ? 'docStateUnavailable' : 'docStateSaved');
        }
        return;
      }
      const button = event.target.closest('[data-pilot-file-action]');
      if (!button || !verifyUploadAccess()) return;
      const index = Number(button.dataset.pilotFileAction);
      const item = uploadQueue[index];
      if (['unknown', 'checkFailed'].includes(item.state)) {
        checkUpload(item, index);
      } else if (['absent', 'saveFailed'].includes(item.state)) {
        item.state = 'waiting';
        nextUpload();
      }
    });

    main.addEventListener('input', (event) => {
      if (['pilot-message-text', 'pilot-green-message-text'].includes(event.target.id)) draft = event.target.value;
    });

    function greenFeedback(key, error) {
      const status = document.getElementById('pilot-green-status');
      if (!status) return;
      status.setAttribute('role', error ? 'alert' : 'status');
      status.textContent = t(key);
      status.hidden = false;
      status.focus();
    }

    main.addEventListener('submit', async (event) => {
      const form = event.target;
      const action = form.dataset.pilotGreenAction;
      if (!['attach', 'memberMessage'].includes(action)) return;
      event.preventDefault();
      if (greenSaving || !greenViewState() || params().get('ref') !== greenRef) return;
      const button = form.querySelector('button[type="submit"]');
      const data = Object.fromEntries(new FormData(form));
      button.disabled = true;
      greenSaving = true;
      try {
        if (!navigator.onLine) throw new Error('Offline');
        await greenTrial.run('member', greenRef, action, { ...data, language: locale() });
        draft = '';
        render(false);
        greenFeedback(action === 'attach' ? 'greenReceipt' : 'sent', false);
      } catch (error) {
        greenFeedback(action === 'attach' ? 'saveFailed' : 'messageFailure', true);
      } finally {
        greenSaving = false;
        button.disabled = false;
      }
    });
    main.addEventListener('submit', async (event) => {
      const form = event.target;
      if (form.id !== 'pilot-correction-form') return;
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      if (button.disabled || !allowed(report)) return;
      const fields = new FormData(form);
      const field = fields.get('field');
      const text = String(fields.get('text') || '').trim();
      if (!Object.hasOwn(correctionFields, field) || !text) return;
      button.disabled = true;
      try {
        const commit = () => {
          if (!allowed(report)) throw new Error('Member session ended');
          if (correctionRecord()) return;
          const serialized = JSON.stringify({ memberNo: membership.number, field, text, at: new Date().toISOString() });
          localStorage.setItem(correctionKey, serialized);
          if (localStorage.getItem(correctionKey) !== serialized) throw new Error('Correction request not confirmed');
        };
        if (navigator.locks?.request) await navigator.locks.request(correctionKey, commit);
        else commit();
        render(false);
        document.querySelector('[data-pilot-correction-record]')?.setAttribute('role', 'status');
        document.getElementById('pilot-heading')?.focus();
      } catch (error) {
        const status = document.getElementById('pilot-correction-status');
        if (status) {
          status.hidden = false;
          status.setAttribute('role', 'alert');
          status.textContent = t('messageFailure');
          status.focus();
        }
      } finally {
        button.disabled = false;
      }
    });

    main.addEventListener('submit', (event) => {
      if (event.target.id !== 'pilot-message-form') return;
      event.preventDefault();
      const ref = params().get('ref') || report;
      if (screen !== 'member-case' || !availablePath() || ![report, roof].includes(ref)) return;
      const prefix = caseMessagePrefix(ref);
      const field = document.getElementById('pilot-message-text');
      const text = field.value.trim();
      if (!text) {
        field.value = '';
        field.reportValidity();
        return;
      }
      try {
        if (!prefix || !navigator.onLine) throw new Error('Unavailable');
        if (!messageAttempt || messageAttempt.text !== text) {
          messageAttempt = { ...R.caseMessages.prepare(null, 'Ju', text), lang: locale() };
        }
        R.caseMessages.save(prefix, [], messageAttempt);
        messageAttempt = null;
        draft = '';
        render(false);
        document.getElementById('pilot-message-status').textContent = t('sent');
      } catch (error) {
        document.getElementById('pilot-message-status').textContent = t('messageFailure');
      }
      document.getElementById('pilot-message-status').focus();
    });

    main.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-pilot-case-file]');
      if (!button || button.disabled || screen !== 'member-documents' || !availablePath()) return;
      const ref = params().get('ref');
      if (!Object.hasOwn(archiveCases, ref) || !allowed(ref)) return;
      button.disabled = true;
      const status = document.getElementById('pilot-case-file-status');
      status.hidden = true;
      try {
        await window.RadhaPdf.downloadArchive(archiveCases[ref].file);
      } catch (error) {
        status.hidden = false;
        status.textContent = t('fileUnavailable');
      } finally {
        button.disabled = false;
      }
    });

    header.addEventListener('change', (event) => {
      if (event.target.id !== 'pilot-member-lang') return;
      const lang = event.target.value;
      const control = document.getElementById('proto-locale');
      if (control) {
        control.value = lang;
        control.dispatchEvent(new Event('change'));
      } else {
        const current = new URL(location.href);
        current.searchParams.set('loc', lang);
        history.replaceState(history.state, '', current);
        render(false);
      }
      document.getElementById('pilot-member-lang').focus();
    });
    if (screen === 'member-home' && window.RadhaVonesa?.enabled()) {
      window.RadhaVonesa.bind(main, locale, () => allowed(report));
    }
    window.RadhaRerender = () => render(false);
    window.addEventListener('hashchange', () => {
      render(true);
      requestAnimationFrame(syncLanguageMetadata);
    });
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) {
        matrix.syncProfile();
        render(false);
      }
    });
    window.addEventListener('storage', (event) => {
      const ref = params().get('ref') || report;
      if (event.key !== greenTrial.KEY && !R.caseMessages.changed(caseMessagePrefix(ref), event) &&
          !event.key?.includes(report)) return;
      if (!allowed(ref)) return;
      const state = location.hash.slice(1);
      if (state !== 'upload' && !draft) render(false);
    });
    render(false);
    return true;
  }

  window.RadhaShkupMember = { mount };
})();
