/* Skenarë lokalë WP-18. Kalimet simulojnë vendimet me të dhëna sintetike. */
(function () {
  const R = window.Radha;
  const W = window.WP18;
  const M = window.RadhaMember;
  const F = R.F;
  const surface = document.getElementById('surface');

  const groups = [
    ['Faza e shërbimit', [
      ['importi', 'Importi i anëtarëve', 'folder'],
      ['aktivizimi', 'Aktivizimi me ftesë', 'shield'],
      ['korrespondenca', 'Korrespondenca', 'msg']
    ]],
    ['Pas hapjes së shitjeve', [
      ['arka', 'Arka', 'card'],
      ['mbyllja', 'Mbyllja ditore', 'calendar'],
      ['fatura', 'Fatura e kompanisë', 'folder']
    ]]
  ];

  const amount = n => F.money(n, 'MKD', 'sq');
  const record = 'IMP-PROVË-001';
  const invoice = 'FAT-PROVË-008';
  const reference = 'REF-PROVË-008';
  const adminTenant = 'tenant_mk';
  const importStorageKey = ['radha-wp18-import', adminTenant, record].join(':');
  const invoiceStorageKey = ['radha-wp18-invoice', adminTenant, invoice].join(':');
  const agentQueueHref = 'agjenti.html#sherbim';
  const agentSalesHref = 'agjenti.html?skenar=shitje#shitje';
  let importNotice = '';
  let invoiceNotice = '';
  const day = (s) => F.date(s, 'sq');

  function link(id, label, primary) {
    return '<a class="btn' + (primary ? ' btn-pri' : '') + '" href="#' + id + '">' + label + '</a>';
  }

  function actions(main, other = '') {
    return '<div class="btn-row ops-actions">' + main + other + '</div>';
  }

  function facts(pairs) {
    return '<dl class="four ops-facts">' + pairs.map(([label, value]) =>
      '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>'
    ).join('') + '</dl>';
  }

  function table(caption, columns, rows) {
    return '<div class="tbl-wrap ops-table" data-reflow-table><table class="q"><caption class="vh">' + caption + '</caption><thead><tr>' +
      columns.map(label => '<th scope="col">' + label + '</th>').join('') +
      '</tr></thead><tbody>' + rows.map(row => '<tr>' +
        row.map((cell, index) => '<td' + (index ? ' data-l="' + columns[index] + '"' : '') + '>' + cell + '</td>').join('') +
      '</tr>').join('') + '</tbody></table></div>';
  }

  function side(selected) {
    const agent = new URLSearchParams(location.search).get('skenar') === 'shitje';
    const home = agent ? agentQueueHref : 'wp18.html';
    let links;
    if (agent) {
      const sales = agent
        ? '<h2>Pas hapjes së shitjeve</h2><div class="ops-link-group"><a href="#arka"' +
          (selected === 'arka' ? ' aria-current="page"' : '') + '><span data-icon="card" data-size="i-s">Arka</span></a>' +
          '<a href="' + agentSalesHref + '">Hapësira e shitjeve</a></div>'
        : '';
      links = sales + '<a class="ops-back" href="' + home + '"><span data-icon="back">Radha ime</span></a>';
    } else {
      links = groups.map(([title, items]) => '<h2>' + title + '</h2><div class="ops-link-group">' +
        items.map(([id, label, icon]) => '<a href="#' + id + '"' + (selected === id ? ' aria-current="page"' : '') +
          '><span data-icon="' + icon + '" data-size="i-s">' + label + '</span></a>').join('') + '</div>'
      ).join('') + '<a class="ops-back" href="' + home + '"><span data-icon="back">Rrjedha e provës</span></a>';
    }
    return '<nav class="d-side" aria-label="Ekranet e punës"><a class="wordmark" href="' + home + '">Interdomestik</a>' +
      '<button class="btn ops-switch" type="button" aria-expanded="false" aria-controls="ops-nav-links">Ekranet e punës</button>' +
      '<div class="ops-nav-links" id="ops-nav-links">' + links + '</div></nav>';
  }

  function desk(selected, title, by, content) {
    return '<div class="desk">' + side(selected) + '<main class="d-main">' +
      '<header class="d-head"><div><h1 id="titulli" tabindex="-1">' + title + '</h1><p class="sub">' + by + '</p></div></header>' +
      '<div class="pad ops-body">' + content + '</div></main></div>';
  }

  function member(title, content) {
    return '<div class="member"><header class="m-top"><span class="wordmark">Interdomestik</span>' +
      '<a href="public.html#help" data-icon="help">Ndihmë</a></header><main>' +
      '<h1 class="page" id="titulli" tabindex="-1">' + title + '</h1>' + content + '</main></div>';
  }

  function note(kind, mark, title, text, buttons = '') {
    return W.note(kind, mark, title, '<p>' + text + '</p>', buttons);
  }

  function adminMode() {
    try {
      if (!sessionStorage.getItem('radha-matrix-ctx')) return 'preview';
      const profile = window.RadhaMatrix.getCtx();
      return profile.tenantId === adminTenant && ['admin', 'tenant_admin', 'super_admin'].includes(profile.role)
        ? 'operate'
        : 'denied';
    } catch (error) {
      return 'denied';
    }
  }

  function adminPreview() {
    return adminMode() === 'preview'
      ? '<p class="note muted">Pamje e provës · vetëm për lexim. Zgjidhni profilin administrativ të Shkupit për të ushtruar veprimet.</p>'
      : '';
  }

  function adminDenied(selected) {
    return desk(selected, 'Ekrani nuk është i disponueshëm për këtë profil', 'Ekranet e punës · WP‑18',
      '<p>Kjo provë i përket administrimit të entitetit të Shkupit.</p>' +
      actions('<a class="btn btn-pri" href="kalimi-b.html#matrix-switcher">Zgjidh profilin e provës</a>'));
  }

  function adminAction(id, label) {
    return '<button type="button" class="btn btn-pri" id="' + id + '"' +
      (adminMode() === 'operate' ? '' : ' disabled') + '>' + label + '</button>';
  }

  function readAdminRecord(key, ref, accept) {
    const value = localStorage.getItem(key);
    if (value === null) return null;
    const entry = JSON.parse(value);
    if (!entry || entry.ref !== ref || entry.tenantId !== adminTenant ||
      !Number.isFinite(Date.parse(entry.at)) || !accept(entry)) throw new Error('Regjistri nuk mund të lexohet');
    return entry;
  }

  function writeAdminRecord(key, entry) {
    const value = JSON.stringify(entry);
    localStorage.setItem(key, value);
    if (localStorage.getItem(key) !== value) throw new Error('Ruajtja nuk u konfirmua');
  }

  function importEntry() {
    return readAdminRecord(importStorageKey, record, entry => entry.count === 4 &&
      (entry.state === 'confirmed' || (entry.state === 'pending' && typeof entry.found === 'boolean')));
  }

  function importFeedback() {
    return '<p id="import-status" role="status">' + R.esc(importNotice) + '</p>';
  }

  function importPreview(checked) {
    const overview = facts([
      ['Burimi', 'Lista ekzistuese e miratimit · Shkup'],
      ['Rreshta të kontrolluar', '4'],
      ['Me pengesë', checked ? '0' : '2'],
      ['Të regjistruar nga kjo listë', '0']
    ]);
    if (!checked) {
      return desk('importi', 'Kontrolli i listës para importit', W.P.ad.n + ' · administratore e entitetit',
        adminPreview() + importFeedback() +
        note('error', 'error', 'Dy rreshta kërkojnë korrigjim', 'Lista është vetëm për shqyrtim. Asnjë anëtarësi nuk është regjistruar.') +
        overview +
        table('Korrigjimet para importit', ['Rreshti', 'Pengesa', 'Çfarë duhet bërë'], [
          ['<b>3</b>', 'Rresht i dyfishuar', 'Kontrolloni listën e miratuar dhe hiqni përsëritjen.'],
          ['<b>5</b>', 'Data e përfundimit mungon', 'Merreni datën nga dëshmia ekzistuese e pagesës.']
        ]) + actions(link('importi-gati', 'Provo listën e korrigjuar', true), '<button class="btn" type="button" disabled>Mirato listën</button>'));
    }
    return desk('importi', 'Lista është gati për miratim', W.P.ad.n + ' · administratore e entitetit',
      adminPreview() + importFeedback() + overview +
      '<section class="staff-actions"><h2>Kushtet e verifikuara</h2><ul class="gate ops-checks">' +
      '<li><span data-mark="done" data-size="mark-s"></span><div><b>Asnjë dublikatë</b> Brenda kësaj liste dhe kundrejt listave ekzistuese.</div></li>' +
      '<li><span data-mark="done" data-size="mark-s"></span><div><b>Dëshmia e pagesës ekziston</b> Çdo rresht ka referimin e verifikuar dhe datën e përfundimit.</div></li>' +
      '<li><span data-mark="done" data-size="mark-s"></span><div><b>Periudhat ruhen</b> Importi ruan afatet ekzistuese dhe nuk kërkon pagesë të re.</div></li></ul>' +
      actions(adminAction('approve-import', 'Mirato listën e provës'), link('importi', 'Kthehu te kontrolli')) +
      (adminMode() === 'operate' ? '<details class="demo"><summary>Prototip · përgjigjja e simuluar</summary>' +
      '<div class="field"><label for="import-mode">Përgjigjja e miratimit</label><select id="import-mode">' +
      '<option value="ok">Ruajtja konfirmohet</option><option value="saved">Përgjigjja nuk vjen pas ruajtjes</option>' +
      '<option value="missing">Përgjigjja nuk vjen dhe lista nuk ruhet</option></select></div></details>' : '') + '</section>');
  }

  /* Faza 5, Kalimi B: degët ku puna ngec. Një ruajtje pa përgjigje quhet e panjohur; kontrolli i statusit vjen para riprovimit. */
  const opsEscalation = '<span class="ph">' + W.P.op.n + ' · operator i platformës, nëse kontrolli nuk përgjigjet</span>';
  function retryOff(label, why) {
    return '<button class="btn" type="button" aria-disabled="true" data-demo="' + why + '">' + label + '</button>';
  }

  function importUnknown() {
    return desk('importi', 'Miratimi i listës nuk u konfirmua', W.P.ad.n + ' · administratore e entitetit',
      adminPreview() + importFeedback() +
      W.note('warn', 'warn', 'Nuk e dimë nëse lista u regjistrua',
        '<p>Përgjigjja e miratimit nuk erdhi. Mos e miratoni përsëri pa kontrolluar: të njëjtat anëtarësi mund të regjistrohen dy herë. Asnjë ftesë nuk është dërguar.</p>' +
        W.kv([['Çfarë provuat', 'Miratimin e listës së provës · 4 rreshta'], ['Gjendja e fundit e konfirmuar', 'Lista e kontrolluar, e pamiratuar'], ['Kujt i raportohet', opsEscalation]]),
        adminAction('check-import', 'Kontrollo statusin') + '<button class="btn" type="button" disabled>Mirato përsëri</button>') +
      (adminMode() === 'operate' ? '<details class="demo"><summary>Prototip · statusi i simuluar</summary>' +
      '<label class="choice"><input type="checkbox" id="import-check-fail"><span>Kontrolli nuk merr përgjigje</span></label></details>' : ''));
  }

  function imported() {
    return desk('importi', 'Lista u miratua dhe u regjistrua', W.P.ad.n + ' · administratore e entitetit',
      note('ok', 'done', 'U regjistruan 4 anëtarësi ekzistuese', 'Referimi i provës ' + record + '. Datat e paguara u ruajtën. Ftesat i përkasin hapit të aktivizimit.') +
      actions('<a class="btn btn-pri" href="?pamje=admin#aktivizimi">Shiko pamjen e ftesës</a>',
        '<a class="btn" href="administratori.html#pune">Kthehu te puna administrative</a>'));
  }

  function showImport(requested) {
    if (adminMode() === 'denied') return adminDenied('importi');
    if (adminMode() === 'preview') return requested === 'importi-pakonfirmuar' ? importUnknown() : importPreview(requested !== 'importi');
    try {
      const saved = importEntry();
      if (saved?.state === 'confirmed') return imported();
      if (saved?.state === 'pending' || requested === 'importi-pakonfirmuar') return importUnknown();
      return importPreview(requested !== 'importi');
    } catch (error) {
      return desk('importi', 'Statusi i importit nuk u lexua', W.P.ad.n + ' · administratore e entitetit',
        note('warn', 'warn', 'Miratimi mbetet i pakonfirmuar', 'Kontrolloni regjistrin para se të miratoni sërish.',
          adminAction('check-import', 'Kontrollo statusin')) + importFeedback());
    }
  }

  const matrix = window.RadhaMatrix;
  const ctx = matrix.getCtx();
  const inviteProfile = (ctx.role === 'member' && matrix.PROFILES[ctx.key]) || matrix.PROFILES.arta;
  const inviteMember = inviteProfile.signup || {
    name: 'Arta Krasniqi', memberNo: 'MK-2026-001402', validTo: '2027-11-30'
  };
  const inviteScenario = new URLSearchParams(location.search).get('ftesa') === 'pa-pergjigje' ? 'pa-pergjigje' : 'zyra';
  const inviteKey = ['radha-wp18-ftesa', inviteProfile.tenantId, inviteProfile.userId, inviteScenario]
    .map(encodeURIComponent).join(':');
  const inviteDate = F.date(inviteMember.validTo, 'sq');
  const inviteActions = new Set([
    'aktivizimi', 'aktivizimi-skaduar', 'aktivizimi-perdorur', 'aktivizimi-pakonfirmuar', 'aktivizuar'
  ]);
  const inviteTerms = '3.2';
  const invitePrivacy = '2.1';
  let inviteNotice = '';

  function readInvite() {
    const entry = JSON.parse(localStorage.getItem(inviteKey) || 'null');
    if (!entry) return null;
    if (entry.memberId !== inviteProfile.userId || entry.tenantId !== inviteProfile.tenantId ||
        entry.scenario !== inviteScenario || !['pending', 'confirmed'].includes(entry.state) ||
        !Number.isFinite(Date.parse(entry.acceptedAt)) || entry.terms !== inviteTerms || entry.privacy !== invitePrivacy) {
      throw new Error('Ftesa nuk mund të lexohet');
    }
    return entry;
  }

  function writeInvite(entry) {
    const value = JSON.stringify(entry);
    localStorage.setItem(inviteKey, value);
    if (localStorage.getItem(inviteKey) !== value) throw new Error('Ruajtja nuk u konfirmua');
  }

  function inviteAction(id, label, primary) {
    return '<button type="button" id="' + id + '" class="btn' + (primary ? ' btn-pri' : '') + '">' + label + '</button>';
  }

  function activation() {
    return member('Aktivizoni llogarinë tuaj',
      '<p class="lead">' + R.esc(inviteMember.name) + ', anëtarësia juaj ekzistuese vlen deri më <b>' + inviteDate + '</b>. Aktivizimi ju hap qasjen në llogari.</p>' +
      (inviteNotice ? '<p role="status" id="invite-status" class="note">' + R.esc(inviteNotice) + '</p>' : '') +
      '<form class="card flow ops-activation" id="activation-form" novalidate autocomplete="off"><div data-errsum></div>' +
      '<div class="field"><label for="demo-pass">Fjalëkalimi i ri</label><span class="hint" id="demo-pass-h">Përdorni një fjalëkalim prove. Kjo ftesë përdor një profil sintetik.</span>' +
      '<input class="input" type="password" id="demo-pass" autocomplete="off" aria-describedby="demo-pass-h" data-req="Vendosni një fjalëkalim prove"></div>' +
      '<fieldset class="flow"><legend>Pranimet për aktivizimin</legend>' +
      '<label class="choice"><input type="checkbox" id="accept-terms" data-req="Pranoni Kushtet e anëtarësisë"><span>I pranoj Kushtet e anëtarësisë (v' + inviteTerms + ').</span></label>' +
      '<label class="choice"><input type="checkbox" id="accept-privacy" data-req="Pranoni Njoftimin e privatësisë"><span>E kam lexuar dhe e pranoj Njoftimin e privatësisë (v' + invitePrivacy + ').</span></label></fieldset>' +
      '<p class="hint">Për secilin pranim ruhet versioni dhe koha e pranimit.</p>' +
      '<div id="invite-error" role="alert"></div><button class="btn btn-pri btn-l" type="submit">Aktivizo llogarinë në provë</button>' +
      '<details class="demo"><summary>Prototip · përgjigjja e simuluar</summary><div class="field"><label for="activation-demo-mode">Përgjigjja për aktivizimin</label>' +
      '<select id="activation-demo-mode"><option value="ok">Ruajtja konfirmohet</option><option value="saved">Përgjigjja nuk vjen pas ruajtjes</option>' +
      '<option value="missing">Përgjigjja nuk vjen dhe aktivizimi nuk ruhet</option></select></div></details></form>' +
      M.reachCard() + W.mod([['Simulo: ftesa ka skaduar', '#aktivizimi-skaduar'], ['Simulo: ftesa është përdorur', '#aktivizimi-perdorur']]));
  }

  function activationUnknown() {
    return member('Nuk e dimë nëse llogaria u aktivizua',
      note('warn', 'warn', 'Konfirmimi nuk erdhi', 'Kontrolloni statusin para riprovës. Anëtarësia juaj ekzistuese vlen deri më ' + inviteDate + '.',
        inviteAction('check-invite', 'Kontrollo statusin', true)) +
      '<p>Nëse kontrolli gjen se aktivizimi nuk u ruajt, mund ta plotësoni sërish formularin.</p>' +
      '<div id="invite-error" role="alert"></div><details class="demo"><summary>Prototip · statusi i simuluar</summary>' +
      '<label class="choice"><input type="checkbox" id="activation-check-fail"><span>Kontrolli nuk merr përgjigje</span></label></details>' + M.reachCard());
  }

  function usedInvite() {
    return member('Kjo ftesë është përdorur',
      note('', 'info', 'Llogaria juaj është aktivizuar më parë', 'Ftesa vlen vetëm një herë. Hyni me të dhënat e profilit të provës.',
        '<a class="btn btn-pri" href="member-join.html?skenar=sherbim#signin">Hyni në llogari</a>') + M.reachCard());
  }

  function activated(entry) {
    return member('Llogaria u aktivizua',
      note('ok', 'done', 'Të dyja pranimet u regjistruan', 'Kushtet v' + entry.terms + ' dhe Njoftimi i privatësisë v' + entry.privacy + ' · ' +
        F.dateTime(entry.acceptedAt, 'sq') + '. Periudha e paguar mbetet e njëjtë.') +
      (matrix.getCtx().userId === inviteProfile.userId ? M.membershipCard() :
        facts([['Anëtari', R.esc(inviteMember.name)], ['Numri i anëtarit', R.esc(inviteMember.memberNo)], ['Vlen deri më', inviteDate]])) +
      actions('<a class="btn btn-pri" id="invite-go-home" href="member-home.html#invited">Shko te Ballina</a>') + M.reachCard());
  }

  function expiredInvite() {
    return member('Afati i ftesës ka kaluar',
      note('warn', 'warn', 'Kërkoni një ftesë të re', 'Kontaktoni zyrën për ftesë të re. Periudha e paguar e anëtarësisë mbetet deri më ' + inviteDate + '.',
        '<a class="btn btn-pri" href="member-join.html?skenar=sherbim#signin">Kthehu te hyrja</a>') +
      M.reachCard(null, 'member-account.html?teme=anetaresia#support') + W.mod([['Kthehu te ftesa e vlefshme e provës', '#aktivizimi']]));
  }

  function showInviteState(requested) {
    if (new URLSearchParams(location.search).get('pamje') === 'admin') {
      if (adminMode() !== 'operate') return adminDenied('importi');
      return desk('importi', 'Pamja e ftesës për administratorin', W.P.ad.n + ' · administratore e entitetit',
        '<p>Ftesën e pranon anëtarja nga profili i vet. Kjo pamje nuk aktivizon llogarinë dhe nuk dërgon ftesë.</p>' +
        actions('<a class="btn btn-pri" href="kalimi-b.html#matrix-switcher">Zgjidh profilin e anëtares për provën e ftesës</a>',
          '<a class="btn" href="wp18-ekranet.html#importi">Kthehu te importi</a>'));
    }
    if (requested === 'aktivizimi-skaduar') return expiredInvite();
    if (requested === 'aktivizimi-perdorur') return usedInvite();
    try {
      const record = readInvite();
      if (record?.state === 'confirmed') return requested === 'aktivizuar' ? activated(record) : usedInvite();
      if (record?.state === 'pending') return activationUnknown();
      return activation();
    } catch (error) {
      return member('Statusi i ftesës nuk mund të lexohet',
        note('warn', 'warn', 'Aktivizimi mbetet i pakonfirmuar', 'Provoni përsëri kur të mund të lexohet statusi.',
          inviteAction('refresh-invite', 'Provo përsëri', true)) + M.reachCard());
    }
  }

  function moveToState(state) {
    if (location.hash === '#' + state) render(true);
    else location.hash = state;
  }

  function reportInviteError(message) {
    surface.querySelector('#invite-error').textContent = message;
  }

  function confirmInvite(entry) {
    if (entry.state !== 'confirmed') writeInvite({ ...entry, state: 'confirmed', confirmedAt: new Date().toISOString() });
    matrix.setProfile(inviteProfile.key);
    inviteNotice = '';
    moveToState('aktivizuar');
  }

  function correspondence(management, context) {
    if (management) {
      return desk('korrespondenca', 'Korrespondenca në degë', W.P.mg.n + ' · kryeasistent i zyrës',
        facts([['Dega', 'Shkup Qendër'], ['Gjithsej regjistrime', '2']]) +
        table('Regjistrimet sipas datës', ['Data', 'Numri i regjistrimeve'], [[day(W.DAY), '2']]) +
        '<p class="muted">Kjo pamje e rolit përmbledh vetëm datat dhe numrin e regjistrimeve.</p>' +
        actions(link('korrespondenca', 'Shiko seancën e stafit')));
    }
    return desk('korrespondenca', 'Korrespondenca e rastit', W.CASE.ref + ' · ' + R.esc(context?.name || W.P.p2.n),
      facts([['Pala e jashtme', W.CASE.outside], ['Ndjekja jonë', 'Pyet Siguruesin Delta për vendimin'], ['Kontrolli i radhës', day('2026-12-14')]]) +
      table('Regjistri i korrespondencës së rastit', ['Çasti', 'Lloji dhe personi', 'Baza dhe dokumentet', 'Përgjigjja'], [
        ['<b>' + W.stamp('15:12') + '</b>', 'Hyrëse nga ' + W.CASE.outside + ' · regjistroi ' + W.P.p2.n,
          'Përgjigje e lidhur me kërkesën · pa skedarë', 'Polica e veturës tjetër ishte e vlefshme më ' + day('2026-11-26') + '.'],
        ['<b>' + W.stamp('12:58') + '</b>', 'Dalëse te ' + W.CASE.outside + ' · ' + W.P.p2.n,
          'Mandati: autorizimi i anëtares, ' + day('2026-11-27') + '. Baza ligjore: e regjistruar veçmas. Pa të dhëna shëndetësore dhe pa dërgim jashtë shtetit. Dokumentet: raporti evropian, fotot e dëmit dhe kopja e Green Card-it', 'Përgjigjja erdhi në ' + W.time('15:12') + '.']
      ]) + actions(link('korrespondenca-hyrje', 'Regjistro një përgjigje hyrëse', true),
        link('korrespondenca-seanca', 'Seanca dhe procesverbali') +
        '<a class="btn" href="wp18-case.html#outcome">Hap dosjen e rastit</a>' + link('korrespondenca-menaxheri', 'Shiko seancën e menaxheres')) +
      W.rv('Vendimi i pronarit 4 (1 dhjetor 2026): mandati dhe baza ligjore regjistrohen veçmas, bashkë me kushtin për të dhënat shëndetësore dhe kërkesat e transferimit jashtë shtetit. <b>Pret konfirmimin e juristit dhe të DPO-së.</b> Vlerat janë shembuj sintetikë.') +
      W.mod([['Simulo: regjistri u lexua dhe është bosh', '#korrespondenca-bosh'], ['Simulo: regjistri nuk u lexua', '#korrespondenca-palexuar']]));
  }

  function correspondenceEmpty(unread, context) {
    return desk('korrespondenca', 'Korrespondenca e rastit', W.CASE.ref + ' · ' + R.esc(context?.name || W.P.p2.n),
      (unread
        ? W.note('error', 'error', 'Regjistri i korrespondencës nuk u lexua',
            '<p>Nuk dimë sa regjistrime ka ky rast. Kjo nuk do të thotë se regjistri është bosh. Mos i thoni anëtares se nuk është dërguar asgjë.</p>',
            link('korrespondenca', 'Provo përsëri', true) + '<a class="btn" href="wp18-case.html#waiting">Hap dosjen e rastit</a>')
        : '<div class="empty"><h2>Asnjë regjistrim korrespondence</h2><p class="muted">Regjistri u lexua në ' + W.time('12:45') + ' dhe është bosh: për këtë rast nuk është dërguar dhe nuk është marrë asgjë nga një palë e jashtme.</p>' +
          '<div class="btn-row"><a class="btn btn-pri" href="wp18-case.html#follow">Regjistro dërgimin e parë</a></div></div>') +
      W.mod([['Kthehu te regjistri me dy regjistrime', '#korrespondenca']]));
  }

  function correspondenceEntry(id, title, reference) {
    return desk('korrespondenca', title, reference,
      '<p><a href="#korrespondenca">Kthehu te regjistri i korrespondencës</a></p>' +
      '<section class="flow" id="office-correspondence" data-example="' + id + '"></section>');
  }

  function correspondenceRollup() {
    try {
      const dates = new Map();
      for (const { record } of window.RadhaOfficeFollowups.records('correspondence')) {
        const inbound = (record.inbound || []).map(item => item.received);
        const hearing = [record.hearing, record.request, record.outcome].flatMap((item, index) =>
          item ? [item[['hearingDate','requestDate','minutesDate'][index]]] : []);
        for (const date of [...inbound, ...hearing]) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))) throw Error('Data nuk u lexua');
          dates.set(date, (dates.get(date) || 0) + 1);
        }
      }
      const rows = [...dates].sort(([a],[b]) => b.localeCompare(a));
      const total = rows.reduce((count,[,number]) => count + number,0);
      return desk('korrespondenca', 'Korrespondenca në degë', 'Shkup Qendër · Regjistri i zyrës',
        facts([['Gjithsej regjistrime', total]]) +
        (total ? table('Regjistrimet sipas datës', ['Data','Numri i regjistrimeve'], rows.map(([date,number]) => [day(date),number])) :
          '<p role="status">Regjistri i ndjekjeve u lexua. Ende nuk ka regjistrime të ruajtura.</p>'));
    } catch {
      return desk('korrespondenca', 'Regjistri i korrespondencës nuk u lexua', 'Shkup Qendër · Regjistri i zyrës',
        '<p role="alert">Nuk dimë sa regjistrime ka. Kthehuni në këtë pamje për ta lexuar përsëri.</p>');
    }
  }

  function showCorrespondence(state) {
    const context = window.RadhaOfficeFollowups.context();
    if (!context) return screens[state]();
    if (context.tenantId !== 'tenant_mk' || context.branchId !== 'shkup-qender' ||
        !['staff','branch_manager','admin','tenant_admin'].includes(context.role)) {
      return desk('korrespondenca', 'Ekrani nuk është i disponueshëm për këtë profil', 'Korrespondenca · WP‑18',
        '<a class="btn btn-pri" href="kalimi-b.html#matrix-switcher">Zgjidh profilin e provës</a>');
    }
    if (state === 'korrespondenca-hyrje' || state === 'korrespondenca-seanca') return screens[state]();
    if (context.role !== 'staff') return correspondenceRollup();
    if (state === 'korrespondenca-menaxheri') {
      return desk('korrespondenca', 'Përmbledhja e degës kërkon profil menaxheri', 'Korrespondenca · WP‑18',
        actions(link('korrespondenca', 'Kthehu te korrespondenca')));
    }
    if (matrix.checkAccess('staff', W.CASE.ref, context).allowed) {
      return state === 'korrespondenca' ? correspondence(false, context) : correspondenceEmpty(state === 'korrespondenca-palexuar', context);
    }
    const links = [
      ['CLM-MK-2026-000164', 'korrespondenca-hyrje', 'Përgjigjja hyrëse për Green Card'],
      ['CLM-MK-2026-000165', 'korrespondenca-seanca', 'Seanca dhe procesverbali']
    ].filter(([ref]) => matrix.checkAccess('staff', ref, context).allowed);
    return desk('korrespondenca', 'Korrespondenca në qasjen tuaj', 'Korrespondenca · WP‑18',
      links.length ? actions(links.map(([, id, label]) => link(id, label)).join('')) :
        '<p>Nuk ka dosje korrespondence në qasjen e këtij profili.</p>');
  }

  function showCash(state) {
    const query = new URLSearchParams(location.search);
    const view = state.startsWith('mbyllja') ? 'close' : 'cash';
    const target = new URL('shitjet-shkup.html', location.href);
    target.searchParams.set('view', view);
    target.searchParams.set('loc', query.get('loc') || document.documentElement.lang || 'sq');
    if (query.get('skenar') === 'shitje') {
      target.searchParams.set('simulim', '1');
      target.searchParams.set('profile', view === 'close' ? 'ljubica' : 'nita');
    }
    return desk(view === 'close' ? 'mbyllja' : 'arka', view === 'close' ? 'Mbyllja ditore' : 'Arka', 'WP‑08',
      '<a class="btn btn-pri" href="' + R.esc(target.href) + '">Hap regjistrin e shitjeve</a>');
  }

  function company(status) {
    let state;
    if (status === 'matched') {
      state = note('ok', 'done', 'Pagesa u rakordua me bankën', 'Referimi dhe shuma përputhen me faturën. Aktivizimi i punonjësit kërkon listën e miratuar dhe pranimet e tij.');
    } else if (status === 'mismatch') {
      state = note('error', 'error', 'Shuma bankare nuk përputhet', 'Në regjistrin e provës u gjetën ' + amount(1240) +
        ' për referimin ' + reference + '. Fatura është për ' + amount(2480) + ' dhe mbetet pa rakordim.');
    } else {
      state = note('warn', 'warn', 'Pagesa pret përputhjen bankare', 'Kontrolloni shumën dhe referimin unik në regjistrin bankar përpara konfirmimit.');
    }
    return desk('fatura', 'Fatura e kompanisë', 'Pas hapjes së shitjeve · Kompania e provës · administrimi i entitetit',
      adminPreview() + '<p id="invoice-status" role="status">' + R.esc(invoiceNotice) + '</p>' +
      facts([['Numri i faturës', invoice], ['Referimi unik', reference], [status === 'matched' ? 'Shuma e rakorduar' : 'Për t’u paguar', amount(2480)]]) +
      state + (status === 'matched'
        ? actions('<a class="btn" href="administratori.html#pune">Kthehu te puna administrative</a>')
        : actions(adminAction('match-invoice', 'Simulo përputhjen bankare'), link(status === 'mismatch' ? 'fatura' : 'fatura-diference',
          status === 'mismatch' ? 'Kthehu te fatura' : 'Shiko mospërputhjen'))));
  }

  function invoiceEntry() {
    return readAdminRecord(invoiceStorageKey, invoice,
      entry => entry.state === 'matched' && entry.reference === reference && entry.amount === 2480);
  }

  function showCompany(requested) {
    if (adminMode() === 'denied') return adminDenied('fatura');
    try {
      const saved = adminMode() === 'operate' ? invoiceEntry() : null;
      return company(saved ? 'matched' : requested === 'fatura-diference' ? 'mismatch' : 'pending');
    } catch (error) {
      return desk('fatura', 'Statusi i faturës nuk u lexua', 'Administrimi i entitetit',
        note('warn', 'warn', 'Rakordimi mbetet i pakonfirmuar', 'Provojeni përsëri pasi të jetë i disponueshëm regjistri.',
          adminAction('refresh-invoice', 'Provo përsëri')));
    }
  }

  const screens = {
    korrespondenca: () => correspondence(false),
    'korrespondenca-hyrje': () => correspondenceEntry('green-card', 'Përgjigjja hyrëse për Green Card', 'CLM-MK-2026-000164'),
    'korrespondenca-seanca': () => correspondenceEntry('hearing', 'Seanca dhe procesverbali', 'CLM-MK-2026-000165 · Sanja (sintetike)'),
    'korrespondenca-bosh': () => correspondenceEmpty(false),
    'korrespondenca-palexuar': () => correspondenceEmpty(true),
    'korrespondenca-menaxheri': () => correspondence(true)
  };

  function render(focus) {
    const state = R.state();
    let view;
    if (inviteActions.has(state)) view = showInviteState(state);
    else if (/^fatura(?:-(diference|rakorduar))?$/.test(state)) view = showCompany(state);
    else if (/^importi(?:-(gati|miratuar|pakonfirmuar))?$/.test(state)) view = showImport(state);
    else if (/^(arka|mbyllja)(?:-|$)/.test(state)) view = showCash(state);
    else if (/^korrespondenca(?:-|$)/.test(state) && Object.hasOwn(screens, state)) view = showCorrespondence(state);
    else view = Object.hasOwn(screens, state) ? screens[state]() : showImport('importi');
    surface.innerHTML = view;
    surface.dataset.state = state;
    const registry = surface.querySelector('#office-correspondence');
    if (registry) window.RadhaOfficeCorrespondence.mount(registry, registry.dataset.example);
    R.hydrate(surface);
    const toast = document.getElementById('proto-toast');
    if (toast) toast.hidden = true;
    const title = document.getElementById('titulli');
    R.title(title.textContent + ' · WP‑18 · Radha', false);
    window.scrollTo(0, 0);
    if (focus) title.focus({ preventScroll: true });
  }

  surface.addEventListener('submit', event => {
    const form = event.target;
    if (form.id !== 'activation-form') return;
    event.preventDefault();
    if (!R.validate(form)) return;
    try {
      const saved = readInvite();
      if (saved) { moveToState(saved.state === 'confirmed' ? 'aktivizimi-perdorur' : 'aktivizimi-pakonfirmuar'); return; }
      const mode = form.querySelector('#activation-demo-mode').value;
      const entry = {
        memberId: inviteProfile.userId,
        tenantId: inviteProfile.tenantId,
        scenario: inviteScenario,
        acceptedAt: new Date().toISOString(),
        terms: inviteTerms,
        privacy: invitePrivacy
      };
      if (mode === 'ok') confirmInvite(entry);
      else {
        writeInvite({ ...entry, state: 'pending', saved: mode === 'saved' });
        moveToState('aktivizimi-pakonfirmuar');
      }
    } catch (error) {
      reportInviteError('Aktivizimi nuk u konfirmua. Formulari është ende këtu. Provoni përsëri.');
    }
  });

  function updateAdminAction(action) {
    if (adminMode() !== 'operate') return;
    const invoiceAction = action === 'match-invoice' || action === 'refresh-invoice';
    try {
      if (action === 'refresh-invoice') { render(true); return; }
      if (action === 'match-invoice') {
        if (!invoiceEntry()) {
          writeAdminRecord(invoiceStorageKey, {
            state: 'matched', ref: invoice, tenantId: adminTenant, reference, amount: 2480, at: new Date().toISOString()
          });
        }
        invoiceNotice = '';
        moveToState('fatura-rakorduar');
        return;
      }
      const saved = importEntry();
      if (action === 'approve-import') {
        if (saved) { render(true); return; }
        const mode = surface.querySelector('#import-mode').value;
        const entry = { ref: record, tenantId: adminTenant, count: 4, at: new Date().toISOString() };
        writeAdminRecord(importStorageKey, mode === 'ok'
          ? { ...entry, state: 'confirmed' }
          : { ...entry, state: 'pending', found: mode === 'saved' });
        importNotice = '';
        moveToState(mode === 'ok' ? 'importi-miratuar' : 'importi-pakonfirmuar');
        return;
      }
      if (surface.querySelector('#import-check-fail')?.checked) throw new Error('Kontrolli nuk u përgjigj');
      if (saved?.state === 'confirmed' || saved?.found) {
        if (saved.state !== 'confirmed') {
          const confirmed = { ...saved, state: 'confirmed' };
          delete confirmed.found;
          writeAdminRecord(importStorageKey, confirmed);
        }
        importNotice = '';
        moveToState('importi-miratuar');
      } else {
        if (saved) {
          localStorage.removeItem(importStorageKey);
          if (importEntry()) throw new Error('Statusi nuk u përditësua');
        }
        importNotice = 'Kontrolluam: lista nuk u regjistrua. Tani mund ta miratoni përsëri.';
        moveToState('importi-gati');
      }
    } catch (error) {
      const message = action === 'match-invoice' ? 'Rakordimi nuk u konfirmua. Provoni përsëri.' :
        action === 'approve-import' ? 'Miratimi nuk u konfirmua. Provoni përsëri.' :
          'Kontrolli nuk dha përgjigje. Miratimi mbetet i pakonfirmuar.';
      if (invoiceAction) invoiceNotice = message;
      else importNotice = message;
      const status = surface.querySelector(invoiceAction ? '#invoice-status' : '#import-status');
      if (status) status.textContent = message;
    }
  }

  surface.addEventListener('click', event => {
    const toggle = event.target.closest('.ops-switch');
    if (toggle) toggle.setAttribute('aria-expanded', toggle.getAttribute('aria-expanded') !== 'true');
    const adminButton = event.target.closest('#approve-import, #check-import, #match-invoice, #refresh-invoice');
    if (adminButton && !adminButton.disabled) { updateAdminAction(adminButton.id); return; }
    if (event.target.closest('#refresh-invite')) { render(true); return; }
    if (event.target.closest('#invite-go-home')) matrix.setProfile(inviteProfile.key);
    const check = event.target.closest('#check-invite');
    if (!check) return;
    try {
      if (surface.querySelector('#activation-check-fail').checked) throw new Error('Kontrolli nuk u përgjigj');
      const entry = readInvite();
      if (!entry) throw new Error('Statusi nuk u lexua');
      if (entry.saved || entry.state === 'confirmed') { confirmInvite(entry); return; }
      localStorage.removeItem(inviteKey);
      if (readInvite()) throw new Error('Statusi nuk u përditësua');
      inviteNotice = 'Kontrolluam: llogaria nuk u aktivizua. Tani mund ta plotësoni përsëri formularin.';
      moveToState('aktivizimi');
    } catch (error) {
      reportInviteError('Kontrolli nuk dha përgjigje. Aktivizimi mbetet i pakonfirmuar.');
      check.focus();
    }
  });

  window.RadhaRerender = () => render(false);
  window.addEventListener('hashchange', () => render(true));
  window.addEventListener('storage', event => {
    if ((event.key === importStorageKey && /^importi/.test(R.state())) ||
      (event.key === invoiceStorageKey && /^fatura/.test(R.state()))) render(false);
  });
  render(false);
})();
