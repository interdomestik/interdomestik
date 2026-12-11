/* Pamje të zyrës me të dhëna sintetike. Çdo ndryshim vlen vetëm në skedën e provës. */
(function () {
  var mode = document.body.dataset.officeMode;
  var mount = document.getElementById('office-workspace');
  var matrix = window.RadhaMatrix;
  var assistance = window.RadhaOfficeAssistance;
  var staff = mode === 'staff';
  var titles = staff ? {
    crm: 'Raportet CRM',
    support: 'Kërkesat për asistencë',
    'support-detail': 'Hollësitë e kërkesës për asistencë',
    settings: 'Cilësimet e stafit'
  } : {
    crm: 'CRM i administratorit',
    analytics: 'Analitika',
    verification: 'Verifikimet në pritje',
    duplicates: 'Dublikatat për shqyrtim',
    commissions: 'Komisionet',
    claims: 'Dosjet e administratorit',
    'claim-detail': 'Dosja për administratorin',
    account: 'Llogaria e administratorit',
    configuration: 'Konfigurimi i platformës'
  };
  window.STATES = Object.keys(titles).map(function (id) { return { id: id, label: titles[id] }; });
  var filters = {};
  var statusText = {
    open: 'E hapur', accepted: 'E marrë në punë', closed: 'E mbyllur', unavailable: 'Gjendja nuk u lexua',
    pending: 'Në pritje', verified: 'E verifikuar', refused: 'E refuzuar',
    matched: 'E shënuar si dublikatë', separate: 'Të mbajtura veçmas',
    submitted: 'Paraqitur', review: 'Në shqyrtim', resolved: 'Mbyllur'
  };
  var supportRecords = [
    { id: 'AST-MK-031', branch: 'shkup-qender', tenant: 'tenant_mk', title: 'Orientim pas një aksidenti', urgency: 'Me përparësi', channel: 'Telefon', date: '2 dhjetor, 09:10', status: 'open', next: 'Telefononi nga zyra dhe shpjegoni dokumentet që mund të mblidhen.' },
    { id: 'AST-MK-032', branch: 'shkup-qender', tenant: 'tenant_mk', title: 'Pyetje për një afat', urgency: 'E zakonshme', channel: 'Email', date: '2 dhjetor, 08:20', status: 'accepted', owner: 'drita', next: 'Përgjigjuni me një afat të konfirmuar nga zyra.' },
    { id: 'AST-MK-033', branch: 'shkup-qender', tenant: 'tenant_mk', title: 'Informacion për anëtarësinë', urgency: 'E zakonshme', channel: 'Telefon', date: '1 dhjetor, 16:10', status: 'closed', next: 'Kërkesa është mbyllur pas kontaktit.' }
  ];
  var verifications = [
    { id: 'VER-MK-051', tenant: 'tenant_mk', title: 'Aplikim i provës me shembull dëftese', evidence: 'APLIK-PROVË-051 · 20 EUR', date: '2 dhjetor', branch: 'Shkup Qendër', exampleOnly: true },
    { id: 'VER-MK-052', tenant: 'tenant_mk', title: 'Aplikim me provë pagese nga banka', evidence: 'BNK-PROVË-008 · 20 EUR', date: '1 dhjetor', branch: 'Tetovë' },
    { id: 'VER-KS-021', tenant: 'tenant_ks', title: 'Aplikim me dëftesë arkëtimi', evidence: 'ARK-PROVË-KS-021 · 20 EUR', date: '2 dhjetor', branch: 'Prishtinë' }
  ];
  var duplicates = [
    { id: 'DUP-MK-014', tenant: 'tenant_mk', title: 'Dy aplikime nga e njëjta listë', first: 'VER-MK-051', second: 'VER-MK-046', signal: 'I njëjti identifikues sintetik, burime të ndryshme' },
    { id: 'DUP-KS-003', tenant: 'tenant_ks', title: 'Dy rreshta të mundshëm për të njëjtin aplikim', first: 'VER-KS-021', second: 'VER-KS-017', signal: 'E njëjta referencë prove' }
  ];
  var commissionRecords = [
    { id: 'KOM-MK-101', tenant: 'tenant_mk', agent: 'Agjenti PROVË-01', period: '2026-11', basis: 'Anëtarësim vjetor · 2 regjistrime', amount: 8, status: 'Llogaritur' },
    { id: 'KOM-MK-102', tenant: 'tenant_mk', agent: 'Agjenti PROVË-02', period: '2026-12', basis: 'Anëtarësim vjetor · 1 regjistrim', amount: 4, status: 'Në shqyrtim' },
    { id: 'KOM-KS-031', tenant: 'tenant_ks', agent: 'Agjenti PROVË-KS-01', period: '2026-12', basis: 'Anëtarësim vjetor · 1 regjistrim', amount: 4, status: 'Në shqyrtim' }
  ];
  var caseLabels = {
    '000142': 'Aksident me automjet',
    '000148': 'Dëm në pronë',
    '000149': 'Bagazh i humbur',
    '000091': 'Rast i përfunduar',
    '000201': 'Kërkesë për shqyrtim',
    '000301': 'Kërkesë për ndihmë'
  };
  var branchLabels = { 'shkup-qender': 'Shkup Qendër', tetove: 'Tetovë', prishtine: 'Prishtinë' };
  var periodLabels = { '2026-11': 'Nëntor 2026', '2026-12': 'Dhjetor 2026' };
  var userLabels = {
    drita: 'Drita Gashi', arsim: 'Arsim Bexheti', ljubica: 'Ljubica Naumova',
    vesa: 'Vesa Morina', 'besnik-ta': 'Besnik Krasniqi', 'review-super': 'Operator i provës'
  };
  var view;
  var ctx;
  var previewOnly;
  var note = '';
  var noteLanguage;
  var problem = false;
  var publicationPending = false;
  var supportDrafts = new Map();

  function esc(value) { return window.Radha.esc(String(value == null ? '' : value)); }

  function read(key, fallback) {
    try { return JSON.parse(sessionStorage.getItem(key) || 'null') || fallback; }
    catch (error) { return fallback; }
  }

  function persist(key, value) {
    try {
      var payload = JSON.stringify(value);
      sessionStorage.setItem(key, payload);
      return sessionStorage.getItem(key) === payload;
    } catch (error) { return false; }
  }

  function identify() {
    if (read('radha-matrix-ctx', null)) return matrix.getCtx();
    if (staff) return matrix.getCtx(matrix.PROFILES.drita);
    if (view === 'configuration') {
      return matrix.getCtx({ key: 'review-super', role: 'super_admin', userId: 'review-super', tenantId: 'tenant_mk' });
    }
    return matrix.getCtx(matrix.PROFILES.vesa);
  }

  function profileSettings() { return previewOnly ? {} : read(profileKey(), {}); }
  function userName() { return profileSettings().name || userLabels[ctx.userId] || 'Profili i provës'; }
  function tenantBranch() { return branchLabels[ctx.branchId] || 'Dega e provës'; }
  function officeKey() { return 'radha-office:' + ctx.tenantId; }
  function profileKey() { return 'radha-office-profile:' + ctx.tenantId + ':' + ctx.userId; }
  function officeState() { return previewOnly ? {} : read(officeKey(), {}); }
  function entryValue(group, id) { return (officeState()[group] || {})[id]; }

  var adminStates = {
    verification: { labels: ['pending', 'verified', 'refused'], unavailable: 'Gjendjet e verifikimeve nuk u lexuan.' },
    duplicates: { labels: ['pending', 'matched', 'separate'], unavailable: 'Gjendjet e dublikatave nuk u lexuan.' },
    cases: { labels: ['submitted', 'review', 'resolved'], unavailable: 'Gjendjet e dosjeve nuk u lexuan.' }
  };

  function isRecord(value) { return value && typeof value === 'object' && !Array.isArray(value); }

  function readAdminState(group) {
    if (previewOnly) return {};
    var raw = sessionStorage.getItem(officeKey());
    var entries = raw === null ? {} : JSON.parse(raw);
    if (!isRecord(entries)) throw new Error(adminStates[group].unavailable);
    if (Object.hasOwn(entries, group) && (!isRecord(entries[group]) || Object.values(entries[group]).some(function (value) {
      return !adminStates[group].labels.includes(value);
    }))) throw new Error(adminStates[group].unavailable);
    return entries;
  }

  function readSupportState() {
    if (previewOnly) return {};
    var raw = sessionStorage.getItem(officeKey());
    var data = raw === null ? {} : JSON.parse(raw);
    if (!isRecord(data) || (Object.hasOwn(data, 'support') && !isRecord(data.support))) {
      throw new Error('Gjendja e kërkesës nuk u lexua.');
    }
    return data;
  }

  function writeSupport(id, value) {
    var data = readSupportState();
    data.support = Object.assign({}, data.support, { [id]: value });
    return persist(officeKey(), data);
  }

  function confirmation(ok, yes, no, language) {
    note = ok ? yes : no || 'Ndryshimi nuk u ruajt. Provoni përsëri.';
    noteLanguage = language;
    problem = !ok;
  }

  function message() {
    return '<p data-office-feedback class="note ' + (problem ? 'note-error' : 'note-ok') + '" role="' +
      (problem ? 'alert' : 'status') + '" tabindex="-1"' + (note && noteLanguage ? ' lang="' + esc(noteLanguage) + '"' : '') +
      (note ? '' : ' hidden') + '>' + esc(note) + '</p>';
  }

  function showFormError(form) {
    var feedback = form.querySelector('[data-office-feedback]');
    showFeedback(feedback);
  }

  function showFeedback(feedback) {
    if (!feedback) return;
    feedback.className = 'note note-error';
    feedback.setAttribute('role', 'alert');
    feedback.textContent = note;
    feedback.hidden = false;
    feedback.focus();
  }

  function options(items, choice) {
    return items.map(function (item) {
      return '<option value="' + esc(item[0]) + '"' + (item[0] === choice ? ' selected' : '') + '>' + esc(item[1]) + '</option>';
    }).join('');
  }

  function select(name, label, items, choice) {
    return '<label for="office-' + esc(name) + '">' + esc(label) + '<select class="input" name="' + esc(name) +
      '" id="office-' + esc(name) + '">' + options(items, choice) + '</select></label>';
  }

  function button(label, name, value, secondary) {
    return '<button class="btn' + (secondary ? '' : ' btn-pri') + '" type="submit"' +
      (name ? ' name="' + esc(name) + '" value="' + esc(value) + '"' : '') + '>' + esc(label) + '</button>';
  }

  function link(label, href) {
    return '<a href="' + esc(href) + '">' + esc(label) + '</a>';
  }

  function sectionLink(id, ref) {
    return '#' + id + (ref ? '?id=' + encodeURIComponent(ref) : '');
  }

  function stateId() {
    var separator = location.hash.indexOf('?');
    if (separator < 0) return null;
    var matches = new URLSearchParams(location.hash.slice(separator + 1)).getAll('id');
    return matches.length === 1 ? matches[0] : '';
  }

  function record(pairs) {
    return '<dl class="office-record">' + pairs.map(function (row) {
      return '<dt>' + esc(row[0]) + '</dt><dd>' + esc(row[1]) + '</dd>';
    }).join('') + '</dl>';
  }

  function table(heading, cols, rows) {
    if (!rows.length) return '<p class="note" role="status">Asnjë rezultat për këtë përzgjedhje.</p>';
    var wrapper = staff ? 'class="tbl-wrap office-table"' : 'class="tbl-wrap" data-reflow-table';
    return '<div ' + wrapper + '><table class="q"><caption class="vh">' + esc(heading) +
      '</caption><thead><tr>' + cols.map(function (col) { return '<th scope="col">' + esc(col) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.map(function (row) {
        return '<tr>' + row.map(function (cell, index) { return '<td data-l="' + esc(cols[index]) + '">' + cell + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function metrics(pairs) {
    return '<div class="office-summary">' + pairs.map(function (item) {
      return '<section class="card"><span>' + esc(item[0]) + '</span><strong class="office-total num">' + esc(item[1]) + '</strong></section>';
    }).join('') + '</div>';
  }

  function toolbar(markup) {
    return '<form class="office-toolbar" data-office-action="filter" aria-label="Filtrat">' + markup +
      button('Zbato filtrat', null, '', true) + '</form>';
  }

  function decline(reason) {
    return '<p class="note note-warn" role="status">' + esc(reason) + '</p><p>' +
      link('Kthehu te matrica e roleve', 'kalimi-b.html') + '</p>';
  }

  function allowed() {
    if (staff) return ctx.role === 'staff' ||
      (ctx.role === 'branch_manager' && (view === 'support' || view === 'support-detail'));
    if (view === 'configuration') return ctx.role === 'super_admin';
    return isAdministrator();
  }

  function isAdministrator() { return ['admin', 'tenant_admin', 'super_admin'].includes(ctx.role); }

  function displayRecords(rows) { return rows.filter(function (row) { return row.tenant === ctx.tenantId; }); }
  function staffRecords() {
    var incoming = window.RadhaMemberAssistance;
    var rows = incoming && !previewOnly ? incoming.officeList().map(function (item) {
      return Object.assign({}, item, { date: RadhaFormat.dateTime(item.createdAt, 'sq') });
    }).concat(supportRecords) : supportRecords;
    return displayRecords(rows).filter(function (row) { return row.branch === ctx.branchId; });
  }

  function periods() { return [['2026-12', 'Dhjetor 2026'], ['2026-11', 'Nëntor 2026']]; }

  function crm() {
    var filter = filters.crm || {};
    var period = filter.period || '2026-12';
    var older = period === '2026-11';
    var mk = ctx.tenantId === 'tenant_mk';
    var branches = staff ? [[ctx.branchId, tenantBranch()]] : mk ?
      [['all', 'Të gjitha degët'], ['shkup-qender', 'Shkup Qendër'], ['tetove', 'Tetovë']] :
      [['all', 'Të gjitha degët'], ['prishtine', 'Prishtinë']];
    var branch = filter.branch || branches[0][0];
    var snapshots = mk ? [
      ['shkup-qender', older ? 15 : 9, older ? 12 : 6, older ? 2 : 1],
      ['tetove', older ? 8 : 5, older ? 7 : 4, 1]
    ] : [['prishtine', older ? 11 : 6, older ? 8 : 4, older ? 2 : 1]];
    var shown = snapshots.filter(function (row) { return branch === 'all' || row[0] === branch; });
    var sums = shown.reduce(function (total, row) {
      return [total[0] + row[1], total[1] + row[2], total[2] + row[3]];
    }, [0, 0, 0]);
    return toolbar(select('period', 'Periudha', periods(), period) + select('branch', 'Dega', branches, branch)) +
      metrics([['Ndjekje të regjistruara', sums[0]], ['Kontakte të kryera', sums[1]], ['Ndjekje me vonesë', sums[2]]]) +
      table('Ndjekjet sipas degës', ['Dega', 'Regjistruar', 'Përfunduar', 'Me vonesë'], shown.map(function (row) {
        return [esc(branchLabels[row[0]]), esc(row[1]), esc(row[2]), esc(row[3])];
      }));
  }

  function currentSupport(row) {
    var fallback = { status: row.status, owner: row.owner };
    if (window.RadhaMemberAssistance.isRequestId(row.id)) return assistance.read(row.id, fallback);
    try {
      var saved = (readSupportState().support || {})[row.id];
      var previous = typeof saved === 'string' ? { status: saved, owner: row.owner } :
        saved === undefined ? fallback : saved;
      if (!isRecord(previous) || !['open', 'accepted', 'closed'].includes(previous.status)) {
        return { status: 'unavailable' };
      }
      return assistance.isPlanned(row.id) ? assistance.read(row.id, previous) : previous;
    } catch (_) {
      return { status: 'unavailable' };
    }
  }

  function supportState(row) { return currentSupport(row).status; }

  function supportError(message) {
    return '<p class="note note-error" role="alert">' + esc(message) + '</p>' +
      '<p><button class="btn" type="button" data-office-retry>Provo përsëri</button> · ' +
      link('Kthehu te kërkesat për asistencë', '#support') + '</p>';
  }

  function support() {
    var filter = filters.support || {};
    var chosen = filter.status || 'all';
    var urgency = filter.urgency || 'all';
    var rows;
    try {
      rows = staffRecords().filter(function (row) {
        return (chosen === 'all' || supportState(row) === chosen) && (urgency === 'all' || row.urgency === urgency);
      });
    } catch (_) { return supportError('Lista e kërkesave për asistencë nuk u lexua.'); }
    var labels = [['all', 'Të gjitha'], ['open', 'Të hapura'], ['accepted', 'Në punë'], ['closed', 'Të mbyllura']];
    return toolbar(select('status', 'Gjendja', labels, chosen) +
      select('urgency', 'Përparësia', [['all', 'Të gjitha'], ['Me përparësi', 'Me përparësi'], ['E zakonshme', 'E zakonshme']], urgency)) +
      table('Kërkesat për asistencë', ['Referenca', 'Tema', 'Përparësia', 'Gjendja', 'Veprimi'], rows.map(function (row) {
        return [esc(row.id), esc(row.title), esc(row.urgency), esc(statusText[supportState(row)]),
          link('Hap ' + row.id, sectionLink('support-detail', row.id))];
      }));
  }

  function supportDetail() {
    var id = stateId();
    if (id === null && !previewOnly) return '<p class="note">Zgjidhni kërkesën nga lista e asistencës.</p>' +
      '<p>' + link('Hap listën e kërkesave për asistencë', '#support') + '</p>';
    var rows;
    try { rows = staffRecords(); } catch (_) { return supportError('Gjendja e kërkesës nuk u lexua.'); }
    var row = id === null ? rows[0] : rows.find(function (item) { return item.id === id; });
    if (!row) return '<p class="note note-warn" role="status">Kërkesa nuk është e disponueshme për këtë degë.</p>' +
      '<p>' + link('Kthehu te kërkesat për asistencë', '#support') + '</p>';
    var saved = currentSupport(row);
    var planned = assistance.isPlanned(row.id);
    if (saved.status === 'unavailable') {
      return supportError('Gjendja e kërkesës nuk u lexua.');
    }
    var showPrivate = saved.owner === ctx.userId || saved.coordinator === ctx.userId || ctx.role === 'branch_manager';
    var details = [['Referenca', row.id], ['Gjendja', statusText[saved.status]], ['Mënyra e kontaktit', row.channel],
      ['Mbërriti', row.date], ['Veprimi i radhës', planned && saved.status !== 'open' ?
        assistance.nextStep(saved) : saved.status === 'closed' ? 'Asnjë veprim i hapur.' : row.next]];
    if (saved.owner) details.push(['Përgjegjësi', userLabels[saved.owner]]);
    if (saved.memberId && (saved.status === 'open' || showPrivate)) {
      details.push(['Kërkesa e anëtarit', saved.description], ['Telefoni i lënë për kontakt', saved.phone]);
      if (saved.caseRef && !saved.ref) details.push(['Dosja e sugjeruar nga anëtari', saved.caseRef]);
      if (saved.publicUpdate) details.push(['Përditësimi i ndarë me anëtarin', saved.publicUpdate]);
    }
    if (saved.reason && (!planned || showPrivate)) details.push(['Mbyllja', saved.reason]);
    if (planned) details = details.concat(assistance.details(saved, ctx, showPrivate));
    var dossierHref = planned && showPrivate && saved.ref ? assistance.dossierHref(saved.ref, ctx) : '';
    var dossierLink = dossierHref ? '<p>' + link('Hap dosjen ' + saved.ref, dossierHref) + '</p>' : '';
    var action = '';
    if (ctx.role === 'staff' && saved.status === 'open') {
      action = planned && !assistance.hasProfile() ?
        '<p>' + link('Zgjidhni profilin e stafit për të vazhduar', 'kalimi-b.html#matrix-switcher') + '</p>' :
        decision('support', row.id, 'Prano kërkesën', 'accepted');
    } else if (ctx.role === 'staff' && saved.status === 'accepted' &&
        (saved.owner === ctx.userId || (planned && assistance.canRecordFieldOutcome(saved, ctx)))) {
      action = planned ? assistance.controls(row.id, saved, ctx, esc) :
        '<form class="flow office-form" data-office-action="support" data-entry="' + esc(row.id) + '">' +
        '<div class="field"><label for="office-support-reason">Arsyeja e mbylljes</label><textarea class="input" id="office-support-reason" name="reason" required rows="2" maxlength="250">' +
        '</textarea></div><div>' + button('Mbyll kërkesën', 'decision', 'closed') + '</div></form>';
    }
    return '<p>' + link('Kthehu te kërkesat për asistencë', '#support') + '</p>' +
      '<section class="card office-copy"><h2>' + esc(row.title) + '</h2>' +
      record(details) + dossierLink + '</section>' + message() + action;
  }

  function decision(group, item, title, value) {
    return '<form class="office-toolbar" data-office-action="' + esc(group) + '" data-entry="' + esc(item) + '">' +
      button(title, 'decision', value) + '</form>';
  }

  function analytics() {
    var filter = filters.analytics || {};
    var period = filter.period || '2026-12';
    var region = ctx.tenantId === 'tenant_ks' ? 2 : 4;
    var factor = period === '2026-11' ? 2 : 1;
    var records = [
      ['Automjet', region * factor, region * factor - 1],
      ['Pronë', (region - 1) * factor, 1],
      ['Udhëtim', factor, 1]
    ];
    var total = records.reduce(function (sum, row) { return [sum[0] + row[1], sum[1] + row[2]]; }, [0, 0]);
    return toolbar(select('period', 'Periudha', periods(), period)) +
      metrics([['Kërkesa të regjistruara', total[0]], ['Kërkesa të mbyllura', total[1]], ['Kërkesa në punë', total[0] - total[1]]]) +
      table('Kërkesat sipas llojit', ['Lloji', 'Regjistruar', 'Mbyllur'], records.map(function (row) { return row.map(esc); }));
  }

  function reviewList(group, rows, intro, evidence) {
    var stateFilter = filters[view] && filters[view].status || 'pending';
    var isVerification = group === 'verification';
    var outcomes = isVerification ? [['verified', 'E verifikuar'], ['refused', 'E refuzuar']] :
      [['matched', 'E shënuar si dublikatë'], ['separate', 'Të mbajtura veçmas']];
    var states = [['pending', 'Në pritje']].concat(outcomes, [['all', 'Të gjitha']]);
    var scope = displayRecords(rows).filter(function (row) {
      return stateFilter === 'all' || (entryValue(group, row.id) || 'pending') === stateFilter;
    });
    var selected = stateId();
    var details = selected ? displayRecords(rows).find(function (row) { return row.id === selected; }) : null;
    var markup = '<p class="office-copy">' + esc(intro) + '</p><p>' + (isVerification ?
      link('Shiko dublikatat', '#duplicates') : link('Kthehu te verifikimet', '#verification')) + '</p>';
    markup += toolbar(select('status', 'Gjendja', states, stateFilter));
    markup += table(titles[view], ['Referenca', 'Përshkrimi', 'Gjendja', 'Veprimi'], scope.map(function (row) {
      return [esc(row.id), esc(row.title), esc(statusText[entryValue(group, row.id) || 'pending']), link('Shqyrto ' + row.id, sectionLink(group, row.id))];
    }));
    if (!details) return markup + (selected !== null ? decline('Regjistrimi nuk është i disponueshëm për këtë entitet.') : '');
    var state = entryValue(group, details.id) || 'pending';
    markup += '<section class="card office-copy" aria-labelledby="office-review-title">' +
      '<h2 id="office-review-title">' + esc(details.id) + ' · ' + esc(details.title) + '</h2>' +
      record(evidence(details).concat([['Gjendja', statusText[state]]])) + message();
    if (state === 'pending') {
      var choices = isVerification ? (details.exampleOnly
        ? [['verified', 'Konfirmo verifikimin e provës'], ['refused', 'Refuzo aplikimin e provës']]
        : [['verified', 'Konfirmo verifikimin'], ['refused', 'Refuzo aplikimin']]) :
        [['matched', 'Shëno si dublikatë'], ['separate', 'Mbaji veçmas']];
      markup += '<form class="office-toolbar" data-office-action="' + group + '" data-entry="' + esc(details.id) + '">' +
        button(choices[0][1], 'decision', choices[0][0]) + button(choices[1][1], 'decision', choices[1][0], true) + '</form>';
    }
    return markup + '</section>';
  }

  function verification() {
    return reviewList('verification', verifications, 'Krahasoni të dhënat e aplikimit me provën e pagesës para vendimit.', function (row) {
      if (row.exampleOnly) return [['Dega', row.branch], ['Shembull prove pagese', row.evidence],
        ['Data e skenarit', row.date], ['Veprimi', 'Verifikimi është simulim. Gjendjen e pagesës e lexoni te arka.']];
      return [['Dega', row.branch], ['Prova e pagesës', row.evidence], ['Regjistruar', row.date]];
    });
  }

  function duplicateReview() {
    return reviewList('duplicates', duplicates, 'Krahasoni aplikimet e mundshme të dyfishta. Vendimi i provës ruhet pa bashkuar llogari.', function (row) {
      return [['Aplikimi i parë', row.first], ['Aplikimi i dytë', row.second], ['Përputhja', row.signal]];
    });
  }

  function commissions() {
    var period = filters.commissions && filters.commissions.period || 'all';
    var rows = displayRecords(commissionRecords).filter(function (row) { return period === 'all' || row.period === period; });
    var amount = rows.reduce(function (sum, row) { return sum + row.amount; }, 0);
    return toolbar(select('period', 'Periudha', [['all', 'Të gjitha periudhat']].concat(periods()), period)) +
      metrics([['Komisionet e regjistruara', rows.length], ['Shuma e llogaritur', amount + ' EUR']]) +
      table('Komisionet sipas periudhës', ['Referenca', 'Agjenti', 'Periudha', 'Baza', 'Shuma', 'Gjendja'], rows.map(function (row) {
        return [row.id, row.agent, periodLabels[row.period], row.basis, row.amount + ' EUR', row.status].map(esc);
      }));
  }

  function allCases() {
    var submitted = previewOnly ? [] : matrix.readSubmissions?.(false) || read('radha-submitted', []);
    var submissions = Array.isArray(submitted) ? submitted : [submitted];
    var records = new Map(Object.values(matrix.CASES).map(function (row) { return [row.ref, row]; }));
    submissions.forEach(function (row) {
      if (!row || typeof row.ref !== 'string' || !row.ref) return;
      var original = records.get(row.ref);
      var tenant = row.tenantId || 'tenant_mk';
      if (original && original.tenantId !== tenant) return;
      records.set(row.ref, {
        ref: row.ref,
        tenantId: tenant,
        branchId: row.branchId || (original && original.branchId) || (tenant === 'tenant_ks' ? 'prishtine' : 'shkup-qender'),
        assignedStaffId: row.assignedStaffId || (original && original.assignedStaffId) || (tenant === 'tenant_ks' ? 'besnik' : 'drita'),
        state: 'submitted',
        title: row.title
      });
    });
    return Array.from(records.values()).filter(function (row) { return row.tenantId === ctx.tenantId; });
  }

  function caseState(row) {
    if (approvedCaseUpdate(row.ref).value) return 'review';
    return entryValue('cases', row.ref) || (row.state === 'closed' ? 'resolved' : row.state);
  }

  function approvedCaseUpdate(ref) {
    var publication = window.RadhaCasePublication;
    if (previewOnly || !publication || !publication.canPublish(ref)) return {};
    try { return { value: publication.readForOffice(ref) }; }
    catch (_) { return { error: true }; }
  }

  var publicationCopy = {
    sq: {
      heading: 'Përditësimi për agjentin',
      context: 'Agjenti i lidhur me dosjen sheh fazën «Në shqyrtim» dhe datën e përditësimit të radhës.',
      receipt: 'Agjenti sheh «Në shqyrtim» dhe datën ',
      date: 'Data e përditësimit të radhës',
      approve: 'Mirato përditësimin për agjentin',
      revise: 'Ruaj datën e re për agjentin',
      approved: 'Përditësimi për agjentin u miratua.',
      unavailable: 'Përditësimi i miratuar nuk u lexua.',
      invalidDate: 'Zgjidhni një datë të vlefshme për përditësimin e radhës.',
      notConfirmed: 'Publikimi nuk u konfirmua. Data mbetet në formular për riprovë.',
      conflict: 'Data e miratuar ndryshoi ndërkohë. Rishikoni datën e publikuar para se të ruani draftin.',
      reviewLatest: 'E rishikova datën e publikuar'
    },
    mk: {
      heading: 'Ажурирање за агентот',
      context: 'Агентот поврзан со предметот ги гледа фазата „Во разгледување“ и датумот на следното ажурирање.',
      receipt: 'Агентот ја гледа фазата „Во разгледување“ и датумот ',
      date: 'Датум на следното ажурирање',
      approve: 'Одобри го ажурирањето за агентот',
      revise: 'Зачувај го новиот датум за агентот',
      approved: 'Ажурирањето за агентот е одобрено.',
      unavailable: 'Одобреното ажурирање не можеше да се прочита.',
      invalidDate: 'Изберете важечки датум за следното ажурирање.',
      notConfirmed: 'Објавувањето не е потврдено. Датумот останува во формуларот за повторен обид.',
      conflict: 'Одобрениот датум се промени во меѓувреме. Проверете го објавениот датум пред да го зачувате нацртот.',
      reviewLatest: 'Го проверив објавениот датум'
    },
    en: {
      heading: 'Update for the agent',
      context: 'The agent linked to this case sees the “Under review” stage and the date of the next update.',
      receipt: 'The agent sees “Under review” and the date ',
      date: 'Date of the next update',
      approve: 'Approve the update for the agent',
      revise: 'Save the new date for the agent',
      approved: 'The update for the agent was approved.',
      unavailable: 'The approved update could not be read.',
      invalidDate: 'Choose a valid date for the next update.',
      notConfirmed: 'Publication was not confirmed. The date stays in the form so you can try again.',
      conflict: 'The approved date changed in the meantime. Review the published date before saving your draft.',
      reviewLatest: 'I reviewed the published date'
    }
  };

  function casePublicationLocale() {
    return window.Radha.communicationLocale?.() || 'sq';
  }

  function casePublicationForm(row, current) {
    var publication = window.RadhaCasePublication;
    if (previewOnly || !publication || !publication.canPublish(row.ref)) return '';
    var approved = approvedCaseUpdate(row.ref);
    var date = approved.value?.nextUpdateDate || '';
    var language = casePublicationLocale();
    var copy = publicationCopy[language] || publicationCopy.en;
    var result = approved.error ? '<p lang="' + esc(language) + '" role="alert">' + esc(copy.unavailable) + '</p>' :
      date ? '<p>' + esc(copy.receipt) + '<time datetime="' + esc(date) + '">' +
        esc(window.Radha.F.date(date, language)) + '</time>.</p>' : '';
    if (current !== 'review') return result;
    return '<section class="card office-form" lang="' + esc(language) + '" aria-labelledby="office-case-publication-heading">' +
      '<h2 id="office-case-publication-heading">' + esc(copy.heading) + '</h2>' + result +
      '<form class="flow" id="office-case-publication" data-office-action="case-publication" data-entry="' +
      esc(row.ref) + '" data-publication-revision="' + esc(approved.value?.revision || 0) + '" novalidate><p>' + esc(copy.context) + '</p>' +
      '<div class="field"><label for="office-case-next-update">' + esc(copy.date) + '</label>' +
      '<input class="input" id="office-case-next-update" name="date" type="date" required value="' +
      esc(date) + '"></div><p data-office-feedback class="note note-error" tabindex="-1" hidden></p><div>' +
      '<button class="btn" type="button" data-publication-review hidden>' + esc(copy.reviewLatest) + '</button> ' +
      button(date ? copy.revise : copy.approve) + '</div></form></section>';
  }

  function caseName(row) {
    return row.title || caseLabels[row.ref.split('-').pop()] || 'Kërkesë për shqyrtim';
  }

  function claims() {
    var filter = filters.claims || {};
    var stage = filter.status || 'all';
    var q = (filter.query || '').trim().toLowerCase();
    var rows = allCases().filter(function (row) {
      return (stage === 'all' || stage === caseState(row)) &&
        (!q || (row.ref + ' ' + caseName(row)).toLowerCase().includes(q));
    });
    return toolbar('<label for="office-query">Referenca ose lloji<input class="input" type="search" name="query" id="office-query" autocomplete="off" value="' +
      esc(filter.query || '') + '"></label>' + select('status', 'Gjendja', [['all', 'Të gjitha'], ['submitted', 'Paraqitur'],
      ['review', 'Në shqyrtim'], ['resolved', 'Mbyllur']], stage)) +
      table('Dosjet e administratorit', ['Referenca', 'Lloji', 'Dega', 'Gjendja', 'Veprimi'], rows.map(function (row) {
        return [esc(row.ref), esc(caseName(row)), esc(branchLabels[row.branchId]), esc(statusText[caseState(row)]),
          link('Hap ' + row.ref, sectionLink('claim-detail', row.ref))];
      }));
  }

  function claimDetail() {
    var id = stateId();
    if (!id) return '<p class="note" role="status">Zgjidhni një dosje për të parë hollësitë.</p><p>' +
      link('Shiko listën e dosjeve', '#claims') + '</p>';
    var row = allCases().find(function (item) { return item.ref === id; });
    if (!row) return '<p class="note note-warn" role="status">Dosja nuk është e disponueshme për këtë entitet.</p><p>' +
      link('Shiko listën e dosjeve', '#claims') + '</p>';
    var current = caseState(row);
    var handover = !previewOnly && (matrix.readHandover ? matrix.readHandover(row.ref) : read('radha-handover-' + row.ref, null));
    var accepted = handover && handover.accepted === true;
    var handoverOwner = handover && (accepted ? userLabels[handover.toId] || handover.to :
      userLabels[handover.fromId] || handover.from);
    var owner = handoverOwner || userLabels[row.assignedStaffId] || 'Stafi i caktuar';
    var next = handover && (accepted ? handover.next : handover.ownerNext);
    var details = [['Referenca', row.ref], ['Gjendja', statusText[current]], ['Dega', branchLabels[row.branchId]],
      ['Përgjegjësi i regjistruar', owner]];
    if (next) details.push(['Hapi i radhës', next]);
    return '<p>' + link('Kthehu te dosjet e administratorit', '#claims') + '</p>' +
      '<section class="card office-copy"><h2>' + esc(caseName(row)) + '</h2>' + record(details) + '</section>' + message() +
      (current === 'submitted' ? decision('cases', row.ref, 'Kalo në shqyrtim', 'review') : '') +
      casePublicationForm(row, current);
  }

  function account() {
    var account = profileSettings();
    return '<section class="card office-form"><h2>Profili im</h2><form class="flow" data-office-action="account">' + message() +
      '<div class="field"><label for="office-name">Emri që shfaqet</label><input class="input" type="text" maxlength="70" required autocomplete="nickname" id="office-name" name="name" value="' +
      esc(account.name || userName()) + '"></div><div class="field">' +
      select('language', 'Gjuha e njoftimeve', [['sq', 'Shqip'], ['mk', 'Maqedonisht'], ['en', 'Anglisht']], account.language || 'sq') +
      '</div><label class="office-check"><input type="checkbox" name="reminders"' + (account.reminders ? ' checked' : '') +
      '>Dua rikujtimet e punës</label><div>' + button('Ruaj cilësimet') + '</div></form></section>' +
      '<section class="card office-form"><h2>Fjalëkalimi</h2><p>Përdorni vetëm fjalëkalime të sajuara për këtë ushtrim.</p>' +
      '<form class="flow" data-office-action="password"><p class="note" aria-live="polite" data-office-password-feedback></p>' +
      '<div class="field"><label for="office-old-password">Fjalëkalimi aktual i provës</label><input class="input" id="office-old-password" name="current" type="password" autocomplete="off" required></div>' +
      '<div class="field"><label for="office-new-password">Fjalëkalimi i ri i provës</label><input class="input" id="office-new-password" name="next" type="password" autocomplete="off" minlength="8" required></div>' +
      '<div class="field"><label for="office-confirm-password">Përsëritni fjalëkalimin e ri</label><input class="input" id="office-confirm-password" name="match" type="password" autocomplete="off" required></div>' +
      '<div>' + button('Provo ndryshimin e fjalëkalimit') + '</div></form>' +
      '<p>' + link('Hap rikuperimin e fjalëkalimit', 'member-join.html?skenar=sherbim#forgot') + '</p></section>';
  }

  function configuration() {
    var state = previewOnly ? {} : read('radha-office-platform-switches', {});
    var intake = state.intake === true;
    var sales = state.sales === true;
    return '<p class="office-copy">Ndryshimet këtu vlejnë vetëm për këtë demonstrim.</p>' +
      '<section class="card office-form"><h2>Hyrja dhe shitjet</h2><form class="flow" data-office-action="configuration">' +
      message() + '<label class="office-check"><input type="checkbox" name="intake"' + (intake ? ' checked' : '') + '>Hyrja publike e hapur në simulim</label>' +
      '<label class="office-check"><input type="checkbox" name="sales"' + (sales ? ' checked' : '') + '>Shitjet e reja të hapura në simulim</label>' +
      '<div class="field"><label for="office-reason">Arsyeja e ndryshimit</label><textarea class="input" id="office-reason" name="reason" required rows="3" maxlength="250"></textarea></div>' +
      '<div>' + button('Ruaj konfigurimin') + '</div></form></section>' +
      (state.reason ? '<section class="card office-copy"><h2>Vendimi i fundit</h2>' + record([['Arsyeja', state.reason]]) + '</section>' : '');
  }

  var content = {
    crm: crm, support: support, 'support-detail': supportDetail, settings: account,
    analytics: analytics, verification: verification, duplicates: duplicateReview,
    commissions: commissions, claims: claims, 'claim-detail': claimDetail, account: account,
    configuration: configuration
  };

  function adminStatusGroup() {
    if (view === 'claims' || view === 'claim-detail') return 'cases';
    return Object.hasOwn(adminStates, view) ? view : null;
  }

  function viewContent() {
    var group = !staff && adminStatusGroup();
    if (group) {
      try { readAdminState(group); } catch (error) {
        return '<p class="note note-error" role="alert">' + esc(adminStates[group].unavailable) +
          ' Gjendjet nuk mund të përditësohen derisa të lexohen.</p>' +
          '<p><button class="btn" type="button" data-office-retry>Provo përsëri</button></p>';
      }
    }
    return content[view]();
  }

  function navigation() {
    if (staff ? !allowed() : !isAdministrator()) return '<nav class="d-side" aria-label="' +
      (staff ? 'Puna e stafit' : 'Administrimi') + '">' +
      link('Matrica e roleve', 'kalimi-b.html#matrix-switcher') + '</nav>';
    var navSettings = staff ? 'settings' : 'account';
    var keys = staff ? ['crm', 'support', navSettings] :
      ['crm', 'analytics', 'verification', 'duplicates', 'commissions', 'claims', navSettings, 'configuration'];
    if (staff && ctx.role === 'branch_manager') keys = ['support'];
    if (!staff && ctx.role !== 'super_admin') keys = keys.filter(function (key) { return key !== 'configuration'; });
    var active = view === 'support-detail' ? 'support' : view === 'claim-detail' ? 'claims' : view;
    return '<nav class="d-side" aria-label="' + (staff ? 'Puna e stafit' : 'Administrimi') + '">' +
      '<a class="wordmark" href="kalimi-b.html">Interdomestik</a>' +
      '<button class="btn btn-s office-nav-toggle" type="button" aria-expanded="false" aria-controls="office-links">Menuja e seksioneve</button>' +
      '<div class="office-links" id="office-links">' +
      '<a href="' + (staff ? 'staff-queue.html' : 'administratori.html') + '"><span>' + (staff ? 'Radha e stafit' : 'Puna e radhës') + '</span></a>' +
      keys.map(function (key) {
        return '<a href="#' + key + '"' + (key === active ? ' aria-current="page"' : '') + '><span>' + esc(titles[key]) + '</span></a>';
      }).join('') + '<a href="kalimi-b.html"><span>Kalimi B</span></a></div></nav>';
  }

  function render(focus) {
    var next = location.hash.slice(1).split('?')[0];
    view = Object.hasOwn(titles, next) ? next : 'crm';
    ctx = identify();
    previewOnly = !read('radha-matrix-ctx', null);
    var canView = allowed();
    var title = canView ? titles[view] : 'Qasja nuk lejohet';
    var markup = canView ? viewContent() : decline('Nuk keni qasje në këtë pamje për rolin aktiv.');
    if (canView && previewOnly) markup = '<p class="note" role="status"><strong>Vetëm për rishikim.</strong> ' +
      link('Zgjidhni një profil te matrica e roleve', 'kalimi-b.html#matrix-switcher') + ' për të bërë ndryshime.</p>' + markup;
    mount.innerHTML = '<div class="desk office-workspace">' + navigation() +
      '<main class="d-main"><header class="d-head"><div><h1 id="office-title" tabindex="-1">' + esc(title) + '</h1>' +
      (canView ? '<p class="sub">' + esc(userName()) + ' · ' + esc(tenantBranch()) + ' · Prototip</p>' : '') +
      '</div></header><div class="pad flow">' + markup + '</div></main></div>';
    if (!staff) window.Radha.hydrate(mount);
    if (staff && !previewOnly) restoreSupportDraft();
    if (previewOnly) mount.querySelectorAll('form[data-office-action]:not([data-office-action="filter"]) :is(input,select,textarea,button)').forEach(function (control) {
      control.disabled = true;
    });
    window.Radha.title(title + ' · Radha', !canView);
    if (focus) document.getElementById('office-title').focus();
  }

  function refreshContext() {
    matrix.syncProfile();
    var next = identify();
    if (next.userId === ctx.userId && next.tenantId === ctx.tenantId && next.branchId === ctx.branchId && next.role === ctx.role &&
        previewOnly === !read('radha-matrix-ctx', null)) return false;
    filters = {};
    note = '';
    problem = false;
    supportDrafts.clear();
    render(true);
    return true;
  }

  function submitPassword(form, data) {
    var output = form.querySelector('[data-office-password-feedback]');
    var newPassword = String(data.get('next') || '');
    var ok = !!data.get('current') && newPassword.length >= 8 && newPassword === data.get('match');
    output.textContent = ok ? 'Simulimi i ndryshimit të fjalëkalimit përfundoi.' : 'Shkruani fjalëkalimin aktual të provës dhe përsëritni saktë fjalëkalimin e ri me së paku tetë shenja.';
    output.className = 'note ' + (ok ? 'note-ok' : 'note-error');
    output.tabIndex = -1;
    output.focus();
    if (ok) form.reset();
  }

  function submitSupport(id, decision, formData, form) {
    if (!id || id !== stateId() || ctx.role !== 'staff') return false;
    try {
      var row = staffRecords().find(function (request) { return request.id === id; });
      if (!row) return false;
      var current = currentSupport(row);
      if (assistance.isPlanned(id)) {
        assistance.save(id, current, decision, formData, ctx, 'staff-workspace.html' + sectionLink('support-detail', id));
        confirmation(true, {
          accepted: 'Kërkesa u pranua. Zgjidhni ndërhyrjen.',
          plan: 'Ndërhyrja u regjistrua në simulim.',
          outcome: 'Rezultati i ndërhyrjes u ruajt.',
          closed: 'Kërkesa u mbyll.'
        }[decision]);
      } else if (current.status === 'open' && decision === 'accepted') {
        confirmation(writeSupport(id, { status: 'accepted', owner: ctx.userId }), 'Vendimi u ruajt në këtë provë.');
      } else if (current.status === 'accepted' && current.owner === ctx.userId && decision === 'closed') {
        var reason = String(formData.get('reason') || '').trim();
        if (!reason) throw new Error('Shkruani arsyen e mbylljes.');
        confirmation(writeSupport(id, { status: 'closed', owner: ctx.userId, reason: reason }), 'Vendimi u ruajt në këtë provë.');
      } else {
        throw new Error('Gjendja e kërkesës ndryshoi. Hapeni përsëri nga lista.');
      }
    } catch (error) {
      confirmation(false, '', error.message);
    }
    if (problem) {
      showFeedback(form.querySelector('[data-support-feedback]') || mount.querySelector('[data-office-feedback]'));
      return false;
    }
    supportDrafts.delete(supportDraftKey(form));
    return true;
  }

  function submitAdminDecision(action, id, decision) {
    var group = adminStatusGroup();
    if (!group || action !== group || !id || id !== stateId()) return;
    try {
      var state = readAdminState(group);
      var entries = state[group] || {};
      if (group === 'cases') {
        var row = allCases().find(function (item) { return item.ref === id; });
        if (!row || caseState(row) !== 'submitted' || decision !== 'review') return;
      } else {
        var records = group === 'verification' ? verifications : duplicates;
        if (!displayRecords(records).some(function (item) { return item.id === id; }) ||
            (entries[id] || 'pending') !== 'pending' || decision === 'pending' || !adminStates[group].labels.includes(decision)) return;
      }
      entries[id] = decision;
      state[group] = entries;
      confirmation(persist(officeKey(), state), 'Vendimi u ruajt në këtë provë.');
    } catch (error) {
      confirmation(false, '', adminStates[group].unavailable);
    }
  }

  function publicationForm() {
    return mount.querySelector('#office-case-publication');
  }

  function setPublicationBusy(form) {
    if (!form) return;
    form.elements.date.readOnly = publicationPending;
    form.querySelector('button[type="submit"]').disabled = publicationPending;
    form.querySelector('[data-publication-review]').disabled = publicationPending;
  }

  function submitPublication(form, date) {
    var ref = form.dataset.entry;
    if (staff || view !== 'claim-detail' || ref !== stateId() || publicationPending) return;
    var publisher = ctx.userId;
    var revision = form.dataset.publicationRevision;
    var language = casePublicationLocale();
    var copy = publicationCopy[language] || publicationCopy.en;
    function settle(error) {
      publicationPending = false;
      if (refreshContext() || view !== 'claim-detail' || ref !== stateId() || ctx.userId !== publisher) return;
      var current = publicationForm();
      if (!current) return;
      setPublicationBusy(current);
      if (error?.code === 'publication-conflict') {
        refreshAdminCaseView(false, { date: date, revision: revision });
        return;
      }
      if (error) {
        confirmation(false, '', !form.elements.date.validity.valid || !date ? copy.invalidDate : copy.notConfirmed, language);
        showFormError(current);
        return;
      }
      confirmation(true, copy.approved, undefined, language);
      render(false);
      mount.querySelector('[data-office-feedback]:not([hidden])')?.focus();
    }
    publicationPending = true;
    setPublicationBusy(form);
    try {
      var result = window.RadhaCasePublication.publishReview(ref, date, Number(revision));
      if (result?.then) result.then(function () { settle(); }, settle);
      else settle();
    } catch (error) { settle(error); }
  }

  function submit(event) {
    var form = event.target.closest('[data-office-action]');
    if (!form) return;
    event.preventDefault();
    var action = form.dataset.officeAction;
    if (refreshContext() || !allowed() || (previewOnly && action !== 'filter')) return;
    var data = new FormData(form);
    if (action === 'password') {
      submitPassword(form, data);
      return;
    }
    var submitter = event.submitter;
    var decision = submitter && submitter.value;
    if (action === 'filter') {
      filters[view] = Object.fromEntries(data);
      note = '';
      problem = false;
    } else if (action === 'account') {
      var name = String(data.get('name') || '').trim();
      if (!name) {
        confirmation(false, '', 'Shkruani emrin që dëshironi të shfaqet.');
      } else {
        confirmation(persist(profileKey(), { name: name, language: data.get('language'), reminders: data.has('reminders') }), 'Cilësimet u ruajtën në këtë provë.');
      }
      if (problem) {
        showFormError(form);
        return;
      }
    } else if (action === 'support') {
      if (submitSupport(form.dataset.entry, decision, data, form) === false) return;
    } else if (action === 'case-publication') {
      submitPublication(form, String(data.get('date') || ''));
      return;
    } else if (action === 'configuration') {
      var reason = String(data.get('reason') || '').trim();
      confirmation(!!reason && persist('radha-office-platform-switches', { intake: data.has('intake'), sales: data.has('sales'), reason: reason }),
        'Konfigurimi u ruajt në këtë provë.', reason ? undefined : 'Shkruani arsyen e ndryshimit.');
      if (problem) {
        showFormError(form);
        return;
      }
    } else if (!staff && decision) submitAdminDecision(action, form.dataset.entry, decision);
    render(false);
    var feedback = mount.querySelector('[data-office-feedback]:not([hidden])');
    if (feedback) {
      feedback.focus();
    } else {
      document.getElementById('office-title').focus();
    }
  }

  function showFieldIntervention(form) {
    var field = form.querySelector('[data-support-field]');
    if (!field) return;
    field.hidden = form.elements.namedItem('method').value !== 'field';
    field.disabled = field.hidden;
  }

  function supportDraftKey(form) {
    return form.dataset.entry + ':' + form.querySelector('button[type="submit"]').value;
  }

  function supportFields(form) {
    return form.querySelectorAll('input[name], select[name], textarea[name]');
  }

  function rememberSupportDraft() {
    var form = mount.querySelector('form[data-office-action="support"]');
    if (!form || previewOnly) return;
    var fields = Array.from(supportFields(form));
    if (fields.length) supportDrafts.set(supportDraftKey(form), fields.map(function (field) {
      return [field.name, field.value];
    }));
  }

  function restoreSupportDraft() {
    var form = mount.querySelector('form[data-office-action="support"]');
    var values = form && supportDrafts.get(supportDraftKey(form));
    if (!values) return;
    var byName = new Map(values);
    supportFields(form).forEach(function (field) {
      if (!byName.has(field.name)) return;
      var value = byName.get(field.name);
      if (field.tagName !== 'SELECT' || Array.from(field.options).some(function (item) { return item.value === value; })) {
        field.value = value;
      }
    });
    showFieldIntervention(form);
  }

  function refreshSupportView() {
    var active = document.activeElement;
    var focused = mount.contains(active);
    rememberSupportDraft();
    note = '';
    problem = false;
    render(false);
    if (focused) (document.getElementById(active.id) || document.getElementById('office-title')).focus();
  }

  function refreshAdminCaseView(reviewedRevision, submittedDraft) {
    var active = document.activeElement;
    var focused = mount.contains(active);
    var form = publicationForm();
    var field = form?.elements.date;
    var draft = submittedDraft || (field && (field.value !== field.defaultValue || !form.querySelector('[data-publication-review]').hidden)
      ? { date: field.value, revision: form.dataset.publicationRevision } : null);
    var publicationSubmit = active?.closest('#office-case-publication button[type="submit"]');
    note = '';
    problem = false;
    render(false);
    form = publicationForm();
    field = form?.elements.date;
    setPublicationBusy(form);
    if (focused) (document.getElementById(active.id) ||
      (publicationSubmit && mount.querySelector('#office-case-publication button[type="submit"]')) ||
      document.getElementById('office-title')).focus();
    if (!draft || !field) return;
    field.value = draft.date;
    var currentRevision = form.dataset.publicationRevision;
    if (reviewedRevision === currentRevision) { field.focus(); return; }
    if (draft.revision === currentRevision) return;
    form.dataset.publicationRevision = draft.revision;
    var reviewControl = form.querySelector('[data-publication-review]');
    reviewControl.dataset.latestRevision = currentRevision;
    reviewControl.hidden = false;
    var copy = publicationCopy[casePublicationLocale()] || publicationCopy.en;
    var feedback = form.querySelector('[data-office-feedback]');
    feedback.setAttribute('role', 'alert');
    feedback.textContent = copy.conflict;
    feedback.hidden = false;
    if (submittedDraft || reviewedRevision) feedback.focus();
  }

  function start() {
    mount.addEventListener('submit', submit);
    mount.addEventListener('change', function (event) {
      if (event.target.id === 'office-support-method') showFieldIntervention(event.target.form);
    });
    mount.addEventListener('click', function (event) {
      var control = event.target.closest('.office-nav-toggle');
      if (control) control.setAttribute('aria-expanded', control.getAttribute('aria-expanded') !== 'true');
      if (event.target.closest('[data-office-retry]')) render(true);
      var reviewControl = event.target.closest('[data-publication-review]');
      if (reviewControl?.dataset.latestRevision && !publicationPending && !refreshContext()) {
        refreshAdminCaseView(reviewControl.dataset.latestRevision);
      }
    });
    window.addEventListener('storage', function (event) {
      var incoming = window.RadhaMemberAssistance;
      if (!staff) {
        var prefix = window.RadhaCasePublication?.keyPrefix;
        if ((view === 'claim-detail' || view === 'claims') && !refreshContext() &&
            ((prefix && event.key?.startsWith(prefix)) || matrix.handoverChanged?.(event, view === 'claim-detail' ? stateId() : undefined) ||
             (event.storageArea === localStorage && event.key === 'radha-submitted-v2'))) refreshAdminCaseView();
        return;
      }
      if (!incoming || !incoming.changed(event) || refreshContext()) return;
      var id = stateId();
      if (view === 'support' || (view === 'support-detail' && id && event.key.endsWith(':' + id))) refreshSupportView();
    });
    window.addEventListener('hashchange', function () {
      if (staff) rememberSupportDraft();
      note = '';
      problem = false;
      render(true);
    });
    window.addEventListener('pageshow', function (event) {
      if (!event.persisted || refreshContext()) return;
      if (staff && (view === 'support' || view === 'support-detail')) refreshSupportView();
      if (!staff && (view === 'claim-detail' || view === 'claims')) refreshAdminCaseView();
    });
    document.addEventListener('radha:communication-locale', function () {
      if (!staff && view === 'claim-detail' && !refreshContext()) refreshAdminCaseView();
    });
    render(false);
  }

  window.OfficeWorkspace = { start: start };
})();
