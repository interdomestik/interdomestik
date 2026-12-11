/* Ndërhyrje sintetike në kërkesën për asistencë. */
(function () {
  var ID = 'AST-MK-031';
  var memberRequests = window.RadhaMemberAssistance;
  var methods = { phone: 'Ndihmë me telefon', field: 'Caktim i ekipit në terren' };
  var zoneDay = new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Skopje'
  });

  function hasProfile() {
    return Boolean(sessionStorage.getItem('radha-matrix-ctx'));
  }

  function isPlanned(id) {
    return id === ID || memberRequests.isRequestId(id);
  }

  function validDate(date) {
    return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
  }

  function validRecord(record) {
    if (!record || !['open', 'accepted', 'closed'].includes(record.status)) return false;
    if (!Object.hasOwn(record, 'method')) return true;
    if (!Object.hasOwn(methods, record.method) || !validDate(record.due)) return false;
    return record.method !== 'field' || (typeof record.meeting === 'string' && record.meeting.trim() &&
      typeof record.coordinator === 'string' && record.coordinator.trim());
  }

  function read(id, fallback) {
    try {
      var stored = hasProfile() && !memberRequests.isRequestId(id) ? RadhaOfficeFollowups.read('assistance', id) : null;
      var record = memberRequests.isRequestId(id) ? memberRequests.officeRead(id) : stored ? stored.record : fallback;
      return validRecord(record) ? record : { status: 'unavailable' };
    } catch (_) {
      return { status: 'unavailable' };
    }
  }

  function dossierHref(ref, ctx) {
    var access = RadhaMatrix.checkAccess('staff', ref, ctx);
    if (!access.allowed || access.dossier.branchId !== ctx.branchId) return '';
    var cases = window.RadhaData;
    var builtIn = cases.cases.find(function (item) { return cases.id(item.n) === ref; });
    return builtIn ? 'staff-case.html?id=' + builtIn.n : 'staff-case.html?ref=' + encodeURIComponent(ref);
  }

  function dossierOptions(ctx, esc, memberId, selected) {
    var submitted;
    try { submitted = RadhaMatrix.readSubmissions(true); }
    catch (_) { submitted = []; }
    submitted = submitted.filter(Boolean);
    var refs = new Set(Object.keys(RadhaMatrix.CASES).concat(submitted.map(function (item) { return item.ref; })));
    return Array.from(refs).filter(function (ref) {
      var dossier = RadhaMatrix.findDossier(ref);
      return dossier && dossier.state !== 'closed' && (!memberId || dossier.memberId === memberId) && dossierHref(ref, ctx);
    }).map(function (ref) { return '<option value="' + esc(ref) + '"' + (selected === ref ? ' selected' : '') + '>' + esc(ref) + '</option>'; }).join('');
  }

  function coordinators(ctx) {
    return Object.values(RadhaMatrix.PROFILES).filter(function (profile) {
      return profile.role === 'staff' && profile.tenantId === ctx.tenantId && profile.branchId === ctx.branchId;
    });
  }

  function form(id, action, fields, label, esc) {
    return '<form class="flow office-form" data-office-action="support" data-entry="' + esc(id) + '">' +
      '<p data-support-feedback class="note note-error" role="alert" tabindex="-1" hidden></p>' + fields +
      '<div><button class="btn btn-pri" type="submit" value="' + action + '">' + label + '</button></div></form>';
  }

  function controls(id, saved, ctx, esc) {
    if (!hasProfile()) return '<p><a href="kalimi-b.html#matrix-switcher">Zgjidhni profilin e stafit për të vazhduar</a></p>';
    var memberRequest = memberRequests.isRequestId(id);
    if (!saved.method) {
      var staff = coordinators(ctx).map(function (profile) {
        return '<option value="' + esc(profile.userId) + '">' + esc(profile.name) + '</option>';
      }).join('');
      return form(id, 'plan',
        '<h2>Zgjidhni ndërhyrjen</h2><p class="muted">Telefonata dhe caktimi i ekipit simulohen.</p>' +
        '<div class="field"><label for="office-support-method">Mënyra e ndërhyrjes</label><select class="input" id="office-support-method" name="method" required>' +
        '<option value="">Zgjidhni mënyrën</option><option value="phone">Ndihmë me telefon</option><option value="field">Cakto ekipin në terren</option></select></div>' +
        '<fieldset class="flow" data-support-field hidden disabled><legend>Ekipi në terren</legend>' +
        '<div class="field"><label for="office-support-meet">Vendtakimi i sigurt</label><input class="input" id="office-support-meet" name="meeting" maxlength="180" required></div>' +
        '<div class="field"><label for="office-support-coordinator">Koordinatori</label><select class="input" id="office-support-coordinator" name="coordinator" required><option value="">Zgjidhni koordinatorin</option>' + staff + '</select></div></fieldset>' +
        '<div class="field"><label for="office-support-dossier">Dosja e lidhur</label><select class="input" id="office-support-dossier" name="ref"' + (memberRequest ? '' : ' required') +
        '><option value="">' + (memberRequest ? 'Pa dosje të lidhur' : 'Zgjidhni dosjen') + '</option>' +
        dossierOptions(ctx, esc, saved.memberId, saved.caseRef) + '</select></div>' +
        '<div class="field"><label for="office-support-due">Afati i ndjekjes</label><input class="input" id="office-support-due" name="due" type="date" required></div>',
        'Ruaj ndërhyrjen (simulim)', esc);
    }
    if (!saved.outcome) {
      return form(id, 'outcome',
        '<h2>Regjistro rezultatin e ndërhyrjes</h2><div class="field"><label for="office-support-outcome">Çfarë ndodhi?</label>' +
        '<textarea class="input" id="office-support-outcome" name="outcome" required rows="3" maxlength="350"></textarea></div>' +
        (memberRequest ? memberUpdateField() : ''), 'Ruaj rezultatin', esc);
    }
    return form(id, 'closed',
      '<div class="field"><label for="office-support-reason">Arsyeja e mbylljes</label><textarea class="input" id="office-support-reason" name="reason" required rows="2" maxlength="250"></textarea></div>' +
      (memberRequest ? memberUpdateField() : ''), 'Mbyll kërkesën', esc);
  }

  function memberUpdateField() {
    return '<div class="field"><label for="office-support-member-update">Përditësim për anëtarin (sipas dëshirës)</label>' +
      '<p id="office-support-update-hint" class="hint">Këtë tekst e sheh anëtari në portal. Rezultati i brendshëm mbetet te zyra.</p>' +
      '<textarea id="office-support-member-update" class="input" name="publicUpdate" rows="2" maxlength="250" aria-describedby="office-support-update-hint"></textarea></div>';
  }

  function details(saved, ctx, showPrivate) {
    if (!saved.method || !showPrivate) return [];
    var details = [['Ndërhyrja', methods[saved.method]], ['Afati i ndjekjes', RadhaFormat.date(saved.due, 'sq')]];
    if (saved.method === 'field') {
      var coordinator = coordinators(ctx).find(function (profile) { return profile.userId === saved.coordinator; });
      details.push(['Vendtakimi i sigurt', saved.meeting], ['Koordinatori', coordinator ? coordinator.name : saved.coordinator]);
    }
    if (saved.outcome) details.push(['Rezultati i ndërhyrjes', saved.outcome]);
    return details;
  }

  function nextStep(saved) {
    if (saved.status === 'closed') return 'Asnjë veprim i hapur.';
    if (saved.outcome) return 'Kontrollo rezultatin dhe mbyll kërkesën për asistencë';
    if (saved.method === 'phone') return 'Regjistro rezultatin e ndihmës me telefon';
    if (saved.method === 'field') return 'Regjistro rezultatin e ekipit në terren';
    return 'Përcakto ndërhyrjen për asistencën';
  }

  function canRecordFieldOutcome(saved, ctx) {
    return ctx.role === 'staff' && saved.status === 'accepted' && saved.method === 'field' &&
      saved.coordinator === ctx.userId && !saved.outcome;
  }

  function save(id, saved, action, formData, ctx, href) {
    if (!hasProfile()) throw new Error('Zgjidhni profilin e stafit për të vazhduar.');
    var active = RadhaMatrix.getCtx();
    if (active.role !== 'staff' || active.userId !== ctx.userId || active.tenantId !== ctx.tenantId || active.branchId !== ctx.branchId) {
      throw new Error('Profili aktiv ka ndryshuar. Hapeni përsëri kërkesën.');
    }
    var value = function (name) { return String(formData.get(name) || '').trim(); };
    var next = Object.assign({}, saved);
    var memberRequest = memberRequests.isRequestId(id);
    if (saved.status === 'open' && action === 'accepted') {
      next.status = 'accepted';
      next.owner = ctx.userId;
    } else if (saved.status !== 'accepted' || (saved.owner !== ctx.userId &&
        (action !== 'outcome' || !canRecordFieldOutcome(saved, ctx)))) {
      throw new Error('Vetëm përgjegjësi i kërkesës mund ta ndryshojë ndërhyrjen.');
    } else if (!saved.method && action === 'plan') {
      next.method = value('method');
      next.ref = value('ref');
      next.due = value('due');
      if (!Object.hasOwn(methods, next.method)) throw new Error('Zgjidhni mënyrën e ndërhyrjes.');
      var dossier = next.ref && RadhaMatrix.findDossier(next.ref);
      if ((!next.ref && !memberRequest) || (next.ref && (!dossier || !dossierHref(next.ref, ctx) || dossier.state === 'closed' ||
          (memberRequest && dossier.memberId !== saved.memberId)))) {
        throw new Error('Zgjidhni një dosje të hapur të anëtarit ku keni qasje.');
      }
      if (!validDate(next.due)) {
        throw new Error('Shënoni një datë të vlefshme të ndjekjes.');
      }
      if (next.method === 'field') {
        next.meeting = value('meeting');
        next.coordinator = value('coordinator');
        var known = coordinators(ctx).some(function (profile) { return profile.userId === next.coordinator; });
        if (!next.meeting || !known) throw new Error('Shënoni vendtakimin e sigurt dhe koordinatorin e degës.');
      }
    } else if (saved.method && !saved.outcome && action === 'outcome') {
      next.outcome = value('outcome');
      if (!next.outcome) throw new Error('Shkruani çfarë ndodhi gjatë ndërhyrjes.');
    } else if (saved.outcome && action === 'closed') {
      next.reason = value('reason');
      if (!next.reason) throw new Error('Shkruani arsyen e mbylljes.');
      next.status = 'closed';
    } else {
      throw new Error('Regjistroni ndërhyrjen dhe rezultatin përpara mbylljes.');
    }
    if (memberRequest) {
      var publicUpdate = value('publicUpdate');
      if (publicUpdate && (action === 'outcome' || action === 'closed')) {
        if (publicUpdate.length > 250) throw new Error('Përditësimi për anëtarin mund të ketë deri në 250 shenja.');
        next.publicUpdate = publicUpdate;
      }
      try { memberRequests.officeSave(id, saved, next); }
      catch (error) {
        if (error.name === 'QuotaExceededError' || error.name === 'SecurityError') {
          throw new Error('Ndryshimi nuk u ruajt. Të dhënat mbetën në formular. Provoni përsëri.');
        }
        throw error;
      }
      return;
    }
    var task = next.status === 'closed' ? null : {
      ref: next.ref || '',
      href: href,
      assigneeId: next.method === 'field' && !next.outcome ? next.coordinator : next.owner,
      next: nextStep(next) + ' · ' + id,
      due: next.due || zoneDay.format(new Date())
    };
    try { RadhaOfficeFollowups.save('assistance', id, { record: next, task: task }); }
    catch (_) { throw new Error('Ndryshimi nuk u ruajt. Të dhënat mbetën në formular. Provoni përsëri.'); }
  }

  window.RadhaOfficeAssistance = { id: ID, isPlanned: isPlanned, hasProfile: hasProfile, read: read, controls: controls, details: details,
    dossierHref: dossierHref, nextStep: nextStep, canRecordFieldOutcome: canRecordFieldOutcome, save: save };
})();
