(function () {
  const FLOW = 'payout';
  const PAYOUT_REF = 'CLM-MK-2026-000142';
  const PAYOUT_HREF = 'staff-case.html?id=142#pagesa-e-demit';
  const DATE_FORMAT = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Skopje', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  const STATE = {
    pending: 'Transferimi ende nuk është urdhëruar',
    ordered: 'Transferimi u urdhërua · presim kreditimin',
    credited: 'Kreditimi te klienti u konfirmua',
    paid: 'Pagesa e dëmit u mbyll si e paguar'
  };
  const NEXT = {
    ordered: ['pending', 'Transferimi u regjistrua. Detyra për kontrollin e kreditimit doli në radhë.'],
    credited: ['ordered', 'Kreditimi u ruajt. Tani mund ta mbyllni pagesën si të paguar.'],
    paid: ['credited', 'Pagesa e dëmit u mbyll si e paguar.']
  };

  function date(value) {
    return '<time datetime="' + Radha.esc(value) + '">' + RadhaFormat.date(value, 'sq') + '</time>';
  }

  function field(id, label, control, hint) {
    return '<div class="field"><label for="' + id + '">' + label + '</label>' + control +
      (hint ? '<p class="hint">' + hint + '</p>' : '') + '</div>';
  }

  function dateField(id, label, min, max) {
    return field(id, label, '<input id="' + id + '" name="' + id + '" type="date" data-req="Vendosni datën."' +
      (min ? ' min="' + min + '"' : '') + (max ? ' max="' + max + '"' : '') + '>');
  }

  function evidenceField(id, label) {
    return field(id, label, '<input id="' + id + '" name="' + id + '" type="text" maxlength="180" ' +
      'data-req="Shënoni referencën e provës.">', 'Përdorni një referencë sintetike të konfirmimit.');
  }

  function form(id, target, title, fields, action) {
    return '<form id="' + id + '" data-payout-target="' + target + '" class="flow" aria-labelledby="' + id + '-title" novalidate>' +
      '<h3 id="' + id + '-title">' + title + '</h3><div data-errsum></div>' + fields +
      '<p class="note note-error" data-payout-error role="alert" tabindex="-1" hidden></p>' +
      '<div><button class="btn btn-pri btn-s" type="submit">' + action + '</button></div></form>';
  }

  function action(record) {
    const today = DATE_FORMAT.format(new Date());
    if (!record) {
      return form('payout-order', 'ordered', 'Regjistro urdhërimin e transferimit',
        dateField('payout-order-date', 'Data e urdhërimit', null, today) +
        evidenceField('payout-order-proof', 'Prova e urdhërimit') +
        dateField('payout-followup', 'Afati i kontrollit të kreditimit', today),
        'Ruaj urdhërimin');
    }
    if (record.stage === 'ordered') {
      return form('payout-credit', 'credited', 'Konfirmo kreditimin te klienti',
        dateField('payout-credit-date', 'Data e kreditimit', record.order.date, today) +
        evidenceField('payout-credit-proof', 'Prova e kreditimit'), 'Ruaj kreditimin');
    }
    if (record.stage === 'credited') {
      return form('payout-close', 'paid', 'Mbyllja e pagesës',
        '<p>Përfundon regjistrin e kësaj pagese. Historia dhe provat mbeten në dosje.</p>',
        'Mbyll pagesën e dëmit si të paguar');
    }
    return '';
  }

  function details(record) {
    if (!record) return '';
    const rows = [['Data e urdhërimit', date(record.order.date)],
      ['Prova e urdhërimit', Radha.esc(record.order.evidence)],
      ['Afati i kontrollit i regjistruar', date(record.order.due)]];
    if (record.credit) rows.push(['Data e kreditimit', date(record.credit.date)],
      ['Prova e kreditimit', Radha.esc(record.credit.evidence)]);
    if (record.paidAt) rows.push(['Mbyllur më', date(record.paidAt)]);
    return '<dl class="kv">' + rows.map(function (row) {
      return '<dt>' + row[0] + '</dt><dd>' + row[1] + '</dd>';
    }).join('') + '</dl>';
  }

  function read() {
    const envelope = RadhaOfficeFollowups.read(FLOW, PAYOUT_REF);
    if (!envelope) return null;
    const record = envelope.record;
    if (!record || !Object.hasOwn(NEXT, record.stage) || !validEvidence(record.order) ||
        !dateValid(record.order.due) || record.order.due < record.order.date ||
        (record.stage === 'ordered' ? record.credit != null : !validEvidence(record.credit) || record.credit.date < record.order.date) ||
        (record.stage === 'paid' ? !dateValid(record.paidAt) || record.paidAt < record.credit.date : record.paidAt != null)) {
      throw new Error('Regjistri i pagesës nuk u lexua.');
    }
    return record;
  }

  function validEvidence(entry) {
    return entry && dateValid(entry.date) && typeof entry.evidence === 'string' && !!entry.evidence.trim();
  }

  function dateValid(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const time = Date.parse(value);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
  }

  function text(fields, name) {
    return String(fields.get(name) || '').trim();
  }

  function submit(section, formElement, scopeAtRender, getScope) {
    const next = formElement.dataset.payoutTarget;
    const error = formElement.querySelector('[data-payout-error]');
    const previousConfirmation = section.querySelector('[data-payout-confirmation]');
    if (previousConfirmation) previousConfirmation.remove();
    error.hidden = true;
    function fail(message) {
      error.textContent = message;
      error.hidden = false;
      error.focus();
    }
    const scope = getScope();
    if (!scope || !scope.mayWrite || scope.ref !== PAYOUT_REF || scope.actorId !== scopeAtRender.actorId) {
      fail('Për ta ndryshuar pagesën, duhet të jeni përgjegjësi aktual i dosjes.');
      return;
    }
    if (!Radha.validate(formElement)) return;
    try {
      const record = read();
      if ((record ? record.stage : 'pending') !== NEXT[next][0]) {
        fail('Gjendja e pagesës ka ndryshuar. Rifreskojeni dosjen përpara se të vazhdoni.');
        return;
      }
      const fields = new FormData(formElement);
      const today = DATE_FORMAT.format(new Date());
      let updated;
      let task = null;
      if (next === 'ordered') {
        const orderDate = text(fields, 'payout-order-date');
        const due = text(fields, 'payout-followup');
        if (!dateValid(orderDate) || !dateValid(due) || orderDate > today || due < today || due < orderDate) {
          fail('Vendosni një datë urdhërimi deri sot dhe një afat kontrolli nga sot e tutje.');
          return;
        }
        updated = { stage: next, order: { date: orderDate, evidence: text(fields, 'payout-order-proof'), due: due } };
        task = { ref: PAYOUT_REF, href: PAYOUT_HREF, assigneeId: scope.actorId, next: 'Kontrollo kreditimin e pagesës së dëmit · ROJAL', due: due };
      } else if (next === 'credited') {
        const creditDate = text(fields, 'payout-credit-date');
        if (!dateValid(creditDate) || creditDate < record.order.date || creditDate > today) {
          fail('Data e kreditimit duhet të jetë nga data e urdhërimit deri sot.');
          return;
        }
        updated = Object.assign({}, record, { stage: next, credit: { date: creditDate, evidence: text(fields, 'payout-credit-proof') } });
        task = { ref: PAYOUT_REF, href: PAYOUT_HREF, assigneeId: scope.actorId, next: 'Mbyll pagesën e dëmit si të paguar · ROJAL', due: today };
      } else {
        updated = Object.assign({}, record, { stage: next, paidAt: today });
      }
      RadhaOfficeFollowups.save(FLOW, PAYOUT_REF, { record: updated, task: task });
    } catch (err) {
      fail('Ndryshimi nuk u ruajt. Të dhënat janë ende në këtë formular. Provoni përsëri.');
      return;
    }
    mount(section, getScope, NEXT[next][1]);
    const status = section.querySelector('[role="status"]');
    if (status) status.focus();
  }

  function mount(section, getScope, confirmation) {
    if (!section) return;
    const scope = getScope();
    section.hidden = !scope || scope.ref !== PAYOUT_REF;
    section.innerHTML = '';
    if (section.hidden) return;
    let record;
    try {
      record = read();
      const state = record ? record.stage : 'pending';
      section.innerHTML = '<h2 id="payout-title" tabindex="-1">Pagesa e dëmit</h2>' +
        '<p class="muted">ROJAL · Skenar sintetik</p>' +
        (confirmation ? '<p class="note note-ok" data-payout-confirmation role="status" tabindex="-1">' + confirmation + '</p>' : '') +
        '<p id="payout-state" data-stage="' + state + '"><b>' + STATE[state] + '</b></p>' +
        details(record) + (scope.mayWrite ? action(record) : '<p class="muted">Vetëm përgjegjësi i dosjes mund ta ndryshojë pagesën.</p>');
    } catch (err) {
      section.innerHTML = '<h2 id="payout-title">Pagesa e dëmit</h2>' +
        '<p class="note note-error" role="alert">Regjistri i pagesës nuk u lexua. Rifreskojeni dosjen për të provuar përsëri.</p>';
      return;
    }
    const formElement = section.querySelector('form');
    if (formElement) formElement.addEventListener('submit', function (event) {
      event.preventDefault();
      submit(section, formElement, scope, getScope);
    });
  }

  window.RadhaOfficePayout = { mount: mount };
})();
