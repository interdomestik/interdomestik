(function () {
  const roles = { admin: 'Administrimi', staf: 'Stafi', agjent: 'Agjenti i zyrës' };
  const viewLabels = {
    lista: 'Sponsorët', kompania: 'Profili i kompanisë',
    kontrata: 'Kontrata', punonjesit: 'Lista e punonjësve', detyrat: 'Detyrat e sponsorëve'
  };
  const adminRoles = new Set(['admin', 'tenant_admin', 'super_admin', 'branch_manager']);
  const tenants = { tenant_mk: 'Maqedonia e Veriut', tenant_ks: 'Kosovë' };
  const companies = [
    {
      id: 'drini-logjistika', name: 'Drini Logjistika', registration: 'SP-MK-001',
      tenant: 'tenant_mk', branch: 'shkup-qender', branchName: 'Shkup Qendër', ownerAgentId: 'nita',
      terms: [
        {
          id: '2026', from: '2026-01-01', to: '2026-12-31', effective: true, seats: 4,
          roster: [['Punonjësi MK-01', 'Aktiv'], ['Punonjësja MK-02', 'Në pritje të aktivizimit'],
            ['Punonjësi MK-03', 'Larguar nga programi']]
        },
        {
          id: '2025', from: '2025-01-01', to: '2025-12-31', effective: false, seats: 2,
          roster: [['Punonjësi MK-01', 'Periudhë e përfunduar']]
        }
      ]
    },
    {
      id: 'lisi-studio', name: 'Lisi Studio', registration: 'SP-MK-002',
      tenant: 'tenant_mk', branch: 'shkup-qender', branchName: 'Shkup Qendër', ownerAgentId: null,
      terms: [{ id: '2026', from: '2026-02-01', to: '2027-01-31', effective: true, seats: 2,
        roster: [['Punonjësi MK-04', 'Aktiv']] }]
    },
    {
      id: 'mali-teknik', name: 'Mali Teknik', registration: 'SP-MK-003',
      tenant: 'tenant_mk', branch: 'tetove', branchName: 'Tetovë', ownerAgentId: 'bojan',
      terms: []
    },
    {
      id: 'ura-sherbime', name: 'Ura Shërbime', registration: 'SP-KS-001',
      tenant: 'tenant_ks', branch: 'prishtine', branchName: 'Prishtinë', ownerAgentId: null,
      terms: [{ id: '2026', from: '2026-04-01', to: '2027-03-31', effective: true, seats: 3,
        roster: [['Punonjësja KS-01', 'Aktive'], ['Punonjësi KS-02', 'Në pritje të aktivizimit']] }]
    }
  ];
  const contextKey = 'radha-matrix-ctx';
  const closeLabels = { canceled: 'U anulua', renewing: 'Vazhdon si anëtar individual' };
  const title = document.getElementById('sponsor-title');
  const roleCaption = document.getElementById('sponsor-role');
  const nav = document.getElementById('sponsor-nav');
  const content = document.getElementById('sponsor-content');
  const esc = Radha.esc;
  let activeTaskStorageKey = null;
  let activeAgentListKey = null;
  let searchTimer;

  function identity(query) {
    let profile;
    try {
      const stored = sessionStorage.getItem(contextKey);
      if (stored) profile = JSON.parse(stored);
    } catch {
      return null;
    }
    const requested = query.get('rol');
    if (query.getAll('rol').length > 1 || (requested !== null && !Object.hasOwn(roles, requested))) return null;
    if (profile === undefined) {
      if (!requested) return null;
      const demoAgent = requested === 'agjent' ? window.RadhaMatrix.PROFILES.nita : null;
      return {
        area: requested, tenant: demoAgent?.tenantId || 'tenant_mk', userId: demoAgent?.userId || requested,
        principal: 'demo-' + requested, branch: demoAgent?.branchId || null,
        canTasks: requested !== 'agjent', preview: true
      };
    }
    const known = profile && window.RadhaMatrix.PROFILES[profile.key];
    if (!known || profile.userId !== known.userId || profile.role !== known.role ||
        profile.tenantId !== known.tenantId || profile.branchId !== known.branchId) return null;
    const officeAgent = known.role === 'agent' && known.agentLinkActive === true &&
      profile.agentLinkActive === true && !!known.branchId;
    const area = officeAgent ? 'agjent' : known.role === 'staff' ? 'staf' :
      adminRoles.has(known.role) ? 'admin' : null;
    if (!area || (requested && requested !== area) || !Object.hasOwn(tenants, known.tenantId)) return null;
    if (known.role === 'branch_manager' && !known.branchId) return null;
    return {
      area, tenant: known.tenantId, userId: known.userId, principal: known.userId,
      branch: officeAgent || known.role === 'branch_manager' ? known.branchId : null,
      canTasks: area !== 'agjent' && known.role !== 'branch_manager'
    };
  }

  function canRead(company, actor) {
    if (company.tenant !== actor.tenant) return false;
    if (actor.area === 'agjent' && company.ownerAgentId !== actor.userId) return false;
    return actor.branch === null || company.branch === actor.branch;
  }

  function url(actor, view, company, term) {
    const params = new URLSearchParams({ rol: actor.area });
    if (company) params.set('kompania', company.id);
    if (term) params.set('afati', term.id);
    return 'sponsor-management.html?' + params + '#' + view;
  }

  function link(actor, view, label, company, term, current) {
    return '<a class="btn" href="' + esc(url(actor, view, company, term)) + '"' +
      (view === current ? ' aria-current="page"' : '') + '>' + esc(label) + '</a>';
  }

  function facts(rows) {
    return '<dl class="sponsor-facts">' + rows.map(([term, value]) =>
      '<dt>' + esc(term) + '</dt><dd>' + esc(value) + '</dd>').join('') +
      '</dl>';
  }

  function showDenied(message, actor) {
    nav.hidden = true;
    nav.innerHTML = '';
    title.textContent = 'Pamja nuk është e disponueshme';
    content.innerHTML = '<div class="card flow"><p>' + esc(message) + '</p>' +
      (actor ? link(actor, 'lista', 'Kthehu te sponsorët') :
        '<a class="btn btn-pri" href="kalimi-b.html">Zgjidh profilin e provës</a>') +
      '</div>';
    Radha.title(title.textContent + ' · Sponsorët · Radha (prototip)', false);
  }

  function listView(actor, visible, searchValue = '') {
    content.innerHTML = '<div class="flow">' +
      '<div class="field sponsor-search"><label for="sponsor-search">Kërko kompani</label>' +
      '<input class="input" id="sponsor-search" type="search" autocomplete="off" placeholder="Emri, dega ose referenca"></div>' +
      '<p id="sponsor-search-result" class="muted" role="status"></p>' +
      '<div id="sponsor-list" class="sponsor-grid"></div></div>';
    const input = document.getElementById('sponsor-search');
    const output = document.getElementById('sponsor-search-result');
    const grid = document.getElementById('sponsor-list');
    input.value = searchValue;
    function filter() {
      clearTimeout(searchTimer);
      const lookup = input.value.trim().toLocaleLowerCase('sq');
      const matches = visible.filter(company =>
        [company.name, company.branchName, company.registration].join(' ').toLocaleLowerCase('sq').includes(lookup));
      output.textContent = matches.length === 1 ? '1 kompani' : matches.length + ' kompani';
      grid.innerHTML = matches.length ? matches.map(company =>
        '<article class="card flow"><h2>' + esc(company.name) + '</h2>' +
        facts([['Referenca', company.registration], ['Dega', company.branchName]]) +
        '<a class="sponsor-action-link" href="' + esc(url(actor, 'kompania', company)) +
        '" aria-label="Hap kompaninë ' + esc(company.name) + '">Hap kompaninë</a></article>'
      ).join('') : '<p class="muted">Nuk u gjet asnjë kompani.</p>';
    }
    function queueSearch(event) {
      clearTimeout(searchTimer);
      if (!event.isComposing) searchTimer = setTimeout(filter, 300);
    }
    input.addEventListener('input', queueSearch);
    input.addEventListener('compositionend', queueSearch);
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      filter();
    });
    filter();
  }

  function companyView(actor, company) {
    const officeContact = actor.area === 'agjent' && !actor.preview ?
      '<section class="card flow"><h2>Kontakti me zyrën</h2>' +
      '<p id="sponsor-office-reference">Përmend referencën ' + esc(company.registration) + ' gjatë telefonatës.</p>' +
      '<a class="btn" href="tel:+38920000000" aria-describedby="sponsor-office-reference">Kontakto zyrën për sponsorin</a></section>' : '';
    const terms = company.terms.map(term =>
      '<article class="card flow"><h3>Kontrata ' + esc(term.id) + '</h3>' +
      facts([['Gjendja', term.effective ? 'Aktive' : 'E përfunduar'],
        ['Nga', date(term.from)], ['Deri më', date(term.to)]]) +
      link(actor, 'kontrata', 'Hap kontratën ' + term.id, company, term) + '</article>');
    content.innerHTML = '<div class="flow"><div class="card">' +
      facts([['Referenca', company.registration], ['Dega', company.branchName], ['Entiteti', tenants[company.tenant]]]) +
      '</div>' + officeContact + '<h2>Kontratat</h2>' + (terms.length ?
        '<div class="sponsor-grid">' + terms.join('') + '</div>' : '<p>Ende nuk ka kontratë të regjistruar.</p>') +
      '</div>';
  }

  function date(iso) { return Radha.F.date(iso, 'sq'); }

  function termView(actor, company, term) {
    content.innerHTML = '<div class="card flow">' +
      facts([['Kompania', company.name], ['Referenca', company.registration + '/' + term.id],
        ['Fillimi', date(term.from)], ['Përfundimi', date(term.to)], ['Gjendja', term.effective ? 'Aktive' : 'E përfunduar'],
        ['Vende të kontraktuara', term.seats], ['Punonjës në listë', term.roster.length]]) +
      link(actor, 'punonjesit', 'Hap listën e punonjësve', company, term) + '</div>';
  }

  function rosterView(company, term) {
    content.innerHTML = '<div class="flow"><p>' + esc(company.name) + ' · Kontrata ' + esc(term.id) +
      ' · ' + term.roster.length + ' nga ' + term.seats + ' vende të kontraktuara</p>' +
      '<ul class="sponsor-grid" role="list">' + term.roster.map(([person, status]) =>
        '<li class="card flow"><h2>' + esc(person) + '</h2><p>' + esc(status) + '</p></li>').join('') + '</ul></div>';
  }

  function validPaymentDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
    const parsed = new Date(value + 'T12:00:00Z');
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  function checkedTask(task) {
    if (!task || typeof task !== 'object' || Array.isArray(task) ||
        (Object.hasOwn(task, 'paidUntil') && !validPaymentDate(task.paidUntil)) ||
        (Object.hasOwn(task, 'closed') && !Object.hasOwn(closeLabels, task.closed))) {
      throw new Error('Gjendja e dorëzimit nuk u lexua');
    }
    return task;
  }

  function taskView(actor, company, visible) {
    const alternatives = visible.filter(item => item.id !== company.id && item.terms.some(term => term.effective));
    const taskList = alternatives.length ? '<nav class="btn-row btn-row-end" aria-label="Detyrat sipas kompanisë">' +
      alternatives.map(item => link(actor, 'detyrat', item.name, item)).join('') + '</nav>' : '';
    if (!company.terms.some(term => term.effective)) {
      content.innerHTML = '<div class="flow"><p>Nuk ka dorëzime për shqyrtim për këtë kompani.</p>' + taskList + '</div>';
      return;
    }
    const prefix = 'radha:sponsor-workspace:v1:' + actor.tenant + ':';
    const storageKey = prefix + company.id;
    activeTaskStorageKey = storageKey;

    function readTask() {
      const shared = localStorage.getItem(storageKey);
      let task;
      if (shared !== null) {
        task = checkedTask(JSON.parse(shared));
      } else {
        const principals = Object.values(window.RadhaMatrix.PROFILES).filter(profile =>
          profile.tenantId === actor.tenant && ['staff', 'admin', 'tenant_admin', 'super_admin'].includes(profile.role)
        ).map(profile => profile.userId);
        principals.push(actor.principal, 'demo-admin', 'demo-staf');
        const previous = [...new Set(principals)].flatMap(principal => {
          const value = localStorage.getItem(prefix + principal + ':' + company.id);
          if (value === null) return [];
          return [JSON.parse(value)].flat().map(checkedTask);
        });
        task = Object.fromEntries(['paidUntil', 'closed'].flatMap(field => {
          const values = [...new Set(previous.map(entry => entry[field]).filter(Boolean))];
          if (values.length > 1) throw new Error('Gjendjet e dorëzimit nuk përputhen');
          return values.length ? [[field, values[0]]] : [];
        }));
      }
      if (task.closed === 'renewing' && !task.paidUntil) throw new Error('Mungon dëshmia e pagesës');
      return task;
    }
    let task;
    try {
      task = readTask();
    } catch {
      content.innerHTML = '<div class="flow"><p>Kompania · <b>' + esc(company.name) + '</b></p>' +
        '<div class="card flow"><p role="alert">Gjendja e dorëzimit nuk u lexua. Provo sërish para se të vazhdosh.</p>' +
        '<button class="btn btn-pri" type="button" id="sponsor-task-retry">Provo përsëri</button></div>' + taskList + '</div>';
      document.getElementById('sponsor-task-retry').addEventListener('click', function () {
        taskView(actor, company, visible);
        (document.getElementById('sponsor-task-retry') || title).focus();
      });
      return;
    }
    const outcome = Object.hasOwn(closeLabels, task.closed) ? closeLabels[task.closed] : '';
    content.innerHTML = '<div class="flow"><p>Kompania · <b>' + esc(company.name) + '</b></p>' +
      '<div class="card flow"><h2>Dorëzimi i anëtarësisë</h2>' +
      '<p>' + (outcome ? 'U mbyll · ' + esc(outcome) : 'Në pritje të vendimit të zyrës') + '</p>' +
      (task.paidUntil ? '<p>Dëshmia u regjistrua · paguar deri më ' + esc(date(task.paidUntil)) + '</p>' : '') +
      (outcome ? '' :
        '<div class="sponsor-grid">' +
        (task.paidUntil ? '' : '<form id="sponsor-evidence" class="flow"><h3>Regjistro dëshminë</h3>' +
        '<div class="field"><label for="sponsor-paid-until">Paguar deri më</label>' +
        '<input class="input" id="sponsor-paid-until" name="paidUntil" type="date" required></div>' +
        '<button class="btn btn-pri" type="submit">Ruaj dëshminë sintetike</button></form>') +
        '<form id="sponsor-close" class="flow"><h3>Mbyll dorëzimin</h3>' +
        '<div class="field"><label for="sponsor-disposition">Rezultati</label><select class="input" id="sponsor-disposition" name="disposition" required>' +
        '<option value="">Zgjidh rezultatin</option><option value="canceled">U anulua</option>' +
        '<option value="renewing">Vazhdon si anëtar individual</option></select></div>' +
        '<button class="btn btn-pri" type="submit">Mbyll dorëzimin</button></form></div>') +
      '<p id="sponsor-task-result" class="sponsor-signal" role="status" tabindex="-1"></p></div>' + taskList + '</div>';
    if (outcome) return;
    const evidence = document.getElementById('sponsor-evidence');
    const close = document.getElementById('sponsor-close');
    function handle(event, kind) {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const paidUntil = values.get('paidUntil');
      const disposition = values.get('disposition');
      let message;
      let saved = false;
      try {
        const current = readTask();
        if (Object.hasOwn(closeLabels, current.closed)) {
          message = 'Dorëzimi ishte mbyllur.';
          saved = true;
        } else if (kind === 'evidence' && current.paidUntil) {
          message = 'Dëshmia e pagesës ishte regjistruar.';
          saved = true;
        } else if (kind === 'evidence' && !validPaymentDate(paidUntil)) {
          message = 'Shkruaj një datë të vlefshme për dëshminë e pagesës.';
        } else if (kind === 'close' && !Object.hasOwn(closeLabels, disposition)) {
          message = 'Zgjidh rezultatin e dorëzimit.';
        } else if (kind === 'close' && disposition === 'renewing' && !current.paidUntil) {
          message = 'Për vazhdimin individual, regjistro fillimisht dëshminë e pagesës.';
        } else {
          if (kind === 'evidence') {
            current.paidUntil = paidUntil;
            current.evidenceBy = actor.principal;
            message = 'Dëshmia e pagesës u ruajt për zyrën.';
          } else {
            current.closed = disposition;
            current.closedBy = actor.principal;
            message = 'Dorëzimi u mbyll për zyrën.';
          }
          const record = JSON.stringify(current);
          localStorage.setItem(storageKey, record);
          if (localStorage.getItem(storageKey) !== record) throw new Error('Ruajtja nuk u konfirmua');
          saved = true;
        }
      } catch {
        message = 'Ruajtja nuk u konfirmua. Të dhënat e formularit mbetën këtu. Provo përsëri.';
      }
      if (saved) taskView(actor, company, visible);
      const result = document.getElementById('sponsor-task-result');
      result.textContent = message;
      result.focus();
    }
    if (evidence) evidence.addEventListener('submit', event => handle(event, 'evidence'));
    close.addEventListener('submit', event => handle(event, 'close'));
  }

  function render(preserveState = false) {
    clearTimeout(searchTimer);
    const previousTask = preserveState && activeTaskStorageKey;
    const fields = previousTask && Array.from(content.querySelectorAll('#sponsor-evidence input, #sponsor-close select'),
      input => [input.id, input.value]);
    const focusedId = previousTask && content.contains(document.activeElement) && document.activeElement.id;
    activeTaskStorageKey = null;
    const previousAgentListKey = preserveState && activeAgentListKey;
    const previousSearch = previousAgentListKey && document.getElementById('sponsor-search');
    const previousSearchHadFocus = previousSearch === document.activeElement;
    activeAgentListKey = null;
    const query = new URLSearchParams(location.search);
    const actor = identity(query);
    if (!actor) {
      roleCaption.textContent = 'Provë sintetike';
      showDenied('Zgjidh një profil që ka qasje te sponsorët në këtë portal.');
      if (previousSearchHadFocus) title.focus();
      return;
    }
    const agent = actor.area === 'agjent';
    const mode = agent && actor.preview ? 'Parapamje e provës' : 'Provë sintetike';
    roleCaption.textContent = roles[actor.area] + ' · ' + tenants[actor.tenant] + ' · ' + mode;
    const view = location.hash.slice(1) || 'lista';
    const visible = companies.filter(company => canRead(company, actor));
    const requestedCompany = query.get('kompania');
    const company = requestedCompany === null && !agent ? visible[0] : visible.find(item => item.id === requestedCompany);
    const requestedTerm = query.get('afati');
    const term = requestedTerm === null && !agent ? company?.terms[0] : company?.terms.find(item => item.id === requestedTerm);
    if (!Object.hasOwn(viewLabels, view) || (view === 'detyrat' && !actor.canTasks)) {
      showDenied('Kjo pamje nuk ofrohet për profilin tuaj.', actor);
      return;
    }
    if ((view !== 'lista' && (!company || query.getAll('kompania').length > 1)) ||
        (['kontrata', 'punonjesit'].includes(view) && (!term || query.getAll('afati').length > 1))) {
      showDenied('Kompania ose kontrata nuk u gjet në këtë hapësirë.', actor);
      return;
    }
    title.textContent = view === 'kompania' ? company.name : viewLabels[view];
    const tabs = [link(actor, 'lista', viewLabels.lista, null, null, view)];
    if (view !== 'lista' && company) {
      tabs.push(link(actor, 'kompania', viewLabels.kompania, company, null, view));
      if (term) {
        tabs.push(link(actor, 'kontrata', viewLabels.kontrata, company, term, view));
        tabs.push(link(actor, 'punonjesit', viewLabels.punonjesit, company, term, view));
      }
    }
    if (actor.canTasks) {
      tabs.push(link(actor, 'detyrat', viewLabels.detyrat, view === 'lista' ? null : company, null, view));
    }
    nav.innerHTML = tabs.join('');
    nav.hidden = false;
    if (view === 'lista') {
      if (agent) activeAgentListKey = [actor.tenant, actor.branch, actor.principal].join(':');
      const sameAgentList = activeAgentListKey && activeAgentListKey === previousAgentListKey;
      listView(actor, visible, sameAgentList ? previousSearch?.value : '');
      if (sameAgentList && previousSearchHadFocus) document.getElementById('sponsor-search').focus();
    }
    else if (view === 'kompania') companyView(actor, company);
    else if (view === 'kontrata') termView(actor, company, term);
    else if (view === 'punonjesit') rosterView(company, term);
    else taskView(actor, company, visible);
    if (previousTask && previousTask === activeTaskStorageKey) {
      for (const [id, value] of fields) {
        const input = document.getElementById(id);
        if (input) input.value = value;
      }
      if (focusedId) (document.getElementById(focusedId) || title).focus();
    }
    Radha.title(title.textContent + ' · Sponsorët · Radha (prototip)', false);
  }

  render();
  window.addEventListener('hashchange', function () {
    render();
    title.focus();
  });
  window.addEventListener('storage', function (event) {
    if (activeTaskStorageKey && event.storageArea === localStorage &&
        (event.key === activeTaskStorageKey || event.key === null)) render(true);
  });
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) render(true);
  });
})();
