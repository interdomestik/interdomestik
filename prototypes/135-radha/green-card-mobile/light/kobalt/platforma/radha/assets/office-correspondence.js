/* Regjistrimi manual i korrespondencës dhe i seancave të provës. */
(function () {
  const R = window.Radha;
  const Matrix = window.RadhaMatrix;
  const Store = window.RadhaOfficeFollowups;
  const flow = 'correspondence';
  const examples = {
    'green-card': { ref: 'CLM-MK-2026-000164', route: 'korrespondenca-hyrje' },
    hearing: { ref: 'CLM-MK-2026-000165', route: 'korrespondenca-seanca' }
  };

  const esc = R.esc;
  const date = value => '<time datetime="' + esc(value) + '">' + esc(R.F.date(value, 'sq')) + '</time>';
  const button = (label, attrs) => '<button class="btn btn-pri" ' + attrs + '>' + label + '</button>';

  function access(ref) {
    const context = Matrix.getCtx();
    const decision = Matrix.checkAccess('staff', ref, context);
    return {
      context,
      allowed: decision.allowed && ['staff', 'branch_manager', 'admin', 'tenant_admin'].includes(context.role),
      writable: decision.allowed && context.role === 'staff' && !decision.readOnlyClaims,
      dossier: decision.dossier
    };
  }

  function officeStaff(context) {
    return Object.values(Matrix.PROFILES).filter(profile =>
      profile.role === 'staff' && profile.tenantId === context.tenantId && profile.branchId === context.branchId
    );
  }

  function eligibleStaff(context, ref) {
    return officeStaff(context).filter(profile => {
      const decision = Matrix.checkAccess('staff', ref, profile);
      return decision.allowed && !decision.readOnlyClaims;
    });
  }

  function field(name, label, options = {}) {
    const id = 'oc-' + name;
    const value = esc(options.value || '');
    const required = ' data-req="' + esc('Plotësoni fushën «' + label + '».') + '"';
    const control = options.area
      ? '<textarea class="input" id="' + id + '" name="' + name + '" rows="3" maxlength="600"' + required + '>' + value + '</textarea>'
      : '<input class="input" id="' + id + '" name="' + name + '" type="' + (options.type || 'text') + '" value="' + value +
        '"' + (options.type === 'date' ? '' : ' maxlength="160"') + required + '>';
    return '<div class="field"><label for="' + id + '">' + label + '</label>' + control + '</div>';
  }

  function assigneeField(context, selected, ref) {
    return '<div class="field"><label for="oc-assignee">Përgjegjësi i ndjekjes</label><select class="input" id="oc-assignee" name="assignee" data-req="Zgjidhni përgjegjësin e ndjekjes.">' +
      eligibleStaff(context, ref).map(profile => '<option value="' + esc(profile.userId) + '"' +
        (profile.userId === selected ? ' selected' : '') + '>' + esc(profile.name) + '</option>').join('') +
      '</select></div>';
  }

  function taskFields(context, record, task, next, includeNext) {
    return (includeNext ? field('next', 'Hapi i radhës', { value: next }) : '') +
      assigneeField(context, task?.assigneeId || context.userId, record.ref) +
      field('due', 'Afati i ndjekjes', { type: 'date', value: task?.due });
  }

  function form(action, title, fields, label) {
    return '<form class="card flow" data-oc-form="' + action + '" novalidate>' +
      '<h3>' + title + '</h3><div data-errsum></div>' + fields +
      '<div data-oc-error role="alert"></div><div class="btn-row">' + button(label, 'type="submit"') + '</div></form>';
  }

  function facts(title, entries) {
    return '<section class="card flow"><h3>' + title + '</h3><dl class="four ops-facts">' +
      entries.map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>').join('') +
      '</dl></section>';
  }

  function greenCard(record, task, context, writable) {
    const saved = (record.inbound || []).map(entry => facts('Përgjigjja e regjistruar', [
      ['Pala', esc(entry.sender)], ['Marrë më', date(entry.received)],
      ['Dëshmia burimore', esc(entry.evidence)], ['Përgjigjja', esc(entry.response)],
      ['Gjendja pas përgjigjes', esc(entry.state || 'E paregjistruar')]
    ])).join('');
    return saved + (writable ? form('inbound', 'Regjistro një përgjigje hyrëse',
      field('sender', 'Pala që u përgjigj') +
      field('received', 'Data e marrjes', { type: 'date' }) +
      field('evidence', 'Referenca e dëshmisë burimore') +
      field('response', 'Çfarë tha pala', { area: true }) +
      field('state', 'Gjendja pas përgjigjes', { value: 'Presim Byronë Turke' }) +
      taskFields(context, record, task, task?.next || 'Kontrollo përgjigjen e Byrosë Turke', true),
      'Ruaj përgjigjen dhe ndjekjen') : '');
  }

  function hearing(record, task, context, writable) {
    if (!record.hearing) {
      return writable ? form('hearing', 'Regjistro seancën e mbajtur',
        field('hearingDate', 'Data e seancës', { type: 'date' }) +
        field('hearingEvidence', 'Referenca e njoftimit të seancës') +
        taskFields(context, record, task, '', false), 'Ruaj seancën dhe detyrën') : '';
    }
    const summary = facts('Seanca u mbajt', [
      ['Data e seancës', date(record.hearing.hearingDate)], ['Referenca', esc(record.hearing.hearingEvidence)]
    ]);
    if (!record.request) {
      return summary + (writable ? form('request', 'Kërko procesverbalin',
        field('requestDate', 'Data e kërkesës', { type: 'date' }) +
        field('requestEvidence', 'Referenca e kërkesës për procesverbal') +
        taskFields(context, record, task, '', false), 'Regjistro kërkesën dhe afatin') : '');
    }
    const request = facts('Procesverbali u kërkua', [
      ['Data e kërkesës', date(record.request.requestDate)], ['Referenca', esc(record.request.requestEvidence)]
    ]);
    if (!record.outcome) {
      return summary + request + (writable ? form('outcome', 'Regjistro procesverbalin dhe vendimin',
        field('minutesDate', 'Data e marrjes së procesverbalit', { type: 'date' }) +
        field('minutesEvidence', 'Referenca e procesverbalit') +
        field('decision', 'Çfarë u vendos', { area: true }) +
        taskFields(context, record, task, 'Kontrollo afatin e vendimit', true), 'Ruaj vendimin dhe afatin') : '');
    }
    return summary + request + facts('Procesverbali dhe vendimi u regjistruan', [
      ['Marrë më', date(record.outcome.minutesDate)], ['Referenca', esc(record.outcome.minutesEvidence)],
      ['Vendimi', esc(record.outcome.decision)]
    ]);
  }

  function memberSummary(saved, draft, writable) {
    const approved = saved ? facts('Përmbledhja e miratuar për anëtarin', [
      ['Teksti i miratuar', esc(saved.text)], ['Miratuar më', date(saved.at)]
    ]) : '';
    if (!writable) return approved;
    const briefing = draft?.preview
      ? '<section class="card flow"><h3 id="oc-preview-title" tabindex="-1">Parapamje për anëtarin</h3><p id="oc-preview">' + esc(draft.text) +
        '</p><div data-oc-error role="alert"></div><div class="btn-row">' +
        button('Mirato për anëtarin', 'type="button" data-oc-approve') +
        '<button class="btn" type="button" data-oc-edit>Ndrysho përmbledhjen</button></div></section>'
      : form('preview', 'Përmbledhja për anëtarin',
        field('summary', 'Teksti për anëtarin', { area: true, value: draft?.text || saved?.text }), 'Shiko parapamjen');
    return approved + briefing;
  }

  function readEntry(id, example) {
    const entry = Store.read(flow, id) || { record: { ref: example.ref }, task: null };
    const { record } = entry;
    const text = value => typeof value === 'string' && value.trim();
    const validDate = value => {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)) return false;
      const stamp = value.slice(0, 10);
      return Number.isFinite(Date.parse(value)) && new Date(stamp).toISOString().slice(0, 10) === stamp;
    };
    const validInbound = item => item && ['sender', 'evidence', 'response'].every(key => text(item[key])) && validDate(item.received);
    if (record.ref !== example.ref ||
      (record.inbound !== undefined && (!Array.isArray(record.inbound) || !record.inbound.every(validInbound))) ||
      (record.hearing && (!validDate(record.hearing.hearingDate) || !text(record.hearing.hearingEvidence))) ||
      (record.request && (!record.hearing || !validDate(record.request.requestDate) || !text(record.request.requestEvidence))) ||
      (record.outcome && (!record.request || !validDate(record.outcome.minutesDate) ||
        !text(record.outcome.minutesEvidence) || !text(record.outcome.decision))) ||
      (record.approvedSummary && (!text(record.approvedSummary.text) || !validDate(record.approvedSummary.at)))) {
      throw new Error('Regjistri nuk u lexua. Rifreskoni dhe provoni përsëri.');
    }
    return entry;
  }

  function nextEntry(previous, example, action, values, authority) {
    const record = { ...previous.record, ref: example.ref };
    const value = name => String(values.get(name) || '').trim();
    const take = (...names) => Object.fromEntries(names.map(name => [name, value(name)]));
    const owner = value('assignee');
    if (!eligibleStaff(authority.context, example.ref).some(profile => profile.userId === owner)) {
      throw new Error('Zgjidhni trajtuesin e autorizuar të dosjes.');
    }
    const due = value('due');
    let next = value('next');
    let start;
    switch (action) {
      case 'inbound': {
        const entry = take('sender', 'received', 'evidence', 'response', 'state');
        const inbound = record.inbound || [];
        if (inbound.some(item => item.evidence === entry.evidence)) {
          throw new Error('Kjo dëshmi burimore është regjistruar më parë.');
        }
        record.inbound = [entry, ...inbound];
        start = entry.received;
        break;
      }
      case 'hearing':
        if (record.hearing) throw new Error('Seanca është regjistruar. Rifreskoni pamjen para se të vazhdoni.');
        record.hearing = take('hearingDate', 'hearingEvidence');
        next = 'Kërko procesverbalin e seancës';
        start = record.hearing.hearingDate;
        break;
      case 'request':
        if (!record.hearing || record.request) throw new Error('Gjendja e seancës ka ndryshuar. Rifreskoni pamjen.');
        record.request = take('requestDate', 'requestEvidence');
        next = 'Kontrollo nëse erdhi procesverbali';
        start = record.request.requestDate;
        if (start < record.hearing.hearingDate) throw new Error('Kërkesa nuk mund të jetë para seancës.');
        break;
      case 'outcome':
        if (!record.request || record.outcome) throw new Error('Gjendja e procesverbalit ka ndryshuar. Rifreskoni pamjen.');
        record.outcome = take('minutesDate', 'minutesEvidence', 'decision');
        start = record.outcome.minutesDate;
        if (start < record.request.requestDate) throw new Error('Marrja e procesverbalit nuk mund të jetë para kërkesës.');
        break;
    }
    if (due < start) throw new Error('Afati i ndjekjes duhet të jetë në datën e regjistruar ose pas saj.');
    return { record, task: { ref: example.ref, href: 'wp18-ekranet.html#' + example.route, assigneeId: owner, next, due } };
  }

  function mount(panel, id) {
    const example = examples[id];
    let draft;
    let current;

    function draw(message) {
      const authority = access(example.ref);
      if (!authority.allowed) {
        panel.innerHTML = '<div class="note note-warn" role="status"><p>Vetëm punonjësit e autorizuar mund ta hapin këtë rrjedhë.</p>' +
          '<a href="kalimi-b.html#matrix-switcher">Zgjidh profilin e provës</a></div>';
        return;
      }
      let ownerId;
      try {
        current = readEntry(id, example);
        ownerId = Matrix.assignedStaffId(authority.dossier, Matrix.readHandover(example.ref, true));
      } catch {
        panel.innerHTML = '<div class="note note-error" role="alert">Regjistri nuk u lexua. Riprovoni pas rifreskimit.</div>';
        return;
      }
      const { record, task } = current;
      const ready = id === 'green-card' ? record.inbound?.length : record.outcome;
      const next = task && facts('Ndjekja e hapur', [
        ['Përgjegjësi', esc(officeStaff(authority.context).find(profile => profile.userId === ownerId)?.name || ownerId)],
        ['Hapi i radhës', esc(task.next)], ['Afati', date(task.due)]
      ]);
      const caseHref = 'staff-case.html?ref=' + encodeURIComponent(example.ref);
      panel.innerHTML = (message ? '<p class="note note-ok" data-oc-status role="status" tabindex="-1">' + esc(message) + '</p>' : '') + (next || '');
      if (authority.context.role !== 'staff') {
        const count = id === 'green-card' ? (record.inbound || []).length : [record.hearing, record.request, record.outcome].filter(Boolean).length;
        panel.insertAdjacentHTML('beforeend', facts('Përmbledhja e regjistrit', [['Regjistrime', count]]));
        return;
      }
      panel.insertAdjacentHTML('beforeend', '<p><a href="' + caseHref + '">Hap dosjen ' + esc(example.ref) + '</a></p>' +
        (id === 'green-card' ? greenCard(record, task, authority.context, authority.writable)
          : hearing(record, task, authority.context, authority.writable)) +
        (ready ? memberSummary(record.approvedSummary, draft, authority.writable) : ''));
      if (message) panel.querySelector('[data-oc-status]').focus();
    }

    function showError(container, message) {
      container.querySelector('[data-oc-error]').textContent = message;
    }

    function persist(entry, container, message) {
      try {
        // A failed write leaves both the form and the previously saved task untouched.
        Store.save(flow, id, entry);
      } catch {
        showError(container, 'Ruajtja dështoi. Të dhënat mbetën këtu. Provoni përsëri.');
        return;
      }
      draft = null;
      draw(message);
    }

    panel.onsubmit = event => {
      const form = event.target;
      if (!form.dataset.ocForm) return;
      event.preventDefault();
      const authority = access(example.ref);
      if (!authority.writable) return draw();
      if (!R.validate(form)) return;
      const values = new FormData(form);
      if (form.dataset.ocForm === 'preview') {
        draft = { text: values.get('summary').trim(), preview: true, source: JSON.stringify(current.record) };
        draw();
        panel.querySelector('#oc-preview-title')?.focus();
        return;
      }
      let entry;
      try {
        entry = nextEntry(readEntry(id, example), example, form.dataset.ocForm, values, authority);
      } catch (error) {
        showError(form, error.message);
        return;
      }
      persist(entry, form, 'Regjistrimi dhe detyra e ndjekjes u ruajtën.');
    };

    panel.onclick = event => {
      const control = event.target.closest('button');
      if (!control || !draft) return;
      if (control.hasAttribute('data-oc-edit')) {
        draft = { text: draft.text, preview: false };
        draw();
        panel.querySelector('#oc-summary').focus();
      }
      if (!control.hasAttribute('data-oc-approve')) return;
      if (!access(example.ref).writable) return draw();
      const section = control.closest('section');
      let latest;
      try { latest = readEntry(id, example); }
      catch (error) { showError(section, error.message); return; }
      if (JSON.stringify(latest.record) !== draft.source) {
        showError(section, 'Regjistri ndryshoi. Hapni përmbledhjen dhe kontrolloni përsëri para miratimit.');
        return;
      }
      const approvedSummary = { text: draft.text, at: new Date().toISOString() };
      persist({ ...latest, record: { ...latest.record, approvedSummary } }, section, 'Përmbledhja u miratua për anëtarin.');
    };
    draw();
  }

  function approvedSummary(ref) {
    const id = Object.keys(examples).find(id => examples[id].ref === ref);
    return id ? Store.readApproved(flow, id, ref) : null;
  }

  window.RadhaOfficeCorrespondence = { mount, approvedSummary };
})();
