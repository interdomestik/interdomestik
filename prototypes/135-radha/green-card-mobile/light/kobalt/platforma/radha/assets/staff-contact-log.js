(function () {
  var logPrefix = 'radha-staff-contact-log:';
  var workday = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  var fields = ['said', 'missing', 'state', 'next'];
  var translations = {
    contact: ['Regjistro komunikimin me klientin', 'Record contact with the client', 'Евидентирајте ја комуникацијата со клиентот'],
    contacts: ['Komunikimet me klientin', 'Contact with the client', 'Комуникации со клиентот'],
    contactReadError: ['Komunikimet e regjistruara nuk u lexuan. Rifreskoni dosjen për ta provuar përsëri.', 'Recorded communications could not be read. Refresh the case to try again.', 'Евидентираните комуникации не може да се прочитаат. Освежете го предметот и обидете се повторно.'],
    channel: ['Kanali', 'Channel', 'Канал'],
    chooseChannel: ['Zgjidhni kanalin', 'Choose a channel', 'Изберете канал'],
    channelRequired: ['Zgjidhni kanalin e komunikimit.', 'Choose the communication channel.', 'Изберете канал за комуникација.'],
    telephone: ['Telefon', 'Phone', 'Телефон'],
    said: ['Çfarë tha klienti', 'What the client said', 'Што кажа клиентот'],
    saidRequired: ['Shkruani çfarë tha klienti.', 'Enter what the client said.', 'Внесете што кажа клиентот.'],
    missing: ['Çfarë mungon', 'What is missing', 'Што недостига'],
    missingRequired: ['Shënoni çfarë mungon ose se nuk mungon asgjë.', 'Enter what is missing or say that nothing is missing.', 'Наведете што недостига или дека ништо не недостига.'],
    state: ['Gjendja pas komunikimit', 'Status after the contact', 'Статус по комуникацијата'],
    stateRequired: ['Shënoni gjendjen e dosjes pas komunikimit.', 'Enter the case status after the contact.', 'Внесете го статусот на предметот по комуникацијата.'],
    next: ['Hapi tjetër', 'Next step', 'Следен чекор'],
    nextRequired: ['Shkruani çfarë duhet të bëjë trajtuesi.', 'Enter what the case handler should do next.', 'Внесете што треба да направи одговорното лице.'],
    due: ['Afati i kontrollit', 'Follow-up date', 'Датум за следење'],
    dueRequired: ['Shënoni datën e kontrollit.', 'Enter the follow-up date.', 'Внесете го датумот за следење.'],
    saveContact: ['Ruaj komunikimin', 'Save contact record', 'Зачувај ја комуникацијата'],
    cancel: ['Anulo', 'Cancel', 'Откажи'],
    selectStaff: ['Zgjidhni profilin e stafit të caktuar te dosja për të regjistruar komunikimin.', 'Select the staff profile assigned to the case to record the contact.', 'Изберете го профилот на лицето задолжено за предметот за да ја евидентирате комуникацијата.'],
    openRoles: ['Hap matricën e roleve', 'Open the role matrix', 'Отвори ја матрицата на улоги'],
    contactDenied: ['Nuk keni më leje të regjistroni komunikim në këtë dosje.', 'You no longer have permission to record contact on this case.', 'Веќе немате дозвола да евидентирате комуникација за овој предмет.'],
    contactSaveError: ['Komunikimi nuk u ruajt. Të dhënat janë ende këtu. Provoni përsëri.', 'The contact record could not be saved. Your entries are still here. Try again.', 'Комуникацијата не е зачувана. Податоците се сè уште тука. Обидете се повторно.'],
    contactSaved: ['Komunikimi u regjistrua në dosje.', 'The contact was recorded in the case.', 'Комуникацијата е евидентирана во предметот.'],
    openTask: ['Hap detyrën në radhë', 'Open the task in the queue', 'Отвори ја задачата во редицата'],
    requestDocument: ['Kërko dokument nga anëtari', 'Request a document from the member', 'Побарај документ од членот'],
    write: ['Shkruaji anëtarit', 'Write to the member', 'Напиши му на членот'],
    document: ['Dokumenti i kërkuar', 'Requested document', 'Побаран документ'],
    documentRequired: ['Shkruani emrin e dokumentit', 'Enter the document name', 'Внесете го името на документот'],
    reason: ['Arsyeja për anëtarin', 'Reason for the member', 'Причина за членот'],
    reasonRequired: ['Shkruani arsyen', 'Enter the reason', 'Внесете ја причината'],
    deadline: ['Afati', 'Deadline', 'Краен рок'],
    deadlineRequired: ['Zgjidhni afatin', 'Choose a deadline', 'Изберете краен рок'],
    demoFailure: ['Demo: simulo dështimin e ruajtjes', 'Demo: simulate a save failure', 'Демо: симулирај неуспешно зачувување'],
    sendRequest: ['Dërgo kërkesën (simulim)', 'Send request (simulation)', 'Испрати барање (симулација)'],
    requestUnconfirmed: ['Ruajtja e kërkesës nuk u konfirmua.', 'The request save could not be confirmed.', 'Зачувувањето на барањето не е потврдено.'],
    requestSaveError: ['Nuk arritëm ta ruajmë kërkesën.', 'We could not save the request.', 'Не успеавме да го зачуваме барањето.'],
    retrySavedInput: ['Të dhënat janë ende këtu. Provoni përsëri.', 'Your entries are still here. Try again.', 'Податоците се сè уште тука. Обидете се повторно.'],
    requestSent: ['Kërkesa për dokument u dërgua (simulim)', 'Document request sent (simulation)', 'Барањето за документ е испратено (симулација)'],
    caseLabel: ['dosja', 'case', 'предмет'],
    messageLabel: ['Mesazhi (nënshkruar «Ekipi i rastit»)', 'Message (signed “Case team”)', 'Порака (потпишана „Тимот за предметот“)'],
    messageRequired: ['Shkruani mesazhin', 'Enter the message', 'Внесете ја пораката'],
    sendMessage: ['Dërgo mesazhin (simulim)', 'Send message (simulation)', 'Испрати порака (симулација)'],
    messageUnconfirmed: ['Ruajtja e mesazhit nuk u konfirmua.', 'The message save could not be confirmed.', 'Зачувувањето на пораката не е потврдено.'],
    messageSaveError: ['Nuk arritëm ta ruajmë mesazhin.', 'We could not save the message.', 'Не успеавме да ја зачуваме пораката.'],
    messageSent: ['Mesazhi u dërgua te anëtari (simulim)', 'Message sent to the member (simulation)', 'Пораката е испратена до членот (симулација)'],
    caseTeamSignature: ['nënshkruar «Ekipi i rastit» te dosja', 'signed “Case team” in case', 'потпишана „Тимот за предметот“ за предметот'],
    messageToMember: ['Ekipi i rastit dërgoi mesazh te anëtari: ', 'The case team sent a message to the member: ', 'Тимот за предметот испрати порака до членот: '],
    messageToOffice: ['Anëtari dërgoi mesazh te zyra: ', 'The member sent a message to the office: ', 'Членот испрати порака до канцеларијата: '],
    logRequested: ['Zyra kërkoi dokumentin', 'The office requested the document', 'Канцеларијата го побара документот'],
    logReceived: ['Anëtari dorëzoi dokumentin', 'The member submitted the document', 'Членот го достави документот'],
    forRequest: ['për kërkesën', 'for the request', 'за барањето'],
    messageReadError: ['Biseda nuk u lexua plotësisht.', 'The full conversation could not be loaded.', 'Целиот разговор не може да се вчита.'],
    retryRead: ['Lexo bisedën përsëri', 'Retry loading conversation', 'Обидете се повторно да го вчитате разговорот'],
    downloadError: ['Dokumenti nuk mund të shkarkohet. Provoni përsëri.', 'The document could not be downloaded. Try again.', 'Документот не може да се преземе. Обидете се повторно.'],
    policeReport: ['Procesverbali i policisë', 'Police report', 'Полициски записник'],
    prepareRequest: ['Na duhet për ta përgatitur kërkesën', 'We need it to prepare the claim', 'Ни треба за да го подготвиме барањето']
  };

  function locale() {
    return Radha.communicationLocale?.() || 'sq';
  }

  function copy(key) {
    return translations[key][{ sq: 0, en: 1, mk: 2 }[locale()] ?? 1];
  }

  function text(key) {
    return '<span data-staff-communication-copy="' + key + '">' + Radha.esc(copy(key)) + '</span>';
  }

  function required(key) {
    return 'data-staff-communication-required="' + key + '" data-req="' + Radha.esc(copy(key)) + '"';
  }

  function localizedTime(iso, kind) {
    return '<time data-staff-communication-time="' + kind + '" datetime="' + Radha.esc(iso) + '">' +
      Radha.esc(RadhaFormat[kind](iso, locale())) + '</time>';
  }

  function localize(root) {
    var chosen = locale();
    root.querySelectorAll('[data-staff-communication-locale]').forEach(function (node) {
      node.lang = RadhaFormat.LANG[chosen];
    });
    root.querySelectorAll('[data-staff-communication-copy]').forEach(function (node) {
      var value = copy(node.dataset.staffCommunicationCopy);
      if (node.textContent !== value) node.textContent = value;
    });
    root.querySelectorAll('[data-staff-communication-required]').forEach(function (node) {
      node.dataset.req = copy(node.dataset.staffCommunicationRequired);
    });
    root.querySelectorAll('[data-staff-communication-time]').forEach(function (node) {
      node.textContent = RadhaFormat[node.dataset.staffCommunicationTime](node.dateTime, chosen);
    });
    root.querySelectorAll('[data-staff-communication-default]').forEach(function (node) {
      var replacement = copy(node.dataset.staffCommunicationDefault);
      if (node.value === node.defaultValue) node.value = replacement;
      node.defaultValue = replacement;
    });
  }


  function storageKey(scope) {
    return logPrefix + encodeURIComponent(scope.tenantId) + ':' + encodeURIComponent(scope.ref);
  }

  function read(key) {
    var entries = JSON.parse(sessionStorage.getItem(key) || '[]');
    if (!Array.isArray(entries) || entries.some(function (entry) {
      return !entry || typeof entry.id !== 'string' || typeof entry.actor !== 'string' ||
        (entry.channel !== 'Telefon' && entry.channel !== 'WhatsApp') ||
        typeof entry.at !== 'string' || !Number.isFinite(Date.parse(entry.at)) ||
        typeof entry.due !== 'string' || !Number.isFinite(Date.parse(entry.due)) ||
        (entry.followUp && !/^\d{4}-\d{2}-\d{2}$/.test(entry.due)) ||
        fields.some(function (field) { return typeof entry[field] !== 'string' || !entry[field].trim(); });
    })) throw new Error('Regjistri nuk u lexua.');
    return entries;
  }

  function tasks() {
    var matrix = window.RadhaMatrix;
    if (!sessionStorage.getItem('radha-matrix-ctx')) return [];
    var actor = matrix.getCtx();
    if (['staff', 'branch_manager', 'admin', 'tenant_admin'].indexOf(actor.role) === -1) return [];
    var prefix = logPrefix + encodeURIComponent(actor.tenantId) + ':';
    var today = Date.parse(workday.format(new Date()));
    var profiles = Object.values(matrix.PROFILES);
    var data = window.RadhaData;
    var result = [];
    for (var i = 0; i < sessionStorage.length; i++) {
      var key = sessionStorage.key(i);
      if (!key || !key.startsWith(prefix)) continue;
      var ref = decodeURIComponent(key.slice(prefix.length));
      var access = matrix.checkAccess('staff', ref, actor);
      if (!access.allowed || access.dossier.state === 'closed' ||
          (actor.role === 'staff' && access.readOnlyClaims)) continue;
      var ownerId = matrix.assignedStaffId(access.dossier, matrix.readHandover(ref, true));
      if (actor.role === 'staff' && ownerId !== actor.userId) continue;
      var owner = profiles.find(function (profile) {
        return profile.userId === ownerId && profile.tenantId === access.dossier.tenantId;
      });
      var fixture = data.cases.find(function (item) { return (item.refOverride || data.id(item.n)) === ref; });
      var href = 'staff-case.html?' + (fixture ? 'id=' + fixture.n : 'ref=' + encodeURIComponent(ref));
      read(key).forEach(function (entry) {
        if (entry.followUp !== true) return;
        result.push({
          id: entry.id, ref: ref, href: href, assignee: owner ? owner.name : ownerId || 'Pa përgjegjës',
          assigneeId: ownerId, next: entry.next, due: entry.due,
          days: (Date.parse(entry.due) - today) / 86400000
        });
      });
    }
    return result.sort(function (a, b) {
      return a.days - b.days || a.ref.localeCompare(b.ref) || a.id.localeCompare(b.id);
    });
  }

  function render(scope) {
    if (!scope) return '';
    var entries;
    try {
      entries = read(storageKey(scope));
    } catch (e) {
      return '<p data-staff-communication-locale class="note note-error" role="alert">' + text('contactReadError') + '</p>';
    }
    if (!entries.length) return '';
    var esc = Radha.esc;
    return '<section data-staff-communication-locale class="card flow" aria-labelledby="staff-contact-title">' +
      '<h2 id="staff-contact-title">' + text('contacts') + '</h2>' +
      entries.map(function (entry) {
        return '<article><h3>' + (entry.channel === 'Telefon' ? text('telephone') : esc(entry.channel)) + '</h3><p class="muted">' +
          esc(entry.actor) + ' · ' + localizedTime(entry.at, 'dateTime') + '</p>' +
          '<dl class="kv">' + fields.map(function (field) {
            return '<dt>' + text(field) + '</dt><dd>' + esc(entry[field]).replace(/\r?\n/g, '<br>') + '</dd>';
          }).join('') + '<dt>' + text('due') + '</dt><dd>' + localizedTime(entry.due, 'date') +
          '</dd></dl></article>';
      }).join('') + '</section>';
  }

  function bind(button, panel, getScope) {
    if (!button) return;
    button.onclick = function () {
      var scope = getScope();
      if (!scope || !scope.mayWrite) {
        panel.innerHTML = '<div data-staff-communication-locale class="note note-warn" role="status" tabindex="-1"><p>' +
          text('selectStaff') + '</p><a href="kalimi-b.html#matrix-switcher">' + text('openRoles') + '</a></div>';
        localize(panel);
        panel.firstElementChild.focus();
        return;
      }
      var key = storageKey(scope);
      var id = window.crypto.randomUUID();
      panel.innerHTML = '<form data-communication-form data-staff-communication-locale class="card flow" id="f-staff-contact" novalidate aria-labelledby="staff-contact-form-title">' +
        '<h3 id="staff-contact-form-title">' + text('contact') + '</h3><div data-errsum></div>' +
        '<div class="field"><label for="staff-contact-channel">' + text('channel') + '</label><select id="staff-contact-channel" ' +
        required('channelRequired') + '><option value="" data-staff-communication-copy="chooseChannel">' + copy('chooseChannel') +
        '</option><option value="Telefon" data-staff-communication-copy="telephone">' + copy('telephone') +
        '</option><option value="WhatsApp">WhatsApp</option></select></div>' +
        fields.map(function (field) {
          return '<div class="field"><label for="staff-contact-' + field + '">' + text(field) + '</label>' +
            '<textarea rows="2" id="staff-contact-' + field + '" ' + required(field + 'Required') + '></textarea></div>';
        }).join('') + '<div class="field"><label for="staff-contact-due">' + text('due') + '</label>' +
        '<input id="staff-contact-due" type="date" ' + required('dueRequired') + '></div>' +
        '<div class="note note-error" id="staff-contact-error" role="alert" hidden></div>' +
        '<div class="btn-row"><button class="btn btn-pri btn-s" type="submit">' + text('saveContact') + '</button>' +
        '<button class="btn btn-s" id="staff-contact-cancel" type="button">' + text('cancel') + '</button></div></form>';
      localize(panel);
      var form = panel.firstElementChild;
      var channel = form.querySelector('#staff-contact-channel');
      var error = form.querySelector('#staff-contact-error');
      channel.focus();
      form.querySelector('#staff-contact-cancel').onclick = function () {
        panel.innerHTML = '';
        button.focus();
      };
      form.onsubmit = function (event) {
        event.preventDefault();
        error.hidden = true;
        var current = getScope();
        if (!current || !current.mayWrite || storageKey(current) !== key || current.actorId !== scope.actorId) {
          error.innerHTML = text('contactDenied');
          error.hidden = false;
          return;
        }
        if (!Radha.validate(form)) return;
        var entry = {
          id: id, actor: current.actor, at: new Date().toISOString(), channel: channel.value,
          due: form.querySelector('#staff-contact-due').value, followUp: true
        };
        fields.forEach(function (field) {
          entry[field] = form.querySelector('#staff-contact-' + field).value.trim();
        });
        try {
          var entries = read(key);
          var payload = JSON.stringify([entry].concat(entries.filter(function (item) { return item.id !== id; })));
          sessionStorage.setItem(key, payload);
          if (sessionStorage.getItem(key) !== payload) throw new Error('Ruajtja nuk u verifikua.');
        } catch (e) {
          error.innerHTML = text('contactSaveError');
          error.hidden = false;
          return;
        }
        var contactLog = document.getElementById('staff-contact-log');
        contactLog.innerHTML = render(current);
        localize(contactLog);
        panel.innerHTML = '<p data-staff-communication-locale class="note note-ok" role="status" tabindex="-1">' +
          text('contactSaved') + ' <a href="staff-queue.html#v=communication">' + text('openTask') + '</a></p>';
        localize(panel);
        panel.firstElementChild.focus();
      };
    };
  }

  window.RadhaStaffContactLog = { bind: bind, copy: copy, text: text, required: required, time: localizedTime, localize: localize, render: render, tasks: tasks };
})();
