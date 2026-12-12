/* The Skopje pilot uses the existing synthetic role, case, handover and document stores. */
(function () {
  'use strict';
  const R = window.Radha;
  const M = window.RadhaMatrix;
  const D = window.RadhaDocumentFollowup;
  const translate = window.Stage6OfficeCopy;
  const esc = R.esc;
  const main = document.getElementById('main');
  const query = new URLSearchParams(location.search);
  document.body.toggleAttribute('data-stage6-review', query.get('controls') === '1');
  const addedProfile = query.get('profile');
  if (addedProfile && Object.hasOwn(M.PROFILES, addedProfile)) {
    M.setProfile(addedProfile);
    query.delete('profile');
    history.replaceState(history.state, '', location.pathname + '?' + query);
  }
  const today = '2026-12-03';
  const namespace = 'radha-stage6-office-v1:';
  const demoProfiles = ['drita', 'arsim', 'ljubica', 'besnik-ta'];
  const recipientLanguages = { drita: 'sq', arsim: 'mk', arta: 'sq', 'yllka-skopje-a': 'sq', 'yllka-skopje-b': 'mk' };
  const knownCases = [
    [164, 'Arta Krasniqi', 'MK-2026-001402', 'greenCard', 'review', today, 'reviewNew'],
    [142, 'Arta Krasniqi', 'MK-2026-001402', 'accident', 'review', '2026-12-02', 'inspectReport', '2026-12-18'],
    [916, 'Yllka Osmani', 'MK-2026-019128', 'claimDocuments', 'newCase', '2026-12-04', 'reviewNew'],
    [917, 'Yllka Osmani', 'MK-2026-019137', 'liability', 'newCase', '2026-12-04', 'reviewNew'],
    [918, 'Yllka Osmani', 'MK-2026-019184', 'liability', 'newCase', '2026-12-07', 'followUp']
  ].map(([number, name, memberNo, title, status, due, next, external]) => ({
    ref: 'CLM-MK-2026-' + String(number).padStart(6, '0'), number, name, memberNo, title, status, due, next, external
  }));
  const views = ['queue', 'find', 'verify', 'case', 'handover', 'shift', 'intake', 'support'];
  let actor, locale, transfer, mode, draft, intake, messageAttempt, busy = false, dirty = false;
  let failRead = query.get('read') === 'failed';
  let statusMessage = '';

  function text(key, lang = locale) { return translate(key, lang).text; }
  function span(key) {
    const copy = translate(key, locale);
    return '<span' + (copy.lang !== locale ? ' lang="' + copy.lang + '"' : '') + '>' + esc(copy.text) + '</span>';
  }
  const t = key => esc(text(key));
  const person = key => M.PROFILES[key]?.name || M.PROFILES[key]?.label || '';
  const officeActor = profile => profile.tenantId === 'tenant_mk' && profile.branchId === 'shkup-qender' &&
    ['staff', 'branch_manager'].includes(profile.role);
  const staffActor = profile => officeActor(profile) && profile.role === 'staff';
  const filter = () => query.get('filter') === 'all' ? 'all' : 'today';
  const searchView = () => query.get('source') === 'find' ? 'find' : 'queue';
  const activeView = () => views.includes(query.get('view')) ? query.get('view') : actor.role === 'branch_manager' ? 'shift' : 'queue';
  const refOf = () => query.get('ref');
  const searchKey = () => namespace + 'search:' + actor.userId;
  const verificationKey = ref => searchKey() + ':verified:' + ref;
  function href(view, options = {}) {
    const p = new URLSearchParams({ view, loc: R.locale || locale });
    Object.entries(options).forEach(([key, value]) => { if (value) p.set(key, value); });
    return 'zyra-shkup.html?' + p;
  }
  function basis() {
    return { filter: filter(), source: searchView(), lookup: query.get('lookup'), origin: query.get('origin') };
  }
  function caseHref(view, ref, extra = {}) { return href(view, { ref, ...basis(), ...extra }); }
  function queueReturn() {
    return href(searchView(), { filter: filter(), lookup: query.get('lookup'), return: query.get('origin') || refOf() });
  }
  function link(key, url, primary = false) {
    return '<a class="btn' + (primary ? ' btn-pri' : '') + '" href="' + esc(url) + '">' + t(key) + '</a>';
  }
  function button(key, attrs = '', primary = false) {
    return '<button type="button" class="btn' + (primary ? ' btn-pri' : '') + '" ' + attrs + '>' + t(key) + '</button>';
  }
  function submit(key, primary = true) { return '<button type="submit" class="btn' + (primary ? ' btn-pri' : '') + '">' + t(key) + '</button>'; }
  function date(value) { return value ? R.F.el(value, locale) : t('noDate'); }
  function recordedAt(value) { return Number.isFinite(Date.parse(value)) ? R.F.el(value, locale, 'dateTime') : esc(value || ''); }
  function heading(key, detail = '', search = '') {
    return '<header class="d-head' + (key === 'queue' ? ' stage6-queue-head' : '') +
      '"><div class="stage6-top"><span class="wordmark">Interdomestik</span>' +
      more() + '</div>' +
      '<div class="stage6-heading"><h1 id="title" tabindex="-1">' + t(key) + '</h1>' + detail + '</div>' + search + '</header>';
  }
  function profileControl() {
    return '<form id="stage6-profile" class="row"><label for="stage6-actor">' + t('account') + '</label>' +
      '<select id="stage6-actor" class="input" required><option value="">' + t('selectAccount') + '</option>' + demoProfiles.map(key => {
        const selected = actor.key === key ? ' selected' : '';
        return '<option value="' + key + '"' + selected + '>' + (key === 'besnik-ta' ? t('outside') : esc(person(key))) + '</option>';
      }).join('') + '</select>' + submit('switchAccount', false) + '</form>';
  }
  function languageControl() {
    return '<div class="stage6-language"><label for="stage6-language">' + t('language') + '</label><select id="stage6-language" class="input">' +
      ['sq', 'mk', 'en', 'sr'].map(lang => '<option value="' + lang + '" lang="' + R.F.LANG[lang] + '"' +
        (lang === locale ? ' selected' : '') + '>' + esc(text('localeNames', lang)) + '</option>').join('') + '</select></div>';
  }
  function navigation(view) {
    const current = ['find', 'intake', 'support'].includes(view) ? view : actor.role === 'branch_manager' ? 'shift' : 'queue';
    const role = actor.role === 'branch_manager' ? 'branch_manager' : 'staff';
    const external = file => R.communicationHref(file);
    const tabs = !officeActor(actor) ? [] : role === 'staff'
      ? [['queue', 'list', href('queue')], ['find', 'search', href('find')], ['intake', 'person', href('intake')], ['support', 'help', href('support')]]
      : [['shift', 'calendar', href('shift')], ['overview', 'sun', external('zyra-role-shkup.html?role=manager')], ['support', 'help', href('support')]];
    const items = tabs.map(([key, icon, url]) => '<a data-office-tab="' + key + '" href="' + esc(url) + '"' +
      (key === current ? ' aria-current="page"' : '') + '><span class="tab-icon" aria-hidden="true">' + R.icon(icon, 'i-s') +
      '</span><span class="tab-label">' + t(key === 'queue' ? 'queueTab' : key) + '</span></a>').join('');
    const side = document.getElementById('stage6-nav');
    side.lang = R.F.LANG[locale];
    side.setAttribute('aria-label', text('menu'));
    side.innerHTML = '<a class="wordmark" href="' + esc(href(role === 'staff' ? 'queue' : 'shift')) + '">Interdomestik</a>' + items;
    const dock = document.getElementById('stage6-dock');
    dock.lang = R.F.LANG[locale];
    dock.hidden = !tabs.length;
    dock.dataset.officeNav = role;
    dock.setAttribute('aria-label', text('menu'));
    dock.innerHTML = items;
  }
  function readWork(item) {
    const dossier = M.findDossier(item.ref);
    const handover = M.readHandover(item.ref, true);
    const owner = M.assignedStaffId(dossier, handover);
    const accepted = handover?.accepted ? handover :
      (Array.isArray(handover?.history) ? handover.history.findLast(entry => entry?.accepted) : null);
    const assignmentVersion = accepted ?
      JSON.stringify([accepted.fromId, accepted.toId, accepted.sentAt, accepted.acceptedAt]) : null;
    const savedTask = JSON.parse(localStorage.getItem(namespace + 'task:' + item.ref) || 'null');
    // Older tasks belong to the owner before the first acceptance.
    const task = (savedTask?.assignmentVersion ?? null) === assignmentVersion ? savedTask : null;
    if (task && (!task.next || !validDate(task.check))) throw Error('Invalid task record.');
    const assignedNext = task?.next || accepted?.next;
    const next = assignedNext || text(item.next);
    const check = task?.check ?? accepted?.check ?? item.due;
    const canonicalNext = assignedNext || item.next;
    return { ...item, dossier, handover, owner, next, check, canonicalNext, assignmentVersion };
  }
  function withinBranch(item) {
    const dossier = M.findDossier(item.ref);
    return dossier?.tenantId === actor.tenantId && dossier.branchId === actor.branchId;
  }
  function access(item) { return withinBranch(item) ? M.checkAccess('staff', item.ref, actor) : { allowed: false }; }
  function fullAccess(item) { const a = access(item); return a.allowed && !a.formerAssignee; }
  function writeAccess(item) { const a = access(item); return staffActor(actor) && a.allowed && !a.readOnlyClaims; }
  const lookup = () => query.get('lookup') ? sessionStorage.getItem(searchKey()) || '' : '';
  const normalize = value => value.trim().toUpperCase();
  function queueItems(requested, useFilter = true) {
    return knownCases.filter(fullAccess).filter(item =>
      requested ? normalize(item.memberNo) === requested : !useFilter || filter() === 'all' || item.due <= today).map(readWork);
  }
  function resultIdentity(item) {
    return '<div class="stage6-queue-identity" data-queue-identity><span class="stage6-identity-person"><b>' +
      esc(item.name) + '</b><span class="stage6-membership-ending"><span class="vh">' + t('masked') +
      ' </span><span class="num">••••' + esc(item.memberNo.slice(-4)) +
      '</span></span></span><span class="stage6-case-ref num" data-queue-reference>' + esc(item.ref) + '</span></div>';
  }
  function list(items, isSearch, source) {
    if (!items.length) return '<p role="status">' + t(isSearch ? 'noMatch' : 'noCases') + '</p>';
    const titles = isSearch ? ['member', 'case'] : ['case', 'owns', 'currentStatus', 'next', 'check'];
    return '<div class="stage6-table' + (isSearch ? ' stage6-search-results' : ' stage6-queue-list') +
      '" data-reflow-table><table class="q"><caption class="vh">' + t(isSearch ? 'results' : 'queue') +
      '</caption><thead><tr>' + titles.map(key => '<th scope="col">' + t(key) + '</th>').join('') + '</tr></thead><tbody>' +
      items.map(item => {
        const url = href(isSearch ? 'verify' : 'case', {
          ref: item.ref, origin: item.ref, filter: filter(), source, lookup: isSearch ? '1' : ''
        });
        const open = '<a id="row-' + esc(item.ref) + '" href="' + esc(url) + '"' +
          (isSearch ? '' : ' class="stage6-queue-title" data-queue-case-title') + '>' + t(isSearch ? 'verify' : item.title) + '</a>';
        let cells = [resultIdentity(item), open];
        if (!isSearch) {
          const state = '<span class="stage6-queue-phase" data-queue-state>' + t(item.status) + '</span>' +
            (item.due < today ? '<strong class="stage6-status">' + t('late') + '</strong>' : '') +
            (M.handoverPending(item.handover) ? '<span class="hint">' + t('pending') + '</span>' : '');
          cells = [open + resultIdentity(item), '<span data-queue-owner>' + esc(person(item.owner)) + '</span>',
            state, '<strong data-queue-next dir="auto">' + esc(item.next) + '</strong>', '<span data-queue-check>' + date(item.check) + '</span>'];
        }
        return '<tr data-case-row="' + esc(item.ref) + '">' + cells.map((cell, i) =>
          '<td class="stage6-col-' + titles[i] + '"><span class="stage6-cell-label" aria-hidden="true">' + t(titles[i]) +
          '</span>' + cell + '</td>').join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  function incoming() {
    return knownCases.filter(item => access(item).pendingHandover);
  }
  function queue(view) {
    const asked = lookup();
    const entries = queueItems(asked, view === 'queue');
    const incomingCases = view === 'queue' && !asked ? incoming() : [];
    const searchForm = '<form id="stage6-search" class="stage6-search" role="search">' + errorPanel() +
      '<label for="stage6-number">' + t('number') + '</label><p class="hint" id="stage6-scope">' + t(view === 'queue' ? 'queueScope' : 'scope') +
      '</p><div class="stage6-search-fields"><input class="input" id="stage6-number" name="number" type="search" autocomplete="off" spellcheck="false" required aria-describedby="stage6-scope" value="' +
      esc(asked) + '"><button type="submit" class="btn btn-pri btn-s">' + R.icon('search', 'i-s') + t('search') + '</button></div>' +
      (asked ? '<a class="stage6-clear" href="' + esc(href(view, { filter: filter() })) + '">' + t('clear') + '</a>' : '') + '</form>';
    const switches = view === 'queue' && !asked ? '<div class="btn-row stage6-filters">' + ['today', 'all'].map(key =>
      '<a class="btn btn-s" href="' + esc(href('queue', { filter: key })) + '"' + (filter() === key ? ' aria-current="true"' : '') + '>' + t(key) + '</a>').join('') + '</div>' : '';
    const incomingList = incomingCases.length ? '<section class="card flow"><h2>' + t('incoming') + '</h2><ul>' +
      incomingCases.map(item => '<li><a href="' + esc(caseHref('handover', item.ref)) + '">' + t('pending') + ' · ' + esc(item.ref) + '</a></li>').join('') +
      '</ul></section>' : '';
    return heading(view, '<p class="sub">' + esc(actor.name) + ' · ' + t('branch') + '</p>', searchForm) +
      '<div class="stage6-content' + (view === 'queue' ? ' stage6-queue-content' : '') + '">' + switches + incomingList +
      (view === 'find' && !asked ? '' : '<section class="stage6-section" aria-label="' + t(asked ? 'results' : 'queue') + '">' + list(entries, Boolean(asked), view) + '</section>') +
      '</div>';
  }
  function more() {
    return '<details id="stage6-more"><summary class="btn btn-s btn-quiet">' +
      '<span class="stage6-more-icon" aria-hidden="true"><span></span><span></span><span></span></span>' + t('more') + '</summary>' +
      '<div class="stage6-more-panel">' + languageControl() + (officeActor(actor) ? profileControl() : '') +
      button('grayscale', 'id="stage6-grayscale" aria-pressed="' + (document.documentElement.dataset.nocolor === '1') + '"') +
      '<a class="btn btn-s" href="' +
      esc(R.communicationHref('wp18.html')) + '">' + span('trialReadme') + '</a></div></details>';
  }
  function status(key, value) {
    return '<div data-stage6-fact="' + esc(key) + '"><dt>' + t(key) + '</dt><dd>' + value + '</dd></div>';
  }
  function caseHeading(key, item, includeMember) {
    const identity = '<p class="sub">' + t('reference') + ' · <strong class="num">' + esc(item.ref) + '</strong>' +
      (includeMember ? ' · ' + esc(item.name) + ' · <span class="num">••••' + esc(item.memberNo.slice(-4)) + '</span>' : '') + '</p>';
    return heading(key, identity);
  }
  function backLink() { return link(searchView() === 'find' ? 'backFind' : 'back', queueReturn()); }
  function nextCase(item) {
    if (!query.get('origin')) return '';
    const ordered = queueItems(lookup(), searchView() === 'queue');
    const index = ordered.findIndex(entry => entry.ref === item.ref);
    if (index === -1 || index === ordered.length - 1) return '<p class="hint" data-next-end>' + t('end') + '</p>';
    const next = ordered[index + 1];
    return link('nextCase', caseHref(lookup() ? 'verify' : 'case', next.ref));
  }
  function verification(item) {
    return caseHeading('verify', item, true) + '<div class="stage6-content"><p>' + t('verifyHint') + '</p>' +
      '<form id="stage6-verify" class="card flow" novalidate><div data-errsum></div><fieldset><legend>' + t('verify') + '</legend>' +
      ['callback', 'portal'].map(key => '<label class="choice"><input type="radio" name="method" value="' + key + '"><span>' + t(key) + '</span></label>').join('') +
      '</fieldset><div class="btn-row">' + submit('openCase') + backLink() + '</div></form></div>';
  }
  function report(key) { return '<div class="note note-ok" role="status" id="stage6-status" tabindex="-1">' + t(key) + '</div>'; }
  function caseScreen(item) {
    const writable = writeAccess(item);
    const handover = item.handover;
    const state = M.handoverPending(handover) ? 'pending' : handover?.declinedAt ? 'refused' : handover?.accepted ? 'accepted' : '';
    const documents = item.number === 142 ? '<section class="card flow"><h2>' + t('documents') + '</h2><p>' + t('stillOpen') + '</p>' +
      '<div id="staff-document-followups">' + (D.staffHtml(item.ref) || '<p>' + t('waitingDocument') + '</p>') + '</div></section>' : '';
    const actions = '<div class="btn-row">' + (writable && !M.handoverPending(handover) ? link('hand', caseHref('handover', item.ref), true) : '') +
      (state ? link('handover', caseHref('handover', item.ref)) : '') + backLink() + nextCase(item) + '</div>';
    return caseHeading('case', item, true) + '<div class="stage6-content">' + actions +
      (statusMessage ? report(statusMessage) : '') +
      (statusMessage !== 'reassigned' && handover?.accepted && handover.toId === actor.userId ? report('reassigned') : '') +
      '<section class="card flow"><h2>' + t(item.title) + '</h2><dl class="stage6-facts">' +
      status('currentStatus', t(item.status) + (item.due < today ? '<br><strong class="stage6-status">' + t('late') + '</strong>' : '')) +
      status('owns', esc(person(item.owner))) + status('next', esc(item.next)) + status('check', date(item.check)) +
      status('internal', date(item.due)) + (state ? status('handover', t(state)) : '') +
      (item.external ? status('external', date(item.external) + '<p>' + t('consequence') + '</p>') : '') +
      '</dl>' + (writable ? taskControls(item) : '') + '</section>' +
      documents + messages(item, writable) + '</div>';
  }
  function formerHandoverReceipt(item) {
    const handover = M.readHandover(item.ref, true);
    const accepted = [handover, ...(handover?.history ?? []).slice().reverse()].find(entry =>
      entry?.accepted && entry.fromId === actor.userId);
    if (!accepted) return heading('denied') + '<div class="stage6-content">' + backLink() + '</div>';
    return caseHeading('handover', item, false) + '<div class="stage6-content">' +
      '<section class="card flow" data-former-handover-receipt><h2>' + t('accepted') + '</h2><p>' + t('formerHandover') +
      '</p><dl class="stage6-facts">' + status('recipient', esc(accepted.to)) +
      status('handoverAcceptedAt', recordedAt(accepted.acceptedAt)) +
      '</dl></section>' + backLink() + '</div>';
  }
  function errorPanel() { return '<div class="stage6-error" role="alert" tabindex="-1" data-stage6-error hidden></div>'; }
  function field(key, name, type, value = '', required = false, language = '') {
    const attr = ' id="stage6-' + name + '" name="' + name + '"' + (required ? ' required' : '') +
      (language ? ' lang="' + esc(language) + '"' : '');
    return '<div class="field"><label for="stage6-' + name + '">' + t(key) + '</label>' +
      (type === 'textarea' ? '<textarea maxlength="1000" rows="4" dir="auto"' + attr + '>' + esc(value) + '</textarea>' :
      '<input type="' + type + '"' + (type === 'text' ? ' maxlength="240"' : '') + attr + ' value="' + esc(value) + '">') + '</div>';
  }
  function failControl() {
    return '<label class="choice choice-demo"><input type="checkbox" name="fail"' + (draft?.fail ? ' checked' : '') +
      '><span>' + t('failSim') + '</span></label>';
  }
  function taskControls(item) {
    if (mode !== 'task') return button('setTask', 'data-mode="task"');
    return '<form id="stage6-task" class="flow" novalidate>' + errorPanel() +
      field('next', 'next', 'text', draft?.next ?? item.next, true) + field('check', 'check', 'date', draft?.check ?? item.check, true) +
      failControl() + '<div class="btn-row">' + submit('saveTask') + button('cancel', 'data-mode=""') + '</div></form>';
  }
  function memberLanguage(memberId) {
    const preferred = localStorage.getItem('radha-shkup-member-locale:' + memberId);
    return ['sq', 'mk', 'en', 'sr'].includes(preferred) ? preferred : recipientLanguages[memberId] || 'en';
  }
  function messages(item, writable) {
    const prefix = R.caseMessages.prefix(item.dossier, item.ref);
    const result = R.caseMessages.readResult(prefix, []);
    const language = memberLanguage(item.dossier.memberId);
    const received = item.number === 142 && (D.staffReceived?.(item.ref).length || D.records('staff', item.ref).some(record => record.receipt));
    const template = received ? 'replyTemplate' : 'initialReply';
    const rows = result.messages.map(message => '<li><p lang="' + esc(message.lang || 'sq') + '" dir="auto">' +
      esc(message.text) + '</p><p class="hint">' + t(message.from === 'Ekipi i rastit' ? 'team' : 'member') + ' · ' + recordedAt(message.at) + '</p></li>');
    const content = result.unavailable ? '<p role="alert">' + t('caseRead') + '</p>' :
      rows.length ? '<ul class="stack-s">' + rows.join('') + '</ul>' : '<p>' + t('noMessages') + '</p>';
    const compose = mode !== 'message' ? button('write', 'data-mode="message"') :
      '<form id="stage6-message" class="flow" novalidate>' + errorPanel() + '<p>' + t('messageHint') + ' · <b lang="' + language +
      '">' + esc(text('localeNames', language)) + '</b></p>' + field('message', 'message', 'textarea', draft?.message ?? text(template, language), true, language) +
      failControl() + '<div class="btn-row">' + submit('sendMessage') + button('cancel', 'data-mode=""') + '</div></form>';
    return '<section class="card flow"><h2>' + t('messages') + '</h2>' + content + (writable ? compose : '') + '</section>';
  }
  function handoffFields(item, handover) {
    return '<dl class="stage6-facts">' + status('currentStatus', t(item.status)) + status('owns', esc(person(item.owner))) +
      status('handover', t(handover.accepted ? 'accepted' : handover.declinedAt ? 'refused' : 'pending')) + status('why', '<span dir="auto">' + esc(handover.why) + '</span>') + status('next', '<span dir="auto">' + esc(handover.next) + '</span>') +
      status('actionDeadline', date(item.due)) + status('check', date(handover.check)) + '</dl>';
  }
  function receiver(item) {
    const handover = item.handover;
    const note = handover.notice && ['sq', 'mk', 'en'].includes(handover.notice.language) ?
      '<p data-recipient-language="' + handover.notice.language + '" lang="' + handover.notice.language + '">' + esc(handover.notice.text) + '</p>' : '';
    const refusal = mode === 'refuse' ?
      field('refuseReason', 'reason', 'textarea', draft?.reason || '', true) +
        '<div class="btn-row">' + submit('confirmRefusal') + button('cancel', 'data-mode=""') + '</div>' :
      '<div class="btn-row">' + submit('accept', false) + button('refuse', 'data-mode="refuse"') + '</div>';
    return caseHeading('handover', item, false) + '<div class="stage6-content"><section class="card flow">' + note +
      '<p><strong>' + t('from') + '</strong> · ' + esc(handover.from) + '</p>' + handoffFields(item, handover) +
      '<form id="stage6-decision" class="flow" novalidate>' + errorPanel() + failControl() + refusal + '</form></section>' + backLink() + '</div>';
  }
  function sender(item) {
    const old = item.handover;
    const candidates = M.handoverRecipients(item.dossier, item.owner, actor.userId);
    const outcome = old?.accepted || old?.declinedAt || M.handoverPending(old) ?
      '<section class="card flow">' + handoffFields(item, old) + '<p>' + t(old.declinedAt ? 'refusedOwner' : old.accepted ? 'accepted' : 'currentOwner') +
        '</p>' + (old.declineReason ? '<p dir="auto">' + esc(old.declineReason) + '</p>' : '') + '</section>' : '';
    const draftValues = draft || {};
    const review = mode === 'review' && transfer;
    const form = !writeAccess(item) || M.handoverPending(old) ? '' : !candidates.length ? '<p>' + t('noRecipient') + '</p>' : review ?
      '<form id="stage6-send" class="card flow" novalidate><h2>' + t('reviewTransfer') + '</h2>' + errorPanel() +
      '<p data-handoff-review><strong class="num">' + esc(item.ref) + '</strong> · ' + esc(item.name) + ' · ' + esc(transfer.to) + '</p>' +
      handoffFields(item, transfer) + '<p>' + t('currentOwner') + '</p><p>' + t('notification') + ' · <span lang="' +
      R.F.LANG[transfer.notice.language] + '">' + esc(transfer.notice.text) + '</span></p>' + failControl() +
      '<div class="btn-row">' + submit('send') + button('edit', 'data-mode="edit"') + '</div></form>' :
      '<form id="stage6-handover" class="card flow" novalidate><h2>' + t('hand') + '</h2>' + errorPanel() +
      '<div class="field"><label for="stage6-recipient">' + t('recipient') + '</label><select id="stage6-recipient" name="recipient" required>' +
      '<option value="">' + t('chooseRecipient') + '</option>' + candidates.map(profile => '<option value="' + esc(profile.userId) + '"' +
      (draftValues.recipient === profile.userId ? ' selected' : '') + '>' + esc(profile.name) + '</option>').join('') + '</select></div>' +
      field('why', 'reason', 'textarea', draftValues.reason || '', true) + field('next', 'next', 'text', draftValues.next ?? item.next, true) +
      field('check', 'check', 'date', draftValues.check ?? item.check, false) + '<p>' + t('currentOwner') + '</p>' +
      '<div class="btn-row">' + submit('reviewTransfer') + '</div></form>';
    return caseHeading('handover', item, true) + '<div class="stage6-content">' + (statusMessage ? report(statusMessage) : '') +
      outcome + form + '<div class="btn-row">' + link('case', caseHref('case', item.ref)) + backLink() + '</div></div>';
  }
  function signature(items) {
    return JSON.stringify(items.map(item => [item.ref, item.owner, item.handover, item.check, item.canonicalNext]));
  }
  function shiftItems() {
    return knownCases.filter(withinBranch).map(readWork);
  }
  function shiftProblems(items) {
    return { pending: items.filter(item => M.handoverPending(item.handover)), missing: items.some(item => !item.owner || !item.next || !validDate(item.check)) };
  }
  function shiftKey() { return namespace + 'shift:' + actor.branchId + ':' + today; }
  function shift() {
    const items = shiftItems();
    const { pending, missing } = shiftProblems(items);
    const sig = signature(items);
    const saved = JSON.parse(localStorage.getItem(shiftKey()) || 'null');
    const prior = saved?.signature === sig;
    const records = items.map(item => '<li><strong class="num">' + esc(item.ref) + '</strong> · ' + esc(person(item.owner)) +
      ' · ' + esc(item.next) + ' · ' + date(item.check) + (item.handover?.accepted ? ' · ' + t('accepted') : '') + '</li>').join('');
    return heading('shift') + '<div class="stage6-content"><section class="card flow"><h2>' + t('all') + '</h2><ul>' + records + '</ul>' +
      (pending.length ? '<div class="note note-warn" role="status"><h3>' + t('closeBlocked') + '</h3><ul>' +
        pending.map(item => '<li><span class="num">' + esc(item.ref) + '</span> · ' + esc(item.handover.to) + '</li>').join('') + '</ul></div>' : '') +
      (missing ? '<p role="status">' + t('closeMissing') + '</p>' : '') +
      (prior ? report('closed') + '<p>' + recordedAt(saved.at) + '</p>' : pending.length || missing ? '' :
        '<form id="stage6-close" class="flow" novalidate>' + errorPanel() + '<label class="choice"><input type="checkbox" name="checked" required><span>' +
        t('closeCheck') + '</span></label>' + failControl() + submit('close') + '</form>') + '</section></div>';
  }
  function readError() {
    return '<div class="stage6-content"><p role="alert">' + t('caseRead') + '</p>' + button('retry', 'data-stage6-retry') + '</div>';
  }
  function service(view) {
    const green = R.communicationHref('green-card-shkup.html?role=staff');
    const catalogue = R.communicationHref('rishikimi-stage6.html');
    const actions = view === 'intake' && staffActor(actor) ? link('intakeGreen', green, true) : '';
    return heading(view) + '<div class="stage6-content"><section class="card flow"><p>' +
      t(view === 'intake' ? 'intakeHelp' : 'supportHelp') + '</p><div class="btn-row">' + actions +
      (staffActor(actor) ? link('find', href('find'), !actions) : link('shift', href('shift'), true)) +
      link('pilot', catalogue) + '</div></section></div>';
  }
  function route(view, item) {
    if (!officeActor(actor)) return heading('deniedOffice') + '<div class="stage6-content"><section class="card flow"><p>' +
      t('synthetic') + '</p>' + profileControl() + '</section></div>';
    if (navigator.onLine === false || failRead) return heading(view) + readError();
    if (view === 'shift') return actor.role === 'branch_manager' ? shift() : heading('shift') + '<p class="stage6-content">' + t('deniedShift') + '</p>';
    if (view === 'queue' || view === 'find') return staffActor(actor) ? queue(view) : shift();
    if (view === 'intake' || view === 'support') return service(view);
    if (!item || !withinBranch(item)) return heading('denied') + '<div class="stage6-content">' + backLink() + '</div>';
    const allowed = access(item);
    if (allowed.pendingHandover && view !== 'verify') return receiver(readWork(item));
    if (!allowed.allowed) {
      const prior = M.readHandover(item.ref, true);
      if (view === 'handover' && prior?.declinedAt && prior.toId === actor.userId) {
        return caseHeading('handover', item, false) + '<div class="stage6-content">' + report('refused') + '<p>' + t('refusedOwner') + '</p>' + backLink() + '</div>';
      }
      return heading('denied') + '<div class="stage6-content">' + backLink() + '</div>';
    }
    if (query.get('lookup')) {
      const wanted = lookup();
      if (!fullAccess(item) || !wanted || normalize(item.memberNo) !== wanted) return heading('denied');
      if (view === 'verify' || sessionStorage.getItem(verificationKey(item.ref)) !== wanted) return verification(item);
    } else if (view === 'verify') {
      return heading('denied') + '<div class="stage6-content">' + backLink() + '</div>';
    }
    if (allowed.formerAssignee) return formerHandoverReceipt(item);
    if (view === 'handover') return sender(readWork(item));
    return caseScreen(readWork(item));
  }
  function render(focus = false) {
    const moreWasOpen = main.querySelector('#stage6-more')?.open;
    M.syncProfile();
    actor = M.getCtx();
    locale = R.communicationLocale();
    const view = activeView();
    navigation(view);
    try { main.innerHTML = route(view, knownCases.find(item => item.ref === refOf())); }
    catch (_) { main.innerHTML = heading(view) + readError(); }
    if (moreWasOpen && !focus) main.querySelector('#stage6-more').open = true;
    document.documentElement.lang = R.F.LANG[locale];
    R.title(text(view) + ' · Interdomestik', false);
    R.hydrate(main);
    const from = query.get('return');
    const itemLink = from && !focus && document.getElementById('row-' + from);
    if (itemLink) requestAnimationFrame(() => { itemLink.focus(); itemLink.scrollIntoView({ block: 'nearest' }); });
    else if (focus) (document.getElementById('stage6-status') || document.getElementById('title'))?.focus();
  }
  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(value + 'T12:00:00Z');
    return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
  }
  function formData(form) { return Object.fromEntries(new FormData(form)); }
  function issue(form, key) {
    const panel = form.querySelector('[data-stage6-error], [data-errsum]');
    panel.tabIndex = -1;
    panel.textContent = text(key);
    panel.hidden = false;
    panel.setAttribute('role', 'alert');
    panel.focus();
  }
  function validate(form) {
    const invalid = [...form.querySelectorAll('[required]')].filter(el => !String(el.value).trim() || !el.checkValidity());
    form.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
    if (!invalid.length) return true;
    invalid.forEach(el => el.setAttribute('aria-invalid', 'true'));
    issue(form, 'invalid');
    return false;
  }
  function snapshot(form) {
    if (!form || !form.matches('#stage6-task, #stage6-message, #stage6-decision, #stage6-handover')) return;
    draft = formData(form);
  }
  function commit(key, value) {
    const payload = JSON.stringify(value);
    localStorage.setItem(key, payload);
    if (localStorage.getItem(key) !== payload) throw Error('Unconfirmed write.');
  }
  function returnToCase(result, item) {
    dirty = false;
    if (activeView() !== 'case') {
      const url = new URL(caseHref('case', item.ref), location.href);
      history.replaceState({ stage6Result: result }, '', url.href);
      query.set('view', 'case');
    }
    statusMessage = result;
    transfer = mode = draft = null;
    render(true);
  }
  async function mutate(form, item, action, result) {
    if (busy) return;
    const data = formData(form);
    const role = actor.key;
    busy = true;
    form.setAttribute('aria-busy', 'true');
    const buttons = [...form.querySelectorAll('button')];
    buttons.forEach(button => { button.disabled = true; });
    function perform() {
      M.syncProfile();
      if (M.getCtx().key !== role) throw Error('Changed profile.');
      if (navigator.onLine === false) throw Error('Offline.');
      if (data.fail) {
        form.elements.namedItem('fail').checked = false;
        if (draft) delete draft.fail;
        throw Error('Simulated failure.');
      }
      // A continuation may be queued behind a write from another synthetic session.
      action(data);
    }
    try {
      if (item) await M.withHandoverLock(item.ref, perform);
      else if (navigator.locks?.request) await navigator.locks.request(shiftKey(), perform);
      else perform();
      busy = dirty = false;
      if (result && item) returnToCase(result, item);
      else if (result) { statusMessage = result; render(true); }
      else { transfer = mode = draft = null; render(true); }
    } catch (error) {
      const failure = error.message === 'Changed state.' ? 'conflict' : 'failed';
      issue(form, error.message === 'Simulated failure.' ? 'failedSimulation' : failure);
    } finally {
      busy = false;
      form.removeAttribute('aria-busy');
      buttons.forEach(button => { button.disabled = false; });
    }
  }
  function authorized(item) { if (!writeAccess(item)) throw Error('Changed state.'); }
  main.addEventListener('input', event => {
    const form = event.target.closest('form');
    if (form?.matches('#stage6-handover, #stage6-task, #stage6-message, #stage6-decision')) {
      dirty = true;
      snapshot(form);
    }
  });
  main.addEventListener('submit', event => {
    const form = event.target;
    const data = formData(form);
    const raw = knownCases.find(item => item.ref === refOf());
    event.preventDefault();
    if (busy) return;
    if (form.id === 'stage6-profile') {
      if (!demoProfiles.includes(document.getElementById('stage6-actor').value)) return;
      if (dirty && !confirm(text('unsaved'))) return;
      const chosen = M.setProfile(document.getElementById('stage6-actor').value);
      dirty = false;
      location.href = href(chosen.role === 'branch_manager' ? 'shift' : 'queue');
    } else if (form.id === 'stage6-search') {
      if (!validate(form)) return;
      Object.keys(sessionStorage).filter(key => key.startsWith(searchKey() + ':verified:')).forEach(key => sessionStorage.removeItem(key));
      sessionStorage.setItem(searchKey(), normalize(data.number));
      query.set('lookup', '1');
      query.delete('return');
      history.replaceState(history.state, '', location.pathname + '?' + query);
      render();
      document.querySelector('#stage6-number')?.focus();
    } else if (form.id === 'stage6-verify') {
      if (!['callback', 'portal'].includes(data.method)) { issue(form, 'chooseVerify'); return; }
      if (raw && fullAccess(raw) && lookup() === normalize(raw.memberNo)) {
        sessionStorage.setItem(verificationKey(raw.ref), lookup());
        location.href = caseHref('case', raw.ref);
      }
    } else if (form.id === 'stage6-handover' && raw && validate(form)) {
      const item = readWork(raw);
      if (!writeAccess(item)) { issue(form, 'conflict'); return; }
      const recipient = M.handoverRecipients(item.dossier, item.owner, actor.userId).find(person => person.userId === data.recipient);
      if (!recipient || (data.check && !validDate(data.check))) { issue(form, 'invalid'); return; }
      const language = recipientLanguages[recipient.userId] || 'en';
      intake = item.handover;
      transfer = { from: actor.name, fromId: actor.userId, to: recipient.name, toId: recipient.userId,
        why: data.reason.trim(), next: data.next.trim(), check: data.check, ownerNext: item.next, accepted: false,
        notice: { language, text: text('handoffNotice', language) }, history: intake ? [...intake.history || [], { ...intake, history: undefined }] : [] };
      draft = data;
      mode = 'review';
      dirty = true;
      render();
      document.querySelector('[data-handoff-review]')?.closest('form').querySelector('h2')?.setAttribute('tabindex', '-1');
      document.querySelector('[data-handoff-review]')?.closest('form').querySelector('h2')?.focus();
    } else if (form.id === 'stage6-send' && raw && mode === 'review' && transfer) {
      mutate(form, raw, () => {
        const item = readWork(raw);
        authorized(item);
        if (JSON.stringify(item.handover) !== JSON.stringify(intake)) throw Error('Changed state.');
        M.writeHandover(item.ref, intake, { ...transfer, sentAt: new Date().toISOString() });
      });
    } else if (form.id === 'stage6-decision' && raw && validate(form)) {
      const prior = readWork(raw).handover;
      const refuse = mode === 'refuse';
      mutate(form, raw, () => {
        if (!access(raw).pendingHandover) throw Error('Changed state.');
        const at = new Date().toISOString();
        M.writeHandover(raw.ref, prior, refuse ? { declinedAt: at, declineReason: data.reason.trim() } : { accepted: true, acceptedAt: at });
      }, refuse ? '' : 'reassigned');
    } else if (form.id === 'stage6-task' && raw && validate(form)) {
      mutate(form, raw, () => {
        authorized(raw);
        const { assignmentVersion } = readWork(raw);
        commit(namespace + 'task:' + raw.ref, { next: data.next.trim(), check: data.check, assignmentVersion });
      }, 'taskSaved');
    } else if (form.id === 'stage6-message' && raw && validate(form)) {
      mutate(form, raw, () => {
        authorized(raw);
        const dossier = M.findDossier(raw.ref);
        const prefix = R.caseMessages.prefix(dossier, raw.ref);
        messageAttempt = R.caseMessages.prepare(messageAttempt, 'Ekipi i rastit', data.message.trim());
        R.caseMessages.save(prefix, [], { ...messageAttempt, lang: memberLanguage(dossier.memberId) });
        messageAttempt = null;
      }, 'messageSaved');
    } else if (form.id === 'stage6-close' && validate(form)) {
      mutate(form, null, () => {
        if (!officeActor(actor) || actor.role !== 'branch_manager') throw Error('Changed state.');
        const entries = shiftItems();
        const problems = shiftProblems(entries);
        if (problems.missing || problems.pending.length) throw Error('Changed state.');
        const key = shiftKey();
        const snapshot = signature(entries);
        const previous = JSON.parse(localStorage.getItem(key) || 'null');
        if (previous?.signature !== snapshot) commit(key, { at: new Date().toISOString(), signature: snapshot });
      }, 'closed');
    }
  });
  main.addEventListener('change', event => {
    if (event.target.id !== 'stage6-language') return;
    if (busy) { event.target.value = locale; return; }
    snapshot(main.querySelector('form:has([name="next"]), #stage6-message, #stage6-decision'));
    const shared = document.getElementById('proto-locale');
    if (shared?.querySelector('option[value="' + event.target.value + '"]')) {
      shared.value = event.target.value;
      shared.dispatchEvent(new Event('change'));
    } else {
      const url = new URL(location.href);
      url.searchParams.set('loc', event.target.value);
      location.href = url.href;
    }
  });
  document.addEventListener('radha:communication-locale', () => {
    query.set('loc', R.locale);
    render();
    document.getElementById('stage6-language')?.focus();
  });
  main.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (button?.id === 'stage6-grayscale') {
      document.getElementById('proto-nocolor')?.click();
      document.documentElement.lang = R.F.LANG[locale];
      button.setAttribute('aria-pressed', String(document.documentElement.dataset.nocolor === '1'));
      return;
    }
    if (button?.hasAttribute('data-mode')) {
      if (!button.dataset.mode && dirty && !confirm(text('unsaved'))) return;
      mode = button.dataset.mode;
      if (!mode) { draft = null; dirty = false; }
      render();
      if (mode) (main.querySelector('form:has([name="reason"]) textarea, #stage6-next, #stage6-message textarea'))?.focus();
      else main.querySelector('[data-mode="task"], [data-mode="message"]')?.focus();
    }
    if (button?.hasAttribute('data-stage6-retry')) {
      failRead = false;
      query.delete('read');
      history.replaceState(history.state, '', location.pathname + '?' + query);
      render(true);
    }
    if (button?.hasAttribute('data-staff-followup-download')) {
      try { await D.downloadFile(refOf(), button.dataset.staffFollowupDownload); }
      catch (_) { button.closest('li')?.querySelector('[data-staff-followup-error]')?.replaceChildren(text('caseRead')); }
    }
  });
  document.addEventListener('click', event => {
    if (event.defaultPrevented || !event.target.closest('a[href]')) return;
    if (busy) { event.preventDefault(); return; }
    if (!dirty) return;
    if (!confirm(text('unsaved'))) event.preventDefault();
    else dirty = false;
  });
  window.addEventListener('beforeunload', event => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || busy) return;
    const morePanel = event.target.closest('#stage6-more[open]');
    if (morePanel) {
      morePanel.open = false;
      morePanel.querySelector('summary').focus();
    } else if (['verify', 'case', 'handover'].includes(activeView())) {
      if (dirty && !confirm(text('unsaved'))) return;
      dirty = false;
      location.href = queueReturn();
    }
  });
  window.addEventListener('storage', event => {
    if (busy || dirty) return;
    const ref = refOf();
    if (M.handoverChanged(event, ref || undefined) || (ref && D.changesStaffCase(event, ref)) ||
      event.key?.startsWith(namespace)) render();
  });
  window.addEventListener('offline', () => { if (!busy && !dirty) render(); });
  window.addEventListener('pageshow', event => { if (event.persisted && !dirty) render(); });
  render();
})();
