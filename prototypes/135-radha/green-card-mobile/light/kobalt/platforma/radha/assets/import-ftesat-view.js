(function () {
  'use strict';

  const office = window.RadhaImportTrial;
  const format = window.RadhaFormat;
  const review = window.RadhaImportReview;
  const roles = ['admin', 'owner', 'staff'];
  const languages = ['sq', 'mk', 'en', 'sr'];
  const copy = {
    title: ['Importi dhe ftesat', 'Увоз и покани', 'Import and invitations'],
    office: ['Zyra e Shkupit', 'Канцеларијата во Скопје', 'Skopje office'],
    simulator: ['Rolet e provës', 'Пробни улоги', 'Simulation roles'],
    language: ['Gjuha', 'Јазик', 'Language'],
    admin: ['Administratori i entitetit', 'Администратор на субјектот', 'Entity administrator'],
    owner: ['Pronari', 'Сопственик', 'Owner'],
    staff: ['Stafi i zyrës', 'Канцелариски персонал', 'Office staff'],
    actor: ['Radha: {who}', 'На ред: {who}', 'Next: {who}'],
    wait: ['Për të vazhduar provën, zgjidhni rolin që e ka radhën.', 'За да продолжите со пробата, изберете ја улогата што е на ред.', 'To continue the simulation, select the role whose turn it is.'],
    approvedSheet: ['Lista e miratuar', 'Одобрен список', 'Approved list'],
    scope: [
      'Lista ka të dhëna sintetike. Nga lista e miratuar, prova ndjek vetëm ftesën e anëtares së shënuar më poshtë.',
      'Списокот е со примерни податоци. Од одобрениот список, пробата ја следи само поканата на членката наведена подолу.',
      'The list uses synthetic data. From the approved list, this rehearsal follows only the invitation for the member shown below.', 
    ],
    list: ['Lista', 'Список', 'List'],
    revision: ['Revizioni', 'Ревизија', 'Revision'],
    fingerprint: ['Gjurmë SHA-256', 'SHA-256 отпечаток', 'SHA-256 fingerprint'],
    eligible: ['Të pranueshëm', 'Подобни', 'Eligible'],
    sample: ['Anëtarja e provës', 'Пробна членка', 'Sample member'],
    member: ['Anëtarja', 'Членка', 'Member'],
    number: ['Numri i anëtarësisë', 'Број на членство', 'Membership number'],
    validUntil: ['Vlen deri më', 'Важи до', 'Valid until'],
    paymentRef: ['Referenca e pagesës së verifikuar', 'Референца за проверено плаќање', 'Verified payment reference'],
    caseRef: ['Dosja e provës', 'Пробен предмет', 'Sample case'],
    email: ['Emaili i provës', 'Пробна е-пошта', 'Sample email'],
    commit: ['Regjistro importin e simuluar', 'Запиши го симулираниот увоз', 'Commit the simulated import'],
    commitDetail: ['Importi përdor rishikimin dhe rreshtat që miratoi administratori.', 'Увозот ја користи ревизијата и редовите што ги одобрил администраторот.', 'The import uses the revision and rows approved by the administrator.'],
    issue: ['Nis valën e simuluar', 'Започни го симулираниот бран', 'Start the simulated wave'],
    issueDetail: ['Nisni grupin fillestar vetëm për anëtaren e pranueshme të provës. Dërgesa e parë simulon një gabim të postës.', 'Започнете со подобната пробна членка. Првата испорака симулира грешка во е-поштата.', 'Start the initial wave for the eligible sample member. The first delivery simulates a mail error.'],
    retry: ['Riprovo të njëjtën ftesë', 'Повтори ја истата покана', 'Retry the same invitation'],
    retryDetail: ['Posta e simuluar dështoi. Kontrolloni adresën dhe riprovoni ftesën që është në regjistër.', 'Симулираната испорака не успеа. Проверете ја адресата и повторете ја поканата што е во евиденцијата.', 'Simulated mail failed. Check the address and retry the recorded invitation.'],
    sent: ['Ftesa është gati në kutinë e simuluar', 'Поканата е во симулираното сандаче', 'The invitation is in the simulated inbox'],
    sentDetail: ['Hapni ftesën si anëtarja e provës për të vazhduar me aktivizimin.', 'Отворете ја поканата како пробната членка за да продолжите со активирањето.', 'Open the invitation as the sample member to continue to activation.'],
    activated: ['Aktivizimi u regjistrua', 'Активирањето е запишано', 'Activation was recorded'],
    activatedDetail: ['Anëtarja mund të vazhdojë te hyrja me email dhe fjalëkalim.', 'Членката може да продолжи со најава со е-пошта и лозинка.', 'The member can continue to sign in by email and password.'],
    openInvitation: ['Hap ftesën e simuluar', 'Отвори ја симулираната покана', 'Open the simulated invitation'],
    signIn: ['Shko te hyrja e anëtares', 'Оди на најавата за членката', 'Go to member sign-in'],
    memberRole: ['Anëtarja e provës', 'Пробна членка', 'Sample member'],
    evidence: ['Regjistri i provës', 'Запис од пробата', 'Simulation record'],
    stageReceipt: ['Revizioni i lidhur', 'Поврзана ревизија', 'Bound revision'],
    importReceipt: ['Importi i regjistruar', 'Запишан увоз', 'Recorded import'],
    wave: ['Vala e ftesave', 'Бран покани', 'Invitation wave'],
    awaiting: ['Në pritje', 'Се чека', 'Pending'],
    failed: ['Dërgimi dështoi', 'Испораката не успеа', 'Delivery failed'],
    delivered: ['Dërgesa e konfirmuar në simulim', 'Испораката е потврдена во симулацијата', 'Delivery confirmed in simulation'],
    attempts: ['Përpjekje', 'Обиди', 'Attempts'],
    expires: ['Ftesa skadon më', 'Поканата истекува на', 'Invitation expires'],
    terms: ['Kushtet e anëtarësisë', 'Услови за членство', 'Membership Terms'],
    privacy: ['Njoftimi i privatësisë', 'Известување за приватност', 'Privacy Notice'],
    acceptedAt: ['Pranuar më', 'Прифатено на', 'Accepted on'],
    gate: [
      'Ftesat reale presin provën WP‑14 të njoftimit para skadimit. Këtu veprimet janë të simuluara dhe nuk dërgohet email.',
      'Вистинските покани чекаат доказ за известувањето пред истекот WP‑14. Овде дејствата се симулирани и не се испраќа е-пошта.',
      'Real invitations await WP‑14 proof of the pre-expiry notice. Actions here are simulated and no email is sent.',
    ],
    simulation: ['E simuluar', 'Симулирано', 'Simulated'],
    saving: ['Po ruhet…', 'Се зачувува…', 'Saving…'],
    error: ['Veprimi nuk u konfirmua në provë. Kontrolloni gjendjen dhe provoni përsëri.', 'Дејството не е потврдено во пробата. Проверете ја состојбата и обидете се повторно.', 'The action was not confirmed in the simulation. Check the state and try again.'],
    loadError: ['Regjistri i provës nuk u lexua. Rifreskoni faqen.', 'Записот од пробата не е прочитан. Освежете ја страницата.', 'The simulation record could not be read. Reload the page.'],
  };

  const serbian = {
    title: 'Uvoz i pozivnice',
    office: 'Kancelarija u Skoplju',
    simulator: 'Probne uloge',
    language: 'Jezik',
    admin: 'Administrator pravnog lica',
    owner: 'Vlasnik',
    staff: 'Osoblje kancelarije',
    actor: 'Na redu je: {who}',
    wait: 'Da biste nastavili probu, izaberite ulogu koja je na redu.',
    approvedSheet: 'Odobreni spisak',
    scope: 'Spisak sadrži sintetičke podatke. Proba prati samo pozivnicu za članicu prikazanu ispod.',
    list: 'Spisak',
    revision: 'Revizija',
    fingerprint: 'SHA-256 otisak',
    eligible: 'Ispunjavaju uslove',
    sample: 'Probna članica',
    member: 'Članica',
    number: 'Broj članstva',
    validUntil: 'Važi do',
    paymentRef: 'Referenca proverene uplate',
    caseRef: 'Probni predmet',
    email: 'Probna adresa e-pošte',
    commit: 'Evidentiraj probni uvoz',
    commitDetail: 'Uvoz koristi reviziju i redove koje je odobrio administrator.',
    issue: 'Pokreni probni talas pozivnica',
    issueDetail: 'Pokrenite prvi talas samo za probnu članicu koja ispunjava uslove. Pri prvom slanju simulira se greška e-pošte.',
    retry: 'Ponovi slanje iste pozivnice',
    retryDetail: 'Probno slanje nije uspelo. Proverite adresu i ponovite slanje evidentirane pozivnice.',
    sent: 'Pozivnica je u probnom sandučetu',
    sentDetail: 'Otvorite pozivnicu kao probna članica i nastavite sa aktiviranjem.',
    activated: 'Aktiviranje je evidentirano',
    activatedDetail: 'Članica može da se prijavi adresom e-pošte i lozinkom.',
    openInvitation: 'Otvori probnu pozivnicu',
    signIn: 'Idi na prijavu članice',
    memberRole: 'Probna članica',
    evidence: 'Evidencija probe',
    stageReceipt: 'Povezana revizija',
    importReceipt: 'Evidentirani uvoz',
    wave: 'Talas pozivnica',
    awaiting: 'Na čekanju',
    failed: 'Slanje nije uspelo',
    delivered: 'Slanje je potvrđeno u probi',
    attempts: 'Pokušaji',
    expires: 'Pozivnica ističe',
    terms: 'Uslovi članstva',
    privacy: 'Obaveštenje o privatnosti',
    acceptedAt: 'Prihvaćeno',
    gate: 'Stvarne pozivnice čekaju dokaz za WP‑14 o slanju obaveštenja pre isteka članstva. Ovde su postupci simulirani i e-pošta se ne šalje.',
    simulation: 'Simulacija',
    saving: 'Čuvanje…',
    error: 'Radnja nije potvrđena u probi. Proverite stanje i pokušajte ponovo.',
    loadError: 'Evidencija probe nije mogla da se učita. Osvežite stranicu.',
  };

  const sidebar = document.getElementById('import-sidebar');
  const header = document.getElementById('import-heading');
  const content = document.getElementById('import-content');
  const error = document.getElementById('import-error');
  const query = new URLSearchParams(location.search);
  const actors = { admin: 'Vesa Morina', owner: 'Nora Iliri', staff: 'Drita Gashi' };
  let role = roles.includes(query.get('role')) ? query.get('role') : 'admin';
  let language = query.get('loc') || 'sq';
  let pending = false;

  function t(key, who) {
    const text = language === 'sr' ? serbian[key] : copy[key][languages.indexOf(language)] || copy[key][2];
    return text.replace('{who}', () => who || '');
  }

  function escape(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[char]);
  }

  function date(value, time = false) {
    if (!value) return '—';
    const input = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T12:00:00+01:00' : value;
    const dateValue = new Date(input);
    if (Number.isNaN(dateValue.getTime())) return '—';
    return new Intl.DateTimeFormat(document.documentElement.lang, {
      dateStyle: 'medium', ...(time ? { timeStyle: 'short' } : {}), timeZone: 'Europe/Skopje',
    }).format(dateValue);
  }

  function fact(key, value, wide = false) {
    return '<div' + (wide ? ' class="import-wide"' : '') + '><dt>' + t(key) + '</dt><dd>' + escape(value) + '</dd></div>';
  }

  function button(action) {
    return '<button type="button" class="btn btn-pri" data-import-action="' + action + '"' +
      (pending ? ' disabled aria-busy="true">' + t('saving') : '>' + t(action)) + '</button>';
  }

  function memberUrl(page, hash, fixture, token) {
    const params = new URLSearchParams({ pilot: 'shkup', loc: fixture.language });
    if (token) params.set('token', token);
    return page + '?' + params + (hash ? '#' + hash : '');
  }

  function next(snapshot) {
    if (!snapshot.imported) return ['owner', 'commit', 'commitDetail'];
    if (!snapshot.wave) return ['owner', 'issue', 'issueDetail'];
    if (snapshot.wave.status === 'failed') return ['staff', 'retry', 'retryDetail'];
    if (snapshot.wave.status === 'sent') return ['memberRole', 'sent', 'sentDetail'];
    return ['memberRole', 'activated', 'activatedDetail'];
  }

  function actionPanel(snapshot, fixture) {
    const [turn, action, detail] = next(snapshot);
    const available = turn === role ? button(action) :
      roles.includes(turn) ? '<p class="muted">' + t('wait') + '</p>' : '';
    const inbox = snapshot.wave?.status === 'sent' && snapshot.wave.token
      ? '<a id="import-invite-link" class="btn btn-pri" href="' +
          escape(memberUrl('member-invite.html', '', fixture, snapshot.wave.token)) + '">' + t('openInvitation') + '</a>'
      : '';
    const signIn = snapshot.wave?.status === 'activated'
      ? '<a id="import-signin-link" class="btn btn-pri" href="' +
          escape(memberUrl('member-join.html', 'signin', fixture)) + '">' + t('signIn') + '</a>'
      : '';
    return '<section id="import-active-turn" data-turn="' + turn + '" class="card import-panel" aria-labelledby="import-turn-title">' +
      '<p class="import-role">' + t('actor', t(turn)) + '</p><h2 id="import-turn-title" class="import-action" tabindex="-1">' +
      t(action) + '</h2><p>' + t(detail) + '</p><div class="import-actions">' + available + inbox + signIn + '</div></section>';
  }

  function approvedSheet(fixture, approved) {
    return '<section class="card import-panel" aria-labelledby="import-sheet-title"><h2 id="import-sheet-title">' +
      t('approvedSheet') + '</h2><p>' + t('scope') + '</p><dl class="import-facts">' +
      fact('list', fixture.listId) + fact('revision', approved.revision) +
      fact('eligible', format.number(approved.count, languages.includes(language) ? language : 'en')) +
      fact('fingerprint', approved.fingerprint, true) + '</dl></section>';
  }

  function memberCard(fixture) {
    return '<section class="card import-panel" aria-labelledby="import-member-title"><h2 id="import-member-title">' +
      t('sample') + '</h2><dl class="import-facts">' + fact('member', fixture.name) + fact('number', fixture.memberNo) +
      fact('email', fixture.email) + fact('validUntil', date(fixture.validUntil)) + fact('paymentRef', fixture.paymentRef) +
      fact('caseRef', fixture.ref) + '</dl></section>';
  }

  function waveDetails(wave) {
    const status = { failed: 'failed', sent: 'delivered', activated: 'activated' }[wave?.status] || 'awaiting';
    const counts = wave ? ' · ' + t('attempts') + ' ' + escape(wave.attempts) : '';
    const code = wave?.status === 'failed' && wave.lastError ? ' · ' + escape(wave.lastError) : '';
    const versions = wave?.accepted ? '<dl class="import-facts">' + fact('terms', wave.accepted.terms) +
      fact('privacy', wave.accepted.privacy) + fact('acceptedAt', date(wave.accepted.at, true)) + '</dl>' : '';
    return '<li id="import-wave" data-wave-status="' + escape(wave?.status || 'pending') + '"><strong>' + t('wave') +
      '</strong> · ' + t(status) + (wave ? ' · ' + escape(wave.id) + ' · ' + escape(date(wave.at, true)) : '') +
      counts + code + (wave?.status === 'sent' ? ' · ' + t('expires') + ' ' + escape(date(wave.expiresAt, true)) : '') +
      versions + '</li>';
  }

  function evidence(snapshot) {
    return '<section class="card import-panel" aria-labelledby="import-evidence-title"><h2 id="import-evidence-title">' +
      t('evidence') + '</h2><ul class="import-checks"><li><strong>' + t('stageReceipt') + '</strong> · ' +
      (snapshot.approved ? escape(snapshot.approved.revision) + ' · ' + date(snapshot.approved.at, true) : t('awaiting')) +
      '</li><li><strong>' + t('importReceipt') + '</strong> · ' +
      (snapshot.imported ? escape(snapshot.imported.revision) + ' · ' + date(snapshot.imported.at, true) : t('awaiting')) +
      '</li>' + waveDetails(snapshot.wave) + '</ul></section>';
  }

  function renderChrome() {
    const locale = languages.includes(language) ? language : 'en';
    document.documentElement.lang = format.LANG[locale];
    document.title = t('title') + ' · ' + t('office');
    sidebar.setAttribute('aria-label', t('simulator'));
    sidebar.innerHTML = '<strong>Interdomestik</strong><nav class="import-current" aria-label="' + t('office') +
      '"><a href="#main" aria-current="page">' + t('title') + '</a></nav><nav class="import-roles" aria-label="' + t('simulator') + '">' +
      roles.map(key => '<button type="button" data-import-role="' + key + '" aria-pressed="' + (key === role) +
        '"' + (pending ? ' disabled' : '') + '>' + t(key) + '</button>').join('') + '</nav>';
    header.innerHTML = '<div class="import-heading-text"><p class="muted">' + t('office') + ' · ' + t('simulation') +
      '</p><h1>' + t('title') + '</h1><p>' + t(role) + ' · ' + actors[role] + '</p></div>' +
      '<label class="import-language" for="import-language">' + t('language') +
      '<select id="import-language"><option value="sq">Shqip</option><option value="mk">Македонски</option>' +
      '<option value="en">English</option><option value="sr" lang="sr-Latn">Srpski (latinica)</option></select></label>';
    document.getElementById('import-language').value = locale;
  }

  function showMessage(message) {
    error.hidden = !message;
    error.textContent = message || '';
    if (message) error.focus();
  }
  function showError(key) { showMessage(key ? t(key) : ''); }

  function render() {
    renderChrome();
    try {
      const snapshot = office.snapshot();
      const fixture = office.fixture;
      content.innerHTML = '<p id="import-wp14-gate" class="import-gate">' + t('gate') + '</p>' +
        (snapshot.approved ? actionPanel(snapshot, fixture) + '<div class="import-summary">' +
          approvedSheet(fixture, snapshot.approved) + memberCard(fixture) + '</div>' : '') +
        review.draw(role, snapshot) + evidence(snapshot);
    } catch (_) {
      content.replaceChildren();
      showError('loadError');
    }
  }

  function updateQuery() {
    query.set('role', role);
    query.set('loc', language);
    history.replaceState(null, '', '?' + query);
    showError(null);
    render();
  }

  sidebar.addEventListener('click', event => {
    const selected = event.target.closest('[data-import-role]');
    if (!selected || pending || !roles.includes(selected.dataset.importRole)) return;
    role = selected.dataset.importRole;
    updateQuery();
    sidebar.querySelector('[data-import-role="' + role + '"]').focus();
  });

  header.addEventListener('change', event => {
    if (event.target.id !== 'import-language') return;
    language = event.target.value;
    updateQuery();
    document.getElementById('import-language').focus();
  });

  content.addEventListener('click', async event => {
    const trigger = event.target.closest('[data-import-action]');
    if (!trigger || pending || trigger.type === 'submit') return;
    const action = trigger.dataset.importAction;
    pending = true;
    showError(null);
    render();
    let failed = false;
    try {
      const revision = office.fixture.revision;
      const operations = {
        commit: () => office.commitImport(role, revision),
        issue: () => office.issueWave(role),
        retry: () => office.retryDelivery(role),
      };
      await operations[action]();
    } catch (_) {
      failed = true;
    } finally {
      pending = false;
      render();
      if (failed) showError('error');
      else document.getElementById('import-turn-title')?.focus();
    }
  });

  window.addEventListener('storage', event => {
    if (event.key === office?.KEY && !pending) render();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) render();
  });
  review.bind(content, { render, readRole: () => role, showError: showMessage });
  render();
})();
