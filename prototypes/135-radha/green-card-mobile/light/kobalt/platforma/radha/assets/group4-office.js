/* Role-specific continuation of the synthetic Skopje office journey. */
(function () {
  'use strict';

  const trial = window.GreenCardTrial;
  const { esc, F } = window.Radha;
  const copy = window.Group4OfficeCopy;
  const query = new URLSearchParams(location.search);
  const roles = ['staff', 'manager', 'admin'];
  const languages = { sq: 'Shqip', mk: 'Македонски', en: 'English', sr: 'Srpski' };
  const locales = Object.keys(languages);
  const requestedRole = query.get('role') ?? 'staff';
  const role = query.getAll('role').length <= 1 && roles.includes(requestedRole) ? requestedRole : '';
  const ref = query.getAll('ref').length > 1 ? '' : query.get('ref') ?? trial.caseRef;
  let locale = !query.has('loc') ? 'sq' : locales.includes(query.get('loc')) ? query.get('loc') : 'en';
  let pendingAuthority = null;
  let pendingWrite = false;
  let previousTrigger;

  const header = document.getElementById('g4-header');
  const navigation = document.getElementById('g4-navigation');
  const main = document.getElementById('g4-main');
  const content = document.getElementById('g4-content');
  const feedback = document.getElementById('g4-feedback');
  const dialog = document.getElementById('g4-dialog');

  const t = key => copy[key][locales.indexOf(locale)] || copy[key][2];
  const badge = wp => '<span class="gc-simulated">' + t('simulated') + ' · WP-' + wp + '</span>';
  const url = (page, params = {}, anchor = '') => page + '?' + new URLSearchParams({ ...params, loc: locale }) + anchor;
  const home = (actor, anchor = '') => url('zyra-role-shkup.html', { role: actor }, anchor);
  const green = (actor, caseRef = '', anchor = '') =>
    url('green-card-shkup.html', caseRef ? { role: actor, ref: caseRef } : { role: actor }, anchor);
  const queue = urlForOffice('queue', 'drita');
  const shift = urlForOffice('shift', 'ljubica');
  const link = (href, label, classes = 'btn') => '<a class="' + classes + '" href="' + esc(href) + '">' + t(label) + '</a>';
  const text = value => esc(value ?? '');
  const valueDate = date => date ? text(F.date(date, locale)) : t('noDate');
  const stamp = date => date ? text(F.dateTime(date, locale)) : '–';
  const facts = rows => '<dl class="g4-facts">' + rows.map(([label, value]) =>
    '<div><dt>' + t(label) + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>';
  const card = (label, body, attrs = '') => '<section class="card flow" ' + attrs + '><h2>' + t(label) + '</h2>' + body + '</section>';
  const heading = (label, wp) => '<header class="gc-head"><h1>' + t(label) + '</h1>' + badge(wp) + '</header>';

  function urlForOffice(view, profile) {
    return () => url('zyra-shkup.html', { view, profile });
  }

  function announce(key, isError = false) {
    feedback.textContent = t(key);
    feedback.setAttribute('role', isError ? 'alert' : 'status');
    feedback.hidden = false;
    feedback.focus();
  }

  function renderHeader(open = false) {
    document.documentElement.lang = F.LANG[locale];
    document.title = t(role || 'title') + ' · Interdomestik';
    header.innerHTML = '<a class="g4-skip btn" href="#g4-main">' + t('skip') + '</a>' +
      '<div class="gc-bar-inner"><a class="gc-bar-brand" href="' + esc(home(role || 'staff')) +
      '"><strong>' + t('brand') + '</strong><span>' + (role ? t(role) + ' · ' + text(trial.actors[role]) : t('title')) +
      '</span></a><details id="gc-more"' + (open ? ' open' : '') +
      '><summary class="btn btn-s"><span class="stage6-more-icon" aria-hidden="true"><span></span><span></span><span></span></span> ' + t('more') +
      '</summary><div class="gc-options flow"><div class="field"><label for="g4-language">' + t('language') +
      '</label><select class="input" id="g4-language">' +
      Object.entries(languages).map(([code, label]) =>
        '<option value="' + code + '" lang="' + F.LANG[code] + '"' + (code === locale ? ' selected' : '') + '>' + label + '</option>').join('') +
      '</select></div><nav aria-label="' + t('profiles') + '">' + roles.map(actor =>
        '<a href="' + esc(home(actor)) + '" data-g4-role="' + actor + '"' +
        (actor === role ? ' aria-current="true"' : '') + '>' + t(actor) + '</a>').join('') + '</nav></div></details></div>';
  }

  function renderNavigation() {
    const links = [[home(role || 'staff', '#overview'), 'overview']];
    if (role === 'staff') links.push([queue(), 'queue']);
    if (role === 'manager') links.push([shift(), 'shift']);
    if (role === 'admin') links.push([home('admin', '#authority'), 'authorityTab']);
    const onAuthority = role === 'admin' && location.hash === '#authority' && ref === trial.caseRef;
    navigation.setAttribute('aria-label', t('menu'));
    navigation.innerHTML = links.map(([href, label], index) => '<a href="' + esc(href) + '"' +
      (index === Number(onAuthority) ? ' aria-current="page"' : '') + '><span class="tab-label">' + t(label) + '</span></a>').join('');
  }

  function staffView(state) {
    const head = heading('staffTitle', '11/18');
    if (!state.isAssigned) return head + card('queue', '<p>' + t('notAssigned') + '</p>' + link(green('staff'), 'gcQueue'));
    const phases = {
      'awaiting-document': 'waitDocuments', 'waiting-reply': 'waitReply', 'follow-up': 'replyReceived', closed: 'complete'
    };
    return head + card('overview', facts([
      ['caseRef', text(state.caseRef)],
      ['owner', text(state.assignment.name)],
      ['status', t(phases[state.phase] || 'received') + (state.isOverdue ? ' · ' + t('overdue') : '')],
      ['nextDate', valueDate(state.nextFollowup)],
      ['docCount', text(state.documents.length)],
      ['messageCount', text(state.messages.filter(message => message.from === 'member').length)]
    ]) + '<div class="btn-row">' + link(green('staff', ref), 'gcCase', 'btn btn-pri') +
      link(green('staff', ref, '#gc-staff-documents'), 'documents') +
      link(green('staff', ref, '#gc-staff-messages'), 'messages') + '</div>', 'id="g4-staff-case"');
  }

  function managerView(state) {
    const summary = state.counts.length
      ? '<table><thead><tr><th scope="col">' + t('date') + '</th><th scope="col">' + t('count') +
        '</th></tr></thead><tbody>' + state.counts.map(({ date, count }) =>
          '<tr><td>' + valueDate(date) + '</td><td>' + text(count) + '</td></tr>').join('') + '</tbody></table>'
      : '<p>' + t('noEntries') + '</p>';
    return heading('managerTitle', '12/18') + card('registerTitle',
      facts([['total', text(state.total)]]) + summary, 'id="g4-manager-register"') +
      '<div class="btn-row">' + link(shift(), 'management', 'btn btn-pri') + '</div>';
  }

  function adminOverview(state) {
    return heading('adminTitle', '12/18') + card('overview', facts([
      ['caseRef', text(state.caseRef)], ['total', text(state.register.length)]
    ]) + '<div class="btn-row">' + link(home('admin', '#authority'), 'openAdmin', 'btn btn-pri') + '</div>');
  }

  function adminAuthority(state) {
    const authority = state.authority;
    const details = authority ? facts([
      ['caseRef', text(state.caseRef)], ['status', t(authority.revokedAt ? 'revoked' : authority.valid ? 'current' : 'invalid')],
      ['lastRecorded', stamp(authority.at)], ['recordedBy', text(authority.actor)], ['expires', valueDate(authority.expires)],
      ...(authority.revokedAt ? [['revokedAt', stamp(authority.revokedAt)], ['revokedBy', text(authority.revokedBy)]] : [])
    ]) : '<p>' + t('none') + '</p>';
    const revoke = authority && state.canWrite && !authority.revokedAt
      ? '<button class="btn" type="button" id="g4-revoke">' + t('revoke') + '</button>' : '';
    return heading('adminTitle', '12/18') + card('record', details + '<div class="btn-row">' + revoke +
      link(green('admin', ref), 'openRegister') + '</div>', 'id="g4-authority-record"');
  }

  function read() {
    if (!role || ref !== trial.caseRef) return { access: false };
    return trial.read(role, ref);
  }

  function render() {
    try {
      const state = read();
      if (!state.access) {
        content.innerHTML = '<h1>' + t('title') + '</h1><p role="status">' + t('denied') + '</p>';
      } else if (role === 'staff') {
        content.innerHTML = staffView(state);
      } else if (role === 'manager') {
        content.innerHTML = managerView(state);
      } else {
        content.innerHTML = location.hash === '#authority' ? adminAuthority(state) : adminOverview(state);
      }
      main.dataset.g4Ready = 'true';
    } catch (_) {
      content.innerHTML = '<h1>' + t('title') + '</h1><p role="alert">' + t('readError') +
        '</p><button type="button" class="btn" id="g4-retry">' + t('retry') + '</button>';
    }
    renderNavigation();
  }

  function openRevocation() {
    try {
      const state = read();
      if (role !== 'admin' || !state.canWrite || !state.authority || state.authority.revokedAt) {
        render();
        announce('changed', true);
        return;
      }
      pendingAuthority = state.authority.id;
      previousTrigger = document.activeElement;
      dialog.innerHTML = '<form id="g4-confirm" class="flow"><h2 id="g4-dialog-title">' + t('revokeTitle') +
        '</h2>' + facts([['caseRef', text(ref)], ['lastRecorded', stamp(state.authority.at)]]) +
        '<p>' + t('revokeEffect') + '</p><div class="btn-row"><button type="button" id="g4-cancel" autofocus class="btn">' +
        t('cancel') + '</button><button type="submit" class="btn btn-pri">' + t('confirm') + '</button></div></form>';
      dialog.showModal();
    } catch (_) {
      announce('readError', true);
    }
  }

  async function revoke(event) {
    event.preventDefault();
    if (pendingWrite || !pendingAuthority) return;
    pendingWrite = true;
    dialog.querySelector('[type="submit"]').disabled = true;
    const expectedAuthorityId = pendingAuthority;
    let result = 'success';
    try {
      const before = read();
      if (role !== 'admin' || !before.canWrite || before.authority?.id !== expectedAuthorityId || before.authority.revokedAt) {
        result = 'changed';
      } else {
        await trial.run(role, ref, 'revoke', { expectedAuthorityId });
        const after = read();
        if (after.authority?.id !== expectedAuthorityId || !after.authority.revokedAt) result = 'changed';
      }
    } catch (error) {
      result = ['order', 'authorityChanged'].includes(error.code) ? 'changed' : 'saveError';
    } finally {
      pendingWrite = false;
      dialog.close();
      render();
      announce(result, result !== 'success');
    }
  }

  header.addEventListener('change', event => {
    if (event.target.id !== 'g4-language') return;
    locale = event.target.value;
    query.set('loc', locale);
    history.replaceState(history.state, '', location.pathname + '?' + query + location.hash);
    feedback.hidden = true;
    renderHeader(true);
    render();
    document.getElementById('g4-language').focus();
  });

  header.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const more = event.target.closest('#gc-more[open]');
    if (!more) return;
    more.open = false;
    more.querySelector('summary').focus();
  });

  content.addEventListener('click', event => {
    if (event.target.closest('#g4-revoke')) openRevocation();
    if (event.target.closest('#g4-retry')) render();
  });
  dialog.addEventListener('click', event => {
    if (event.target.closest('#g4-cancel') && !pendingWrite) dialog.close();
  });
  dialog.addEventListener('cancel', event => {
    if (pendingWrite) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    pendingAuthority = null;
    if (previousTrigger?.isConnected) previousTrigger.focus();
  });
  dialog.addEventListener('submit', revoke);

  window.addEventListener('hashchange', () => {
    if (location.hash === '#g4-main') return;
    feedback.hidden = true;
    render();
    main.focus();
  });
  window.addEventListener('storage', event => {
    if (event.key === trial.KEY && !dialog.open) render();
  });

  renderHeader();
  render();
})();
