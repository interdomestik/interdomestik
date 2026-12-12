/* Dokumente sintetike që agjenti i lidh me një dosje të autorizuar. */
(function () {
  'use strict';

  var Matrix = window.RadhaMatrix;
  var formats = {
    pdf: ['application/pdf'],
    jpg: ['image/jpeg'],
    jpeg: ['image/jpeg'],
    png: ['image/png'],
    heic: ['image/heic', 'image/heif'],
    heif: ['image/heic', 'image/heif'],
  };
  var maxBytes = 10 * 1024 * 1024;
  var denied = 'Dokumenti nuk është në dispozicion për këtë profil.';
  var db;

  function scope(surface, ref) {
    try {
      Matrix.syncProfile();
      if (!sessionStorage.getItem('radha-matrix-ctx')) return null;
      var actor = Matrix.getCtx();
      if (actor.role !== surface || !actor.userId) return null;
      var access = Matrix.checkAccess(surface, ref, actor);
      var dossier = access.allowed && access.dossier;
      if (!dossier || dossier.ref !== ref || dossier.state === 'draft' || !dossier.agentId ||
          dossier.tenantId !== actor.tenantId || dossier.branchId !== actor.branchId ||
          (surface === 'agent' && dossier.state === 'closed') || access.readOnlyClaims) return null;
      return {
        actor: actor.userId,
        prefix: [dossier.tenantId, dossier.branchId, dossier.agentId, ref].map(encodeURIComponent).join(':') + ':',
      };
    } catch (_) { return null; }
  }

  function ensureScope(surface, ref, expected) {
    var current = scope(surface, ref);
    if (!expected || current?.prefix !== expected.prefix || current.actor !== expected.actor) throw new Error(denied);
  }

  function openDatabase() {
    if (!db) {
      db = new Promise(function (resolve, reject) {
        var req = indexedDB.open('radha-agent-case-files', 1);
        req.onupgradeneeded = function () { req.result.createObjectStore('files'); };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
        req.onblocked = function () { reject(new Error('Regjistri i dokumenteve nuk u hap.')); };
      }).catch(function (error) {
        db = null;
        throw error;
      });
    }
    return db;
  }

  async function storage(mode, action) {
    var database = await openDatabase();
    return new Promise(function (resolve, reject) {
      var tx = database.transaction('files', mode);
      var req;
      try {
        req = action(tx.objectStore('files'));
      } catch (error) {
        reject(error);
        return;
      }
      tx.oncomplete = function () { resolve(req.result); };
      tx.onabort = function () { reject(req.error || tx.error); };
    });
  }

  function validRecord(record, prefix) {
    return record && record.prefix === prefix && typeof record.id === 'string' && typeof record.name === 'string' &&
      typeof record.mime === 'string' && typeof record.createdAt === 'string' && record.blob &&
      typeof record.blob.arrayBuffer === 'function' && record.blob.size === record.size;
  }

  function metadata(record) {
    return { id: record.id, name: record.name, size: record.size, mime: record.mime, createdAt: record.createdAt };
  }

  async function list(surface, ref) {
    var access = scope(surface, ref);
    if (!access) throw new Error(denied);
    var rows = await storage('readonly', function (store) {
      return store.getAll(IDBKeyRange.bound(access.prefix, access.prefix + '\uffff'));
    });
    ensureScope(surface, ref, access);
    if (!rows.every(function (record) { return validRecord(record, access.prefix); })) throw new Error('Regjistri nuk u lexua.');
    return rows.map(metadata).sort(function (a, b) {
      return b.createdAt.localeCompare(a.createdAt) || a.name.localeCompare(b.name, 'sq');
    });
  }

  function fileType(file) {
    var pieces = file.name.split('.');
    var extension = pieces.length > 1 ? pieces.at(-1).toLowerCase() : '';
    return Object.hasOwn(formats, extension) ? formats[extension] : null;
  }

  function fileError(file) {
    var types = fileType(file);
    if (!types || (file.type && file.type !== 'application/octet-stream' && !types.includes(file.type))) {
      return 'Zgjidhni PDF, JPG, PNG, HEIC ose HEIF.';
    }
    if (!file.size) return 'Skedari është bosh. Zgjidhni një dokument tjetër.';
    if (file.size > maxBytes) return 'Skedari kalon kufirin prej 10 MB.';
    return '';
  }

  async function sameBytes(record, bytes) {
    if (record.size !== bytes.byteLength) return false;
    var previous = new Uint8Array(await record.blob.arrayBuffer());
    var current = new Uint8Array(bytes);
    return previous.every(function (byte, index) { return byte === current[index]; });
  }

  async function save(ref, file, mounted) {
    var access = scope('agent', ref);
    if (!access || fileError(file)) throw new Error(denied);
    var bytes = await file.arrayBuffer();
    if (bytes.byteLength !== file.size) throw new Error('Skedari nuk u lexua.');
    var base = encodeURIComponent(file.name) + ':' + file.size;
    var mime = file.type && file.type !== 'application/octet-stream' ? file.type : fileType(file)[0];
    function check() {
      if (!mounted()) throw new Error(denied);
      ensureScope('agent', ref, access);
    }

    for (var slot = 0; ; ) {
      check();
      var id = base + ':' + slot;
      var key = access.prefix + id;
      var existing = await storage('readonly', function (store) { return store.get(key); });
      if (existing) {
        if (!validRecord(existing, access.prefix) || existing.id !== id) throw new Error('Dëftesa nuk u lexua.');
        var found = await sameBytes(existing, bytes);
        check();
        if (found) return { entry: metadata(existing), duplicate: true };
        slot += 1;
        continue;
      }

      var record = {
        prefix: access.prefix,
        id: id,
        name: file.name,
        size: file.size,
        mime: mime,
        createdAt: new Date().toISOString(),
        blob: new Blob([bytes], { type: mime }),
      };
      try {
        await storage('readwrite', function (store) {
          check();
          return store.add(record, key);
        });
      } catch (error) {
        if (error?.name === 'ConstraintError') continue;
        throw error;
      }
      var confirmed = await storage('readonly', function (store) { return store.get(key); });
      if (!validRecord(confirmed, access.prefix) || confirmed.id !== id || !await sameBytes(confirmed, bytes)) {
        throw new Error('Ruajtja nuk u konfirmua.');
      }
      check();
      return { entry: metadata(confirmed), duplicate: false };
    }
  }

  async function download(surface, ref, id, mounted) {
    var access = scope(surface, ref);
    if (!access || typeof id !== 'string' || !id) throw new Error(denied);
    var record = await storage('readonly', function (store) { return store.get(access.prefix + id); });
    ensureScope(surface, ref, access);
    if (!validRecord(record, access.prefix) || record.id !== id || (mounted && !mounted())) throw new Error(denied);
    var url = URL.createObjectURL(record.blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = record.name;
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }
    return record.name;
  }

  function element(tag, value, className) {
    var node = document.createElement(tag);
    if (value) node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  var serbianFileLabels = {
    "Dokumentet që i shtoni dosjes": "Dokumenti koje dodajete predmetu",
    "Zgjidhni dokumente sintetike për këtë dosje. PDF, JPG, PNG, HEIC ose HEIF deri në 10 MB secili.": "Izaberite probne dokumente za ovaj predmet. Dozvoljeni formati su PDF, JPG, PNG, HEIC i HEIF, do 10 MB po datoteci.",
    "Zgjidhni dokumentet": "Izaberite dokumente",
    "Ruaj dokumentet në dosje": "Sačuvajte dokumente u predmetu",
    "Hiqi nga përzgjedhja": "Uklonite iz izbora",
    "Po lexohen dokumentet e ruajtura…": "Učitavanje sačuvanih dokumenata…",
    "Zgjidhni PDF, JPG, PNG, HEIC ose HEIF.": "Izaberite PDF, JPG, PNG, HEIC ili HEIF.",
    "Skedari është bosh. Zgjidhni një dokument tjetër.": "Datoteka je prazna. Izaberite drugi dokument.",
    "Skedari kalon kufirin prej 10 MB.": "Datoteka je veća od 10 MB.",
    "Hiqe": "Uklonite",
    "Hiqe dokumentin ": "Uklonite dokument ",
    " nga përzgjedhja": " iz izbora",
    "Ende nuk keni ruajtur dokumente në këtë dosje.": "Još niste sačuvali dokumente u ovom predmetu.",
    "Ruajtur më ": "Sačuvano ",
    "Shkarko": "Preuzmite",
    "Shkarko dokumentin ": "Preuzmite dokument ",
    "Dokumentet e ruajtura nuk u lexuan.": "Sačuvani dokumenti nisu učitani.",
    "Provo leximin përsëri": "Pokušajte ponovo da učitate",
    "Dokumentet e zgjedhura ruhen kur të shtypni «Ruaj dokumentet në dosje».": "Izabrani dokumenti se čuvaju kada pritisnete „Sačuvajte dokumente u predmetu“.",
    "Përzgjedhja u pastrua.": "Izbor je poništen.",
    "Dokumenti u hoq nga përzgjedhja.": "Dokument je uklonjen iz izbora.",
    "Zgjidhni të paktën një dokument.": "Izaberite bar jedan dokument.",
    "Po ruhen dokumentet…": "Čuvanje dokumenata…",
    "Ruajtja nuk u konfirmua. Skedari mbetet i zgjedhur për riprovë.": "Čuvanje nije potvrđeno. Datoteka ostaje izabrana za ponovni pokušaj.",
    "Disa dokumente u ruajtën. Kontrolloni dokumentet që mbetën të zgjedhura.": "Neki dokumenti su sačuvani. Proverite dokumente koji su ostali izabrani.",
    "Kontrolloni njoftimin pranë secilit skedar të zgjedhur.": "Proverite obaveštenje pored svake izabrane datoteke.",
    "Ruajtja u konfirmua, por lista nuk u lexua. Provo leximin përsëri.": "Čuvanje je potvrđeno, ali spisak nije učitan. Pokušajte ponovo da ga učitate.",
    "Dokumentet ishin ruajtur më parë në këtë dosje.": "Dokumenti su ranije sačuvani u ovom predmetu.",
    "Dokumenti u ruajt në dosje.": "Dokument je sačuvan u predmetu.",
    "Dokumentet u ruajtën në dosje.": "Dokumenti su sačuvani u predmetu.",
    "Po përgatitet shkarkimi…": "Priprema preuzimanja…",
    "Shkarkimi filloi.": "Preuzimanje je počelo.",
    "Shkarkimi nuk filloi. Provoni përsëri.": "Preuzimanje nije počelo. Pokušajte ponovo."
  };

  function mountAgent(section, ref) {
    var access = scope('agent', ref);
    if (!access) return;
    var isSerbian = window.Radha.locale === 'sr';
    section.lang = isSerbian ? 'sr-Latn' : 'sq';
    function label(source) {
      return isSerbian && Object.hasOwn(serbianFileLabels, source) ? serbianFileLabels[source] : source;
    }
    section.id = 'agent-case-documents';
    section.className = 'staff-actions flow';
    section.setAttribute('aria-labelledby', 'agent-case-files-title');
    section.innerHTML =
      '<h2 id="agent-case-files-title">' + label('Dokumentet që i shtoni dosjes') + '</h2>' +
      '<p id="agent-case-file-help">' + label('Zgjidhni dokumente sintetike për këtë dosje. PDF, JPG, PNG, HEIC ose HEIF deri në 10 MB secili.') + '</p>' +
      '<form id="agent-case-file-form" class="flow" novalidate>' +
      '<div class="field"><label for="agent-case-file">' + label('Zgjidhni dokumentet') + '</label>' +
      '<input id="agent-case-file" class="input" type="file" multiple aria-describedby="agent-case-file-help agent-case-file-feedback" ' +
      'accept=".pdf,.jpg,.jpeg,.png,.heic,.heif,application/pdf,image/jpeg,image/png,image/heic,image/heif"></div>' +
      '<div id="agent-case-file-selection" aria-live="polite"></div>' +
      '<div class="btn-row"><button class="btn btn-pri" type="submit" id="agent-case-file-submit">' + label('Ruaj dokumentet në dosje') + '</button>' +
      '<button class="btn" type="button" id="agent-case-file-remove-all" hidden>' + label('Hiqi nga përzgjedhja') + '</button></div></form>' +
      '<p id="agent-case-file-feedback" role="status"></p>' +
      '<div id="agent-case-files-list" class="flow" aria-busy="true"><p class="muted">' + label('Po lexohen dokumentet e ruajtura…') + '</p></div>';

    var form = section.querySelector('#agent-case-file-form');
    var picker = section.querySelector('#agent-case-file');
    var selection = section.querySelector('#agent-case-file-selection');
    var submit = section.querySelector('#agent-case-file-submit');
    var clear = section.querySelector('#agent-case-file-remove-all');
    var results = section.querySelector('#agent-case-files-list');
    var feedback = section.querySelector('#agent-case-file-feedback');
    var pending = [];
    var serial = 0;
    var busy = false;
    var readVersion = 0;

    function mounted() {
      if (!section.isConnected) return false;
      var current = scope('agent', ref);
      return current?.prefix === access.prefix && current.actor === access.actor;
    }

    function status(state, message) {
      feedback.dataset.state = state;
      feedback.textContent = message;
    }

    function renderSelection() {
      selection.replaceChildren();
      clear.hidden = pending.length === 0;
      clear.disabled = busy;
      if (!pending.length) return;
      var rows = element('ul', '', 'flow');
      pending.forEach(function (item) {
        var row = element('li', '', 'flow');
        row.dataset.agentDocumentPending = String(item.id);
        row.append(element('b', item.file.name));
        if (item.message) row.append(element('p', label(item.message)));
        var remove = element('button', label('Hiqe'), 'btn btn-s');
        remove.type = 'button';
        remove.dataset.agentDocumentRemove = String(item.id);
        remove.setAttribute('aria-label', label('Hiqe dokumentin ') + item.file.name + label(' nga përzgjedhja'));
        remove.disabled = busy;
        row.append(remove);
        rows.append(row);
      });
      selection.append(rows);
    }

    async function renderList(restoreId, confirmedIds) {
      var version = ++readVersion;
      results.setAttribute('aria-busy', 'true');
      try {
        var documents = await list('agent', ref);
        if (!mounted() || version !== readVersion) return false;
        if (confirmedIds) documents = documents.filter(function (entry) { return confirmedIds.has(entry.id); });
        results.replaceChildren();
        if (!documents.length) results.append(element('p', label('Ende nuk keni ruajtur dokumente në këtë dosje.'), 'muted'));
        var restoreTo;
        documents.forEach(function (entry) {
          var row = element('article', '', 'flow');
          row.dataset.agentDocumentId = entry.id;
          var time = element('time', window.Radha.F.dateTime(entry.createdAt, isSerbian ? 'sr' : 'sq'));
          time.dateTime = entry.createdAt;
          var info = element('p', '', 'muted');
          info.append(label('Ruajtur më '), time);
          var getFile = element('button', label('Shkarko'), 'btn btn-s');
          getFile.type = 'button';
          getFile.setAttribute('aria-label', label('Shkarko dokumentin ') + entry.name);
          getFile.dataset.agentDocumentDownload = entry.id;
          row.append(element('b', entry.name), info, getFile);
          results.append(row);
          if (entry.id === restoreId) restoreTo = getFile;
        });
        if (restoreId) (restoreTo || picker).focus();
        return true;
      } catch (_) {
        if (!mounted() || version !== readVersion) return false;
        var message = element('p', label('Dokumentet e ruajtura nuk u lexuan.'), 'note note-error');
        message.id = 'agent-case-files-read-error';
        message.setAttribute('role', 'alert');
        var retry = element('button', label('Provo leximin përsëri'), 'btn btn-s');
        retry.type = 'button';
        retry.id = 'agent-case-files-retry';
        results.replaceChildren(message, retry);
        return false;
      } finally {
        if (version === readVersion) results.setAttribute('aria-busy', 'false');
      }
    }

    picker.addEventListener('change', function () {
      if (!mounted() || busy) return;
      var chosen = Array.from(picker.files);
      if (!chosen.length) return;
      chosen.forEach(function (file) {
        var problem = fileError(file);
        pending.push({ id: ++serial, file: file, problem: problem, message: problem });
      });
      picker.value = '';
      renderSelection();
      status('ready', label('Dokumentet e zgjedhura ruhen kur të shtypni «Ruaj dokumentet në dosje».'));
    });

    clear.addEventListener('click', function () {
      if (!mounted() || busy) return;
      pending = [];
      picker.value = '';
      renderSelection();
      status('ready', label('Përzgjedhja u pastrua.'));
      picker.focus();
    });

    selection.addEventListener('click', function (event) {
      var remove = event.target.closest('[data-agent-document-remove]');
      if (!remove || !mounted() || busy) return;
      pending = pending.filter(function (entry) { return String(entry.id) !== remove.dataset.agentDocumentRemove; });
      renderSelection();
      status('ready', label('Dokumenti u hoq nga përzgjedhja.'));
      picker.focus();
    });

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (!mounted() || busy) return;
      if (!pending.length) {
        status('error', label('Zgjidhni të paktën një dokument.'));
        picker.focus();
        return;
      }
      busy = submit.disabled = picker.disabled = true;
      renderSelection();
      status('saving', label('Po ruhen dokumentet…'));
      var savedIds = [];
      var confirmedIds = new Set(Array.from(results.querySelectorAll('[data-agent-document-id]'), function (row) {
        return row.dataset.agentDocumentId;
      }));
      var first = null;
      var duplicates = 0;
      for (var item of pending) {
        if (!mounted()) break;
        if (item.problem) continue;
        try {
          var result = await save(ref, item.file, mounted);
          savedIds.push(item.id);
          confirmedIds.add(result.entry.id);
          if (!first) first = result.entry.id;
          if (result.duplicate) duplicates += 1;
        } catch (_) {
          item.message = label('Ruajtja nuk u konfirmua. Skedari mbetet i zgjedhur për riprovë.');
        }
      }
      if (!mounted()) return;
      pending = pending.filter(function (entry) { return !savedIds.includes(entry.id); });
      var listed = savedIds.length ? await renderList(first, confirmedIds) : false;
      if (!mounted()) return;
      busy = submit.disabled = picker.disabled = false;
      renderSelection();
      if (pending.length) {
        status(savedIds.length ? 'partial' : 'error', savedIds.length ?
          label('Disa dokumente u ruajtën. Kontrolloni dokumentet që mbetën të zgjedhura.') :
          label('Kontrolloni njoftimin pranë secilit skedar të zgjedhur.'));
        if (!savedIds.length) submit.focus();
      } else if (!listed) {
        status('error', label('Ruajtja u konfirmua, por lista nuk u lexua. Provo leximin përsëri.'));
      } else {
        status('saved', duplicates === savedIds.length ? label('Dokumentet ishin ruajtur më parë në këtë dosje.') :
          (savedIds.length === 1 ? label('Dokumenti u ruajt në dosje.') : label('Dokumentet u ruajtën në dosje.')));
      }
    });

    results.addEventListener('click', async function (event) {
      if (!mounted()) return;
      if (event.target.closest('#agent-case-files-retry')) {
        await renderList();
        if (mounted()) (results.querySelector('#agent-case-files-retry, [data-agent-document-download]') || picker).focus();
        return;
      }
      var button = event.target.closest('[data-agent-document-download]');
      if (!button || button.disabled) return;
      var hadFocus = document.activeElement === button;
      button.disabled = true;
      status('downloading', label('Po përgatitet shkarkimi…'));
      try {
        await download('agent', ref, button.dataset.agentDocumentDownload, mounted);
        if (mounted()) status('downloaded', label('Shkarkimi filloi.'));
      } catch (_) {
        if (mounted()) status('error', label('Shkarkimi nuk filloi. Provoni përsëri.'));
      } finally {
        button.disabled = false;
        if (hadFocus && mounted() && document.activeElement === document.body) button.focus();
      }
    });

    void renderList();
  }

  window.RadhaAgentCaseFiles = {
    canAgentUse: function (ref) { return Boolean(scope('agent', ref)); },
    mountAgent: mountAgent,
    listForStaff: function (ref) { return list('staff', ref); },
    downloadForStaff: function (ref, id, mounted) { return download('staff', ref, id, mounted); },
  };
})();
