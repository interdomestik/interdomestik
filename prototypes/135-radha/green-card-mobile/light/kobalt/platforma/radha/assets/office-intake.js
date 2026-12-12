(function () {
  var O = RadhaOfficeFollowups;
  var M = RadhaMatrix;
  var esc = Radha.esc;
  var target = document.getElementById('intake-content');
  window.RadhaOfficeIntake = {
    renderLinked: function (scope) {
      if (!scope) return '';
      try {
        var linked = O.records('intake').filter(function (entry) { return entry.record.caseRef === scope.ref; });
        if (!linked.length) return '';
        return '<section class="card flow" id="linked-office-intake"><h2>Pranimet e lidhura</h2><ul class="tasks">' +
          linked.map(function (entry) {
            return '<li><a href="staff-intake.html#' + esc(entry.id) + '">' + esc(entry.record.material) +
              '</a><span class="d">' + (entry.record.materialStatus === 'received' ? 'I marrë' : 'Premtuar · ende në pritje') +
              ' · ' + esc(entry.id) + '</span></li>';
          }).join('') + '</ul></section>';
      } catch (_) {
        return '<p class="note note-warn" role="status">Pranimet e lidhura nuk u lexuan.</p>';
      }
    }
  };
  if (!target) return;
  var status = document.getElementById('intake-status');
  var context = O.context();
  var roles = ['staff', 'branch_manager', 'admin', 'tenant_admin'];
  function deny(focus) {
    status.textContent = '';
    target.innerHTML = '<div class="note note-warn" role="alert">Pranimet e zyrës kërkojnë profil të autorizuar. ' +
      '<a href="kalimi-b.html#matrix-switcher">Zgjidh profilin</a></div>';
    if (focus) target.querySelector('a').focus();
  }
  if (!context || !roles.includes(context.role)) {
    deny(false);
    return;
  }

  var staff = Object.values(M.PROFILES).filter(function (p) {
    return p.role === 'staff' && p.tenantId === context.tenantId && p.branchId === context.branchId;
  });
  var channels = { phone: 'Telefon', whatsapp: 'WhatsApp', email: 'Email', desk: 'Sportel' };
  var modes = { preliminary: 'Dosje paraprake', verify: 'Për verifikim', linked: 'Lidhur me dosjen' };
  var renderedId = '';
  function sameProfile() {
    var current = O.context();
    return current && ['userId', 'role', 'tenantId', 'branchId'].every(function (key) {
      return current[key] === context[key];
    });
  }
  function options(values) {
    return Object.entries(values).map(function (entry) {
      return '<option value="' + esc(entry[0]) + '">' + esc(entry[1]) + '</option>';
    }).join('');
  }
  function field(id, label, element) {
    return '<div class="field"><label for="' + id + '">' + label + '</label>' + element + '</div>';
  }
  function input(id, type) {
    return '<input class="input" type="' + (type || 'text') + '" id="' + id + '" name="' + id + '" required maxlength="150">';
  }
  function dossierHref(ref) {
    var fixture = RadhaData.cases.find(function (c) { return (c.refOverride || RadhaData.id(c.n)) === ref; });
    return 'staff-case.html?' + (fixture ? 'id=' + fixture.n : 'ref=' + encodeURIComponent(ref));
  }
  function mayEdit(record) {
    return context.role === 'staff' && (!record || !record.owner || record.owner === context.userId);
  }
  function alert(form, text) {
    var error = form.querySelector('[role="alert"]');
    error.hidden = false;
    error.textContent = text;
    error.focus();
  }
  function taskFor(id, record) {
    return { ref: record.caseRef || id, href: 'staff-intake.html#' + id,
      assigneeId: record.owner || null, next: record.next, due: record.due };
  }
  function intakeReference() {
    var bytes = crypto.getRandomValues(new Uint8Array(8));
    return 'PRN-' + Array.from(bytes, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('').toUpperCase();
  }

  function newForm() {
    var people = Object.fromEntries(staff.map(function (p) { return [p.userId, p.name]; }));
    return '<form id="intake-new" class="card flow" novalidate><h2>Regjistro një pranim</h2>' +
      '<p>Përdorni të dhëna sintetike. Një material i premtuar mbetet në pritje.</p>' +
      field('intake-client', 'Klienti ose kontakti', input('intake-client')) +
      field('intake-channel', 'Kanali', '<select id="intake-channel" name="intake-channel" required><option value="">Zgjidhni kanalin</option>' + options(channels) + '</select>') +
      field('intake-note', 'Çfarë tha klienti', '<textarea id="intake-note" name="intake-note" rows="3" required maxlength="650"></textarea>') +
      field('intake-material', 'Materiali ose dokumentet', input('intake-material')) +
      field('intake-material-status', 'Gjendja e materialit', '<select id="intake-material-status" name="intake-material-status"><option value="promised">Premtuar</option><option value="received">I marrë</option></select>') +
      field('intake-evidence', 'Dëshmia e materialit të marrë', '<input class="input" type="text" id="intake-evidence" name="intake-evidence" maxlength="150" placeholder="Emri i dokumentit ose referenca e burimit">') +
      field('intake-mode', 'Si ta regjistrojmë', '<select id="intake-mode" name="intake-mode"><option value="preliminary">Hap dosje paraprake</option><option value="verify">Lëre për verifikim</option></select>') +
      field('intake-owner', 'Përgjegjësi', '<select id="intake-owner" name="intake-owner"><option value="">Pa përgjegjës</option>' + options(people) + '</select>') +
      field('intake-next', 'Hapi tjetër', input('intake-next')) +
      field('intake-due', 'Afati i kontrollit', input('intake-due', 'date')) +
      '<p class="note note-error" role="alert" tabindex="-1" hidden></p>' +
      '<button class="btn btn-pri" type="submit">Ruaj pranimin</button></form>';
  }

  function readList() {
    return O.records('intake').filter(function (entry) {
      if (entry.record.caseRef) return M.checkAccess('staff', entry.record.caseRef, context).allowed;
      return context.role !== 'staff' || !entry.record.owner || entry.record.owner === context.userId;
    });
  }
  function render(moveFocus) {
    if (!sameProfile()) { deny(moveFocus); return; }
    var previousId = renderedId;
    var id = location.hash.slice(1);
    renderedId = id;
    var rows;
    try {
      rows = readList();
      if (id) {
        var selected = rows.find(function (entry) { return entry.id === id; });
        if (!selected) {
          target.innerHTML = '<p role="alert">Pranimi nuk është i disponueshëm në këtë pamje.</p><a href="#">Kthehu te pranimet</a>';
        } else drawDetails(selected);
        if (moveFocus) (document.getElementById('intake-detail-title') || target.querySelector('a')).focus();
        return;
      }
    } catch (_) {
      target.innerHTML = '<p class="note note-error" role="alert" tabindex="-1">Pranimet nuk u lexuan. Rifreskoni faqen për të provuar përsëri.</p>';
      if (moveFocus) target.querySelector('[role="alert"]').focus();
      return;
    }
    var list = rows.map(function (entry) {
      return '<li><a href="#' + esc(entry.id) + '">' + esc(entry.record.client) + '</a><span class="d">' +
        esc(entry.id) + ' · ' + esc(modes[entry.record.mode]) + '</span></li>';
    }).join('');
    target.innerHTML = '<section class="flow"><h2>Pranimet e regjistruara</h2>' +
      (list ? '<ul class="tasks">' + list + '</ul>' : '<p class="muted">Asnjë pranim në këtë pamje.</p>') +
      '</section>' + (mayEdit() ? newForm() : '');
    if (moveFocus) {
      var back = Array.from(target.querySelectorAll('a[href^="#"]')).find(function (link) { return link.hash === '#' + previousId; });
      (back || document.getElementById('intake-title')).focus();
    }
    var form = document.getElementById('intake-new');
    if (!form) return;
    form.querySelector('#intake-owner').value = context.userId;
    var newId;
    var attempt = {};
    form.onsubmit = function (event) {
      event.preventDefault();
      if (!form.reportValidity()) return;
      var data = new FormData(form);
      var fieldValue = function (key) { return String(data.get('intake-' + key) || '').trim(); };
      var record = { client: fieldValue('client'), channel: fieldValue('channel'), note: fieldValue('note'),
        material: fieldValue('material'), materialStatus: fieldValue('material-status'),
        mode: fieldValue('mode'), owner: fieldValue('owner'), next: fieldValue('next'), due: fieldValue('due'),
        evidence: fieldValue('material-status') === 'received' ? fieldValue('evidence') : '',
        receivedAt: new Date().toISOString() };
      if (![record.client, record.note, record.material, record.next].every(Boolean)) {
        alert(form, 'Plotësoni kontaktin, bisedën, materialin dhe hapin tjetër.');
        return;
      }
      if (record.materialStatus === 'received' && !record.evidence) {
        alert(form, 'Shënoni emrin ose referencën e materialit që keni marrë.');
        return;
      }
      newId = newId || intakeReference();
      persist(form, newId, record, 'Pranimi dhe ndjekja u ruajtën.', null, attempt);
    };
  }
  function sameRecord(first, second) {
    if (!first || !second) return first === second;
    return JSON.stringify(first.record) === JSON.stringify(second.record) &&
      JSON.stringify(first.task) === JSON.stringify(second.task);
  }
  function persist(form, id, record, message, expected, attempt) {
    if (!form.isConnected) return;
    if (!sameProfile()) { deny(true); return; }
    status.textContent = '';
    var payload = { record: record, task: taskFor(id, record) };
    try {
      var latest = O.read('intake', id);
      if (attempt.payload && sameRecord(latest, attempt.payload)) {
        record = latest.record;
        message = 'U konfirmua ruajtja e mëparshme e pranimit.';
      } else if (!sameRecord(latest, expected)) {
        alert(form, 'Pranimi ka ndryshuar. Rifreskoni faqen përpara se të vazhdoni.');
        return;
      } else {
        attempt.payload = payload;
        O.save('intake', id, payload);
      }
    } catch (_) {
      alert(form, 'Ruajtja nuk u konfirmua. Të dhënat janë ende këtu. Provoni përsëri.');
      return;
    }
    var owner = staff.find(function (person) { return person.userId === record.owner; });
    status.textContent = message + ' Referenca: ' + id + '.' + (owner ? ' Përgjegjësi: ' + owner.name + '.' : ' Pa përgjegjës.');
    if (location.hash === '#' + id) render(true);
    else if (record.owner && record.owner !== context.userId) {
      render(false);
      status.focus();
    } else location.hash = id;
  }
  function verifyDossier(ref) {
    if (!sameProfile()) return null;
    var access = M.checkAccess('staff', ref, context);
    if (!access.allowed || access.readOnlyClaims || access.dossier.branchId !== context.branchId ||
        access.dossier.state === 'closed') return null;
    var fixture = RadhaData.cases.find(function (c) { return (c.refOverride || RadhaData.id(c.n)) === ref; });
    if (fixture) return { title: fixture.title };
    if (['CLM-MK-2026-000164', 'CLM-MK-2026-000165'].includes(ref)) return { title: '' };
    var submitted = M.readSubmissions(true).find(function (s) { return s && s.ref === ref; });
    return submitted ? { title: submitted.title } : null;
  }
  function drawDetails(entry) {
    var r = entry.record;
    var dossier = r.caseRef && M.findDossier(r.caseRef);
    var assignedId = dossier ? M.assignedStaffId(dossier, M.readHandover(r.caseRef)) : r.owner;
    var owner = staff.find(function (person) { return person.userId === assignedId; });
    var pairs = [['Referenca e pranimit', entry.id], ['Kanali', channels[r.channel]], ['Çfarë tha klienti', r.note],
      ['Materiali', r.material], ['Gjendja e materialit', r.materialStatus === 'received' ? 'I marrë' : 'Premtuar · ende në pritje'],
      ['Përgjegjësi', owner ? owner.name : 'Pa përgjegjës'], ['Hapi tjetër', r.next],
      ['Afati i kontrollit', RadhaFormat.date(r.due, 'sq')]];
    if (r.evidence) pairs.splice(5, 0, ['Dëshmia e materialit', r.evidence]);
    target.innerHTML = '<section class="card flow"><a href="#">Kthehu te pranimet</a><h2 tabindex="-1" id="intake-detail-title">' + esc(r.client) +
      '</h2><p><strong>' + esc(modes[r.mode]) + '</strong></p><dl class="kv">' + pairs.map(function (pair) {
        return '<dt>' + esc(pair[0]) + '</dt><dd>' + esc(pair[1]) + '</dd>';
      }).join('') + '</dl>' +
      (r.mode === 'preliminary' ? '<p>Kërkesa ende nuk i është paraqitur siguruesit.</p>' : '') +
      (r.caseRef ? '<p><a href="' + esc(dossierHref(r.caseRef)) + '">Hap dosjen ' + esc(r.caseRef) + '</a></p>' : '') +
      (mayEdit(r) && !r.owner ? '<form id="intake-claim"><p role="alert" tabindex="-1" hidden></p><button type="submit" class="btn btn-s">Merre në përgjegjësi</button></form>' : '') +
      '<p><a href="staff-queue.html#v=communication">Hap detyrat në radhë</a></p></section>' +
      (mayEdit(r) && !r.caseRef ? '<form id="intake-link" class="card flow" novalidate><h3>Lidhe me dosjen e verifikuar</h3>' +
        field('intake-reference', 'Referenca e saktë e dosjes', input('intake-reference')) +
        '<p id="intake-link-preview" class="hint" aria-live="polite"></p>' +
        '<label class="choice"><input type="checkbox" id="intake-confirm-link" disabled><span>Kam verifikuar identitetin e klientit dhe që materiali i takon kësaj dosjeje.</span></label>' +
        '<p class="note note-error" role="alert" tabindex="-1" hidden></p>' +
        '<button class="btn btn-s" type="submit">Lidh pranimin</button></form>' : '');
    var claim = document.getElementById('intake-claim');
    var claimAttempt = {};
    if (claim) claim.onsubmit = function (event) {
      event.preventDefault();
      persist(claim, entry.id, Object.assign({}, r, { owner: context.userId }), 'Pranimi kaloi në përgjegjësinë tuaj.', entry, claimAttempt);
    };
    var form = document.getElementById('intake-link');
    if (!form) return;
    var reference = form.querySelector('#intake-reference');
    var confirmation = form.querySelector('#intake-confirm-link');
    var preview = form.querySelector('#intake-link-preview');
    var linkAttempt = {};
    var previewedReference = '';
    reference.addEventListener('input', function () {
      var ref = reference.value.trim().toUpperCase();
      var dossier;
      try { dossier = verifyDossier(ref); } catch (_) {}
      previewedReference = dossier ? ref : '';
      preview.textContent = dossier ? 'Dosja ' + ref + (dossier.title ? ' · ' + dossier.title : '') : '';
      confirmation.disabled = !dossier;
      confirmation.checked = false;
    });
    form.onsubmit = function (event) {
      event.preventDefault();
      if (!sameProfile()) { deny(true); return; }
      if (!form.reportValidity()) return;
      var ref = reference.value.trim().toUpperCase();
      var dossier;
      try { dossier = verifyDossier(ref); } catch (_) {
        alert(form, 'Dosjet nuk u lexuan. Pranimi mbeti i palidhur.');
        return;
      }
      if (!dossier) {
        alert(form, 'Nuk u gjet një dosje aktive e autorizuar me këtë referencë. Pranimi mbeti i palidhur.');
        return;
      }
      if (previewedReference !== ref || confirmation.disabled || !confirmation.checked) {
        alert(form, 'Konfirmoni se e keni verifikuar klientin dhe lidhjen me këtë dosje.');
        return;
      }
      persist(form, entry.id, Object.assign({}, r, { mode: 'linked', caseRef: ref, owner: context.userId }),
        'Pranimi u lidh me dosjen e verifikuar.', entry, linkAttempt);
    };
  }
  function markEdited(event) {
    if (!event.target.form) return;
    event.target.form.dataset.intakeEdited = 'true';
    status.textContent = '';
  }
  target.addEventListener('input', markEdited);
  target.addEventListener('change', markEdited);
  window.addEventListener('hashchange', function () { render(true); });
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return;
    if (!sameProfile()) { deny(false); return; }
    if (target.querySelector('form[data-intake-edited]')) return;
    var active = document.activeElement;
    var restore = active && target.contains(active);
    var href = restore && active.getAttribute('href');
    render(false);
    if (restore) {
      var link = href && Array.from(target.querySelectorAll('a[href]')).find(function (a) { return a.getAttribute('href') === href; });
      (link || document.getElementById(active.id) || document.getElementById('intake-detail-title') || document.getElementById('intake-title')).focus();
    }
  });
  render(false);
})();
