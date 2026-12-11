(function () {
  const ref = 'CLM-MK-2026-000142';
  const labels = {
    offer: {
      accept: 'Pranimi i ofertës',
      decline: 'Refuzimi i ofertës',
      discuss: 'Kërkesë për diskutim të ofertës'
    },
    refusal: {
      review: 'Kërkesë për rishqyrtim me dëshmi të re',
      legal: 'Kërkesë për konsultë mbi rrugën ligjore',
      stop: 'Kërkesë për mbylljen e dosjes'
    }
  };
  const descriptions = {
    accept: 'Zyra ka zgjedhjen tuaj. Do ta verifikojë dokumentacionin para se t’ia përcjellë siguruesit.',
    decline: 'Zyra ka përgjigjen tuaj. Dosja mbetet e hapur për të vendosur hapin e radhës.',
    discuss: 'Zyra do t’ju kontaktojë. Afati i ofertës mbetet i njëjtë dhe ende mund të jepni përgjigjen tuaj.',
    review: 'Zyra do ta vlerësojë dëshminë që përshkruat. Vendimin për rishqyrtimin e merr siguruesi.',
    legal: 'Zyra do t’ju kontaktojë për kostot, rreziqet dhe autorizimin. Dosja mbetet e hapur.',
    stop: 'Zyra duhet ta shqyrtojë kërkesën për mbyllje. Dosja dhe dokumentet mbeten të hapshme.'
  };
  const confirmations = {
    accept: 'Ruani zgjedhjen tuaj për ofertën prej ' + Radha.F.money(1240, 'EUR', 'sq') + '. Zyra do t’ju sqarojë llogaritjen para se t’ia përcjellë siguruesit.',
    decline: 'Zyra do të marrë përgjigjen tuaj dhe dosja do të mbetet e hapur.',
    discuss: 'Kërkoni që zyra t’ju kontaktojë përpara se të vendosni. Afati i ofertës mbetet i njëjtë.',
    review: 'Përshkruani dëshminë e re që zyra duhet ta shqyrtojë.',
    legal: 'Kërkoni një konsultë me zyrën. Para një veprimi ligjor, zyra do t’ju tregojë kostot dhe do të kërkojë autorizim.',
    stop: 'Konfirmoni se doni t’i kërkoni zyrës mbylljen. Deri në shqyrtim, dosja mbetet e hapur.'
  };

  function access(surface, caseRef) {
    if (caseRef !== ref) return null;
    const profile = RadhaMatrix.getCtx();
    if (profile.role !== surface) return null;
    const result = RadhaMatrix.checkAccess(surface, caseRef, profile);
    return result.allowed && result.dossier.state !== 'draft' ? result.dossier : null;
  }

  function key(dossier) {
    return ['radha-member-decision-v1', dossier.tenantId, dossier.memberId, dossier.ref].map(encodeURIComponent).join(':');
  }

  function read(dossier) {
    const rows = JSON.parse(localStorage.getItem(key(dossier)) || '[]');
    if (!Array.isArray(rows) || rows.some(row => !row || row.ref !== dossier.ref ||
      !Object.hasOwn(labels, row.kind) || !Object.hasOwn(labels[row.kind], row.action) ||
      typeof row.receipt !== 'string' || !Number.isFinite(Date.parse(row.at)) ||
      (row.detail != null && typeof row.detail !== 'string'))) {
      throw new Error('Përgjigjja nuk u lexua.');
    }
    return rows;
  }

  function canChoose(rows, kind, action) {
    if (kind === 'refusal') return !rows.some(row => row.kind === 'refusal');
    if (rows.some(row => row.kind === 'offer' && row.action !== 'discuss')) return false;
    return action !== 'discuss' || !rows.some(row => row.kind === 'offer');
  }

  function save(caseRef, kind, action, detail) {
    const dossier = access('member', caseRef);
    if (!dossier) return Promise.reject(new Error('Kjo dosje nuk është e hapshme nga profili aktiv.'));
    const store = key(dossier);
    function write() {
      const current = access('member', caseRef);
      if (!current || key(current) !== store) throw new Error('Profili aktiv ka ndryshuar.');
      const rows = read(current);
      if (!canChoose(rows, kind, action)) throw new Error('Dosja ka tashmë një përgjigje për këtë hap. Rihapeni për ta lexuar.');
      const digits = Array.from(crypto.getRandomValues(new Uint8Array(5)), digit => digit.toString(16).padStart(2, '0')).join('').toUpperCase();
      rows.push({ ref: caseRef, kind, action, detail, receipt: 'VD-' + digits, at: new Date().toISOString() });
      const payload = JSON.stringify(rows);
      localStorage.setItem(store, payload);
      if (localStorage.getItem(store) !== payload) throw new Error('Përgjigjja nuk u ruajt.');
    }
    return navigator.locks ? navigator.locks.request(store, write) : Promise.resolve().then(write);
  }

  function receipt(row, includeDetail) {
    const esc = Radha.esc;
    return '<li class="note note-ok"><span data-mark="done"></span><div><b>' + labels[row.kind][row.action] + '</b>' +
      '<p class="num">' + esc(row.receipt) + ' · ' + esc(Radha.F.dateTime(row.at, 'sq')) + '</p>' +
      (!includeDetail ? '<p>' + descriptions[row.action] + '</p>' : '') +
      (row.detail ? '<p><b>Dëshmia e përshkruar:</b> ' + esc(row.detail) + '</p>' : '') + '</div></li>';
  }

  function options(kind, rows) {
    function button(action, label) {
      return canChoose(rows, kind, action) ? '<button class="btn" type="button" data-decision-open="' + action + '">' + label + '</button>' : '';
    }
    if (kind === 'offer') {
      return '<div class="pair">' + button('accept', 'Po, e pranoj') + button('decline', 'Jo, nuk e pranoj') + '</div>' +
        '<div class="alt">' + button('discuss', 'Dua ta diskutoj më parë me ekipin') + '</div>';
    }
    return '<div class="stack case-options">' +
      '<div class="card"><h3>Rishqyrtim me dëshmi të reja</h3><p>Na tregoni çfarë dëshmie mund t’i shtohet dosjes. Për afatin, kontrolloni letrën e siguruesit.</p>' + button('review', 'Kërko rishqyrtim') + '</div>' +
      '<div class="card"><h3>Rruga ligjore</h3><p>Flisni me zyrën për kostot, rreziqet dhe mundësitë përpara se të vendosni.</p>' + button('legal', 'Fol me ekipin për rrugën ligjore') + '</div>' +
      '<div class="card"><h3>Nuk dua të vazhdoj</h3><p>Pas konfirmimit, zyra merr kërkesën tuaj për mbyllje. Dokumentet mbeten të hapshme.</p>' + button('stop', 'Kërko mbylljen e dosjes') + '</div></div>';
  }

  function memberSummary(container, rows) {
    const heading = container.querySelector('.case-heading');
    if (!heading || !rows.length || container.querySelector('[data-member-payout-stage], #member-decision-summary')) return;
    const latest = rows[rows.length - 1];
    const destination = latest.kind === 'refusal' ? ['#refused', 'Shiko zgjedhjen pas refuzimit'] :
      latest.action === 'accept' ? ['#paypending', 'Shiko gjendjen e pagesës'] : ['#settle', 'Shiko përgjigjen ndaj ofertës'];
    heading.insertAdjacentHTML('afterend', '<section class="card flow" id="member-decision-summary" aria-labelledby="member-decision-summary-title">' +
      '<h2 id="member-decision-summary-title">Përgjigjja juaj e fundit</h2><p>' + labels[latest.kind][latest.action] +
      ' · <span class="num">' + Radha.esc(latest.receipt) + '</span></p><a class="btn btn-s" href="' + destination[0] +
      '">' + destination[1] + '</a></section>');
  }

  function mountMember(container, caseRef) {
    const panel = container.querySelector('[data-case-decisions]');
    const dossier = access('member', caseRef);
    if (!dossier) return;
    let rows;
    try {
      rows = read(dossier);
    } catch (_) {
      if (panel) panel.innerHTML = '<p class="note note-error" role="alert">Përgjigjja nuk u lexua. Rifreskojeni dosjen për ta provuar përsëri.</p>';
      return;
    }
    if (!panel) {
      memberSummary(container, rows);
      return;
    }
    const kind = panel.dataset.caseDecisions;
    if (!Object.hasOwn(labels, kind)) return;
    const relevant = rows.filter(row => row.kind === kind);
    const available = Object.keys(labels[kind]).some(action => canChoose(rows, kind, action));
    const accepted = relevant.some(row => row.action === 'accept');
    panel.innerHTML = '<h2 id="decision-heading" tabindex="-1">' + (relevant.length ? 'Përgjigjja në dosje' : (kind === 'offer' ? 'Përgjigjuni ofertës' : 'Zgjidhni hapin e radhës')) + '</h2>' +
      (relevant.length ? '<ul class="stack" id="decision-receipts">' + relevant.map(row => receipt(row, false)).join('') + '</ul>' : '') +
      (accepted ? '<a class="btn btn-pri" href="#paypending">Shiko gjendjen e pagesës</a>' : '') +
      (available ? '<div id="decision-options">' + options(kind, rows) + '</div><div id="decision-confirm" hidden></div>' : '');
    if (!available) return;
    const choices = panel.querySelector('#decision-options');
    const confirmation = panel.querySelector('#decision-confirm');
    choices.addEventListener('click', function (event) {
      const opener = event.target.closest('[data-decision-open]');
      if (!opener) return;
      const action = opener.dataset.decisionOpen;
      choices.hidden = true;
      confirmation.hidden = false;
      confirmation.innerHTML = '<form id="decision-form" class="flow" novalidate>' +
        '<h3 id="decision-confirm-title" tabindex="-1">' + labels[kind][action] + '</h3><p>' + confirmations[action] + '</p>' +
        (action === 'review' ? '<div class="field"><label for="decision-evidence">Dëshmia e re</label><textarea id="decision-evidence" name="evidence" maxlength="500" rows="3" required></textarea></div>' : '') +
        '<p id="decision-error" role="alert" tabindex="-1" hidden></p><div class="pair"><button class="btn btn-pri" id="decision-save" type="submit">Konfirmo dhe ruaj</button>' +
        '<button type="button" class="btn" id="decision-cancel">Kthehu te zgjedhjet</button></div></form>';
      confirmation.querySelector('#decision-confirm-title').focus();
      confirmation.querySelector('#decision-cancel').onclick = function () {
        choices.hidden = false;
        confirmation.replaceChildren();
        confirmation.hidden = true;
        opener.focus();
      };
      confirmation.querySelector('form').onsubmit = async function (submitEvent) {
        submitEvent.preventDefault();
        const button = confirmation.querySelector('#decision-save');
        const evidence = confirmation.querySelector('#decision-evidence');
        const detail = evidence ? evidence.value.trim() : '';
        const error = confirmation.querySelector('#decision-error');
        if (button.disabled) return;
        error.hidden = true;
        if (evidence && (!detail || detail.length > 500)) {
          error.textContent = 'Përshkruani dëshminë e re me deri në 500 shenja.';
          error.hidden = false;
          evidence.setAttribute('aria-invalid', 'true');
          evidence.setAttribute('aria-describedby', 'decision-error');
          evidence.focus();
          return;
        }
        if (evidence) {
          evidence.removeAttribute('aria-invalid');
          evidence.removeAttribute('aria-describedby');
        }
        button.disabled = true;
        confirmation.querySelector('#decision-cancel').disabled = true;
        try {
          await save(caseRef, kind, action, detail);
        } catch (_) {
          button.disabled = false;
          confirmation.querySelector('#decision-cancel').disabled = false;
          error.textContent = 'Përgjigjja nuk u ruajt. Provoni përsëri ose rifreskoni për të parë nëse është ruajtur nga një skedë tjetër.';
          error.hidden = false;
          error.focus();
          return;
        }
        if (!panel.isConnected) return;
        mountMember(container, caseRef);
        panel.querySelector('#decision-heading').focus();
      };
    });
  }

  function mountStaff(container, caseRef) {
    const previous = container.querySelector('#staff-member-decisions');
    if (previous) previous.remove();
    const dossier = access('staff', caseRef);
    if (!dossier) return;
    let rows;
    try {
      rows = read(dossier);
    } catch (_) {
      container.insertAdjacentHTML('beforeend', '<p id="staff-member-decisions" class="note note-error" role="alert">Përgjigjet e anëtarit nuk u lexuan.</p>');
      return;
    }
    if (!rows.length) return;
    container.insertAdjacentHTML('beforeend', '<section class="card flow" id="staff-member-decisions" aria-labelledby="staff-member-decisions-title">' +
      '<h2 id="staff-member-decisions-title">Përgjigjet e anëtarit ndaj siguruesit</h2><p>Dosja <b class="num">' + Radha.esc(caseRef) + '</b> · Skenar sintetik</p>' +
      '<ul class="stack">' + rows.map(row => receipt(row, true)).join('') + '</ul></section>');
    Radha.hydrate(container.querySelector('#staff-member-decisions'));
  }

  function changed(caseRef, event) {
    const dossier = access('staff', caseRef);
    return dossier && event.storageArea === localStorage && event.key === key(dossier);
  }

  function validDate(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  }

  function payment(caseRef) {
    const dossier = access('member', caseRef);
    if (!dossier) return { stage: 'unavailable' };
    try {
      if (!read(dossier).some(row => row.kind === 'offer' && row.action === 'accept')) return { stage: 'unaccepted' };
      const store = ['radha-office-flow', encodeURIComponent(dossier.tenantId), encodeURIComponent(dossier.branchId), 'payout', encodeURIComponent(caseRef)].join(':');
      const envelope = JSON.parse(sessionStorage.getItem(store) || 'null');
      if (!envelope) return { stage: 'waiting' };
      const record = envelope.record;
      if (!record || !record.order || !validDate(record.order.date) || !validDate(record.order.due) ||
          typeof record.order.evidence !== 'string' || !record.order.evidence.trim()) return { stage: 'unavailable' };
      if (record.stage === 'ordered') return { stage: 'ordered', orderAt: record.order.date, checkAt: record.order.due };
      if (!['credited', 'paid'].includes(record.stage) || !record.credit || !validDate(record.credit.date) ||
          record.credit.date < record.order.date || typeof record.credit.evidence !== 'string' ||
          !record.credit.evidence.trim() || (record.stage === 'paid' && (!validDate(record.paidAt) ||
          record.paidAt < record.credit.date))) return { stage: 'unavailable' };
      return { stage: record.stage, orderAt: record.order.date, creditAt: record.credit.date, closedAt: record.stage === 'paid' ? record.paidAt : null };
    } catch (_) {
      return { stage: 'unavailable' };
    }
  }

  window.RadhaMemberDecisions = { mountMember, mountStaff, changed, payment };
})();
