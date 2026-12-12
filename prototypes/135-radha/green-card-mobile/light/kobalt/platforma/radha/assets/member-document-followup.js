/* Kërkesat për dokumente dhe skedarët sintetikë ruhen në këtë shfletues. */
(function () {
  var R = window.Radha;
  var Matrix = window.RadhaMatrix;
  var esc = R.esc;
  var namespace = 'radha-document-followup-v1:';
  var accepted = '.pdf,.jpg,.jpeg,.png,.heic,.heif,application/pdf,image/jpeg,image/png,image/heic,image/heif';
  var legacySessionKey = 'radha-staff-docs-';
  var activeMount = null;
  var focusedRequest = '';
  var filesDatabase;

  function memberPrefix(tenant, member) {
    return namespace + [tenant, member, ''].map(encodeURIComponent).join(':');
  }

  function scope(surface, ref, write) {
    var context = Matrix.getCtx();
    var access = Matrix.checkAccess(surface, ref, context);
    var dossier = access.allowed && access.dossier;
    if (!dossier || dossier.state === 'draft' || !dossier.memberId || dossier.ref !== ref ||
        (write && surface === 'staff' && (context.role !== 'staff' || access.readOnlyClaims))) return null;
    return memberPrefix(dossier.tenantId, dossier.memberId) + encodeURIComponent(ref) + ':';
  }

  function writeRecord(key, record) {
    var value = JSON.stringify(record);
    localStorage.setItem(key, value);
    if (localStorage.getItem(key) !== value) throw new Error('Ruajtja nuk u konfirmua.');
  }

  function readRecord(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); }
    catch (_) { return null; }
  }

  function migrateRequests(prefix, ref) {
    try {
      var legacy = JSON.parse(sessionStorage.getItem(legacySessionKey + ref) || '[]');
      if (!Array.isArray(legacy) || !legacy.length) return;
      legacy.forEach(function (record, index) {
        if (!record || !record.doc || !record.why || !record.due || !record.at) return;
        var id = 'legacy-' + Date.parse(record.at) + '-' + index;
        if (readRecord(prefix + id)) return;
        writeRecord(prefix + id, {
          id: id, ref: ref, doc: record.doc, why: record.why, due: record.due, at: record.at
        });
      });
      sessionStorage.removeItem(legacySessionKey + ref);
    } catch (_) {}
  }

  function readableDate(value) {
    return typeof value === 'string' && Number.isFinite(Date.parse(value.length === 10 ? value + 'T12:00:00Z' : value));
  }

  function readList(prefix) {
    var result = { items: [], unavailable: false };
    try {
      Object.keys(localStorage).filter(function (key) { return key.startsWith(prefix); }).forEach(function (key) {
        try {
          var value = localStorage.getItem(key);
          if (value === null) return;
          var record = JSON.parse(value);
          if (record && record.id && record.ref && record.doc &&
              (record.kind === 'direct' || readableDate(record.due)) &&
              (!record.receipt || (record.receipt.name && readableDate(record.receipt.at)))) result.items.push(record);
          else result.unavailable = true;
        } catch (_) { result.unavailable = true; }
      });
    } catch (_) { result.unavailable = true; }
    result.items.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
    return result;
  }

  function caseRecords(surface, ref) {
    var prefix = scope(surface, ref, false);
    if (!prefix) return { items: [], unavailable: false };
    migrateRequests(prefix, ref);
    var result = readList(prefix);
    result.items = result.items.filter(function (record) { return record.ref === ref; });
    return result;
  }

  function records(surface, ref) {
    return caseRecords(surface, ref).items.filter(function (record) { return record.kind !== 'direct'; });
  }

  function prepareRequest(previous, fields) {
    if (previous && previous.doc === fields.doc && previous.why === fields.why && previous.due === fields.due) return previous;
    return {
      id: Array.from(window.crypto.getRandomValues(new Uint8Array(16)), function (byte) {
        return byte.toString(16).padStart(2, '0');
      }).join(''),
      doc: fields.doc, why: fields.why, due: fields.due, at: new Date().toISOString()
    };
  }

  function create(ref, fields, previousRequest) {
    var prefix = scope('staff', ref, true);
    if (!prefix || !fields.doc || !fields.why || !/^\d{4}-\d{2}-\d{2}$/.test(fields.due)) {
      throw new Error('Kërkesa nuk mund të ruhet.');
    }
    migrateRequests(prefix, ref);
    var entry = { ...prepareRequest(previousRequest, fields), ref: ref };
    var key = prefix + entry.id;
    var previous = localStorage.getItem(key);
    if (previous !== null) {
      var saved = JSON.parse(previous);
      if (!saved || saved.id !== entry.id || saved.ref !== ref || saved.doc !== entry.doc ||
          saved.why !== entry.why || saved.due !== entry.due || saved.at !== entry.at) {
        throw new Error('Kërkesa e ruajtur nuk përputhet me riprovën.');
      }
      return saved;
    }
    writeRecord(key, entry);
    return entry;
  }

  function openFiles() {
    if (!filesDatabase) {
      filesDatabase = new Promise(function (resolve, reject) {
        var request = indexedDB.open('radha-document-followup', 1);
        request.onupgradeneeded = function () { request.result.createObjectStore('files'); };
        request.onsuccess = function () { resolve(request.result); };
        request.onerror = function () { reject(request.error); };
      }).catch(function (error) {
        filesDatabase = null;
        throw error;
      });
    }
    return filesDatabase;
  }

  function fileTransaction(mode, operation) {
    return openFiles().then(function (database) {
      return new Promise(function (resolve, reject) {
        var tx = database.transaction('files', mode);
        var request = operation(tx.objectStore('files'));
        tx.oncomplete = function () { resolve(request.result); };
        tx.onabort = function () { reject(request.error || tx.error); };
      });
    });
  }

  function fileError(file, intake) {
    var extensions = {
      pdf: ['application/pdf'],
      jpg: ['image/jpeg'], jpeg: ['image/jpeg'], png: ['image/png'],
      heic: ['image/heic', 'image/heif'], heif: ['image/heic', 'image/heif']
    };
    if (intake) extensions.mp4 = ['video/mp4'];
    var extension = file.name.split('.').pop().toLowerCase();
    if (!Object.hasOwn(extensions, extension) || !file.name.includes('.') ||
        (file.type && file.type !== 'application/octet-stream' && !extensions[extension].includes(file.type))) {
      return intake ? 'Zgjidhni PDF, JPG, PNG, HEIC, HEIF ose MP4.' : 'Zgjidhni PDF, JPG, PNG ose HEIC.';
    }
    if (!file.size) return 'Skedari është bosh. Zgjidhni një dokument tjetër.';
    var limit = intake && extension === 'mp4' ? 50 : 10;
    if (file.size > limit * 1024 * 1024) return 'Skedari kalon kufirin prej ' + limit + ' MB.';
    return '';
  }

  function storedFileSize(saved) {
    // Older browser copies stored a Blob. ArrayBuffer also works in ephemeral WebKit contexts.
    return saved?.bytes?.byteLength ?? saved?.blob?.size;
  }

  async function storeOriginal(key, file, beforeSave, bytes) {
    if (!bytes) bytes = await file.arrayBuffer();
    var saved = {
      bytes: bytes,
      name: file.name,
      size: file.size,
      type: file.type,
      modifiedAt: file.lastModified,
      at: new Date().toISOString()
    };
    try {
      await fileTransaction('readwrite', function (store) {
        if (beforeSave) beforeSave();
        return store.add(saved, key);
      });
      return saved;
    } catch (error) {
      if (!error || error.name !== 'ConstraintError') throw error;
      var original = await fileTransaction('readonly', function (store) { return store.get(key); });
      if (storedFileSize(original) === undefined) throw new Error('Skedari nuk u gjet.');
      return original;
    }
  }

  function receiptFrom(saved) {
    return { name: saved.name, size: saved.size, type: saved.type, modifiedAt: saved.modifiedAt, at: saved.at };
  }

  async function saveFile(ref, id, file) {
    var prefix = scope('member', ref, false);
    var key = prefix && prefix + id;
    var current = key && readRecord(key);
    if (!current || current.ref !== ref || current.kind === 'direct' || fileError(file)) throw new Error('Nuk u ruajt.');
    function checkScope() {
      if (scope('member', ref, false) !== prefix) throw new Error('Profili ka ndryshuar.');
    }
    var bytes = await file.arrayBuffer();
    checkScope();
    var saved = current.receipt
      ? await fileTransaction('readonly', function (store) { return store.get(key); })
      : await storeOriginal(key, file, checkScope, bytes);
    if (storedFileSize(saved) === undefined) throw new Error('Origjinali nuk mund të verifikohej.');
    if (!await matchesBytes(saved, bytes)) {
      var conflict = new Error('Kërkesa tashmë ka një skedar tjetër.');
      conflict.name = 'DocumentConflictError';
      throw conflict;
    }
    checkScope();
    current = readRecord(key);
    if (!current || current.ref !== ref || current.kind === 'direct') throw new Error('Kërkesa nuk u gjet.');
    var receipt = receiptFrom(saved);
    if (!current.receipt) writeRecord(key, { ...current, receipt: receipt });
    else if (Object.keys(receipt).some(function (field) { return current.receipt[field] !== receipt[field]; })) {
      throw new Error('Dëftesa nuk përputhet me origjinalin.');
    }
  }

  function receivedFor(surface, ref) {
    var prefix = scope(surface, ref, false);
    if (!prefix) return [];
    return readList(prefix).items.filter(function (record) {
      return record.ref === ref && record.receipt;
    }).map(function (record) {
      var r = record.receipt;
      return { id: record.id, kind: record.kind || 'followup', name: r.name, size: r.size, type: r.type, modifiedAt: r.modifiedAt, receivedAt: r.at };
    });
  }

  function directUploadId(file) {
    return 'direct-' + encodeURIComponent(JSON.stringify([file.name, file.size, file.lastModified]));
  }

  async function matchesBytes(saved, bytes) {
    if (storedFileSize(saved) !== bytes.byteLength) return false;
    var original = new Uint8Array(saved.bytes || await saved.blob.arrayBuffer());
    var selected = new Uint8Array(bytes);
    return original.every(function (byte, index) { return byte === selected[index]; });
  }

  async function confirmedUpload(ref, key, prefix, bytes) {
    var record = JSON.parse(localStorage.getItem(key) || 'null');
    if (!record) return null;
    if (record.ref !== ref || record.kind !== 'direct' || !record.receipt) throw new Error('Dëftesa nuk u lexua.');
    var saved = await fileTransaction('readonly', function (store) { return store.get(key); });
    if (!await matchesBytes(saved, bytes)) return null;
    if (scope('member', ref, false) !== prefix) throw new Error('Profili ka ndryshuar.');
    return Object.assign({}, record.receipt, { id: key.slice(prefix.length), receivedAt: record.receipt.at });
  }

  async function findMemberUpload(ref, file, bytes) {
    var prefix = scope('member', ref, false);
    if (!prefix) return null;
    var baseKey = prefix + directUploadId(file);
    var candidates = Object.keys(localStorage).filter(function (key) {
      return key === baseKey || key.startsWith(baseKey + '~');
    });
    if (!candidates.length) return null;
    if (!bytes) bytes = await file.arrayBuffer();
    for (var key of candidates) {
      var receipt = await confirmedUpload(ref, key, prefix, bytes);
      if (receipt) return receipt;
    }
    return null;
  }

  async function saveMemberUpload(ref, file) {
    var prefix = scope('member', ref, false);
    if (!prefix || fileError(file)) throw new Error('Dokumenti nuk u ruajt.');
    var bytes = await file.arrayBuffer();
    var existing = await findMemberUpload(ref, file, bytes);
    if (scope('member', ref, false) !== prefix) throw new Error('Profili ka ndryshuar.');
    if (existing) return existing;
    var baseId = directUploadId(file);
    for (var slot = 0; ; slot += 1) {
      var id = baseId + (slot ? '~' + slot : '');
      var key = prefix + id;
      if (localStorage.getItem(key) !== null) {
        var concurrent = await confirmedUpload(ref, key, prefix, bytes);
        if (concurrent) return concurrent;
        continue;
      }
      var saved = await storeOriginal(key, file, null, bytes);
      if (scope('member', ref, false) !== prefix) throw new Error('Profili ka ndryshuar.');
      if (!await matchesBytes(saved, bytes)) continue;
      if (scope('member', ref, false) !== prefix) throw new Error('Profili ka ndryshuar.');
      var receipt = receiptFrom(saved);
      writeRecord(key, { id: id, ref: ref, doc: receipt.name, kind: 'direct', at: receipt.at, receipt: receipt });
      return Object.assign({}, receipt, { id: id, receivedAt: receipt.at });
    }
  }

  function startDownload(saved) {
    var url = URL.createObjectURL(saved.blob || new Blob([saved.bytes], { type: saved.type }));
    var link = document.createElement('a');
    link.href = url;
    link.download = saved.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return saved.name;
  }

  async function downloadStoredFile(surface, ref, id) {
    var prefix = scope(surface, ref, false);
    var key = prefix && prefix + id;
    var current = key && readRecord(key);
    if (!current || current.ref !== ref || !current.receipt) throw new Error('Dokumenti nuk u gjet.');
    var saved = await fileTransaction('readonly', function (store) { return store.get(key); });
    if (storedFileSize(saved) === undefined || scope(surface, ref, false) !== prefix) throw new Error('Dokumenti nuk u gjet.');
    return startDownload(saved);
  }

  function draftFileKey(draftId, fileId, owner) {
    return ['radha-intake-file-v1', owner.tenantId, owner.memberId, draftId, fileId].map(encodeURIComponent).join(':');
  }

  function validDraftId(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_.-]{1,160}$/.test(value);
  }

  function validDraftFileId(value) {
    return typeof value === 'string' && /^draft-file-[0-9a-f]{32}$/.test(value);
  }

  function draftContext(draftId) {
    var profile = Matrix.getCtx();
    if (!validDraftId(draftId) || profile.role !== 'member' || !profile.userId || !profile.tenantId) return null;
    var key = 'radha-intake-draft-' + profile.userId;
    var record = JSON.parse(localStorage.getItem(key) || 'null');
    var draft = record && record.draftId === draftId && record.memberId === profile.userId && record.tenantId === profile.tenantId
      ? record : null;
    var completed = localStorage.getItem(key + '-submitted-' + encodeURIComponent(draftId));
    return { draft: draft, completed: completed, memberId: profile.userId, tenantId: profile.tenantId };
  }

  function draftSlot(draft, slot) {
    if (typeof slot !== 'string') return '';
    var match = /^(?:(injury|car|home|other):)?(d[0-2])$/.exec(slot);
    if (!match || !['injury', 'car', 'home', 'other'].includes(draft.type) || (match[1] && match[1] !== draft.type)) return '';
    if (draft.type === 'injury' && match[2] !== 'd0' && draft.health !== true) return '';
    return draft.type + ':' + match[2];
  }

  function submittedIntakeRows() {
    if (Matrix.readSubmissions) return Matrix.readSubmissions(true);
    var raw = JSON.parse(sessionStorage.getItem('radha-submitted') || 'null');
    return Array.isArray(raw) ? raw : raw && raw.ref ? [raw] : [];
  }

  function hasAttachment(uploads, fileId) {
    return Array.isArray(uploads) && uploads.some(function (item) { return item && item.fileId === fileId; });
  }

  function draftCanForget(draftId, fileId) {
    var state = draftContext(draftId);
    if (!state || (state.completed && state.completed !== 'discarded')) return null;
    if (submittedIntakeRows().some(function (record) { return record && hasAttachment(record.uploads, fileId); })) return null;
    var groups = state.draft && state.draft.documents;
    if (groups && Object.values(groups).some(function (group) {
      return group && group.uploads && Object.values(group.uploads).some(function (receipt) {
        return receipt && receipt.fileId === fileId;
      });
    })) return null;
    return state;
  }

  async function saveDraftOriginal(draftId, slot, file) {
    var owner = draftContext(draftId);
    var field = owner && owner.draft && draftSlot(owner.draft, slot);
    if (!field || owner.completed) throw new Error('Drafti nuk është më i disponueshëm.');
    var problem = fileError(file, true);
    if (problem) throw new Error(problem);
    var fileId = 'draft-file-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), function (value) {
      return value.toString(16).padStart(2, '0');
    }).join('');
    var key = draftFileKey(draftId, fileId, owner);
    function checkCurrentDraft() {
      var current = draftContext(draftId);
      if (!current || !current.draft || current.completed || current.memberId !== owner.memberId ||
          current.tenantId !== owner.tenantId || draftSlot(current.draft, slot) !== field) {
        throw new Error('Drafti ose pëlqimi ka ndryshuar.');
      }
    }
    var saved = await storeOriginal(key, file, checkCurrentDraft);
    try {
      checkCurrentDraft();
    } catch (error) {
      await fileTransaction('readwrite', function (store) { return store.delete(key); }).catch(function () {});
      throw error;
    }
    return { fileId: fileId, name: saved.name, size: saved.size, type: saved.type, modifiedAt: saved.modifiedAt, receivedAt: saved.at };
  }

  async function forgetDraftOriginal(draftId, fileId) {
    if (!validDraftFileId(fileId)) return false;
    try {
      var owner = draftCanForget(draftId, fileId);
      if (!owner) return false;
      var key = draftFileKey(draftId, fileId, owner);
      await fileTransaction('readwrite', function (store) {
        var current = draftCanForget(draftId, fileId);
        if (!current || current.memberId !== owner.memberId || current.tenantId !== owner.tenantId) {
          throw new Error('Skedari është ende i lidhur me draftin ose dosjen.');
        }
        return store.delete(key);
      });
      return true;
    } catch (_) { return false; }
  }

  function submittedOriginal(surface, ref, fileId) {
    if (!['member', 'staff'].includes(surface) || Matrix.getCtx().role !== surface || !validDraftFileId(fileId)) return null;
    var access = Matrix.checkAccess(surface, ref);
    var dossier = access.allowed && access.dossier;
    if (!dossier || dossier.state !== 'submitted' || dossier.ref !== ref || !dossier.memberId || !dossier.tenantId) return null;
    var matches = submittedIntakeRows().filter(function (row) { return row && row.ref === ref; });
    if (matches.length !== 1) return null;
    var record = matches[0];
    if (record.memberId !== dossier.memberId || record.tenantId !== dossier.tenantId ||
        !validDraftId(record.intakeDraftId) || !Array.isArray(record.uploads)) return null;
    var attachments = record.uploads.filter(function (item) { return item && item.fileId === fileId; });
    if (attachments.length !== 1) return null;
    return { key: draftFileKey(record.intakeDraftId, fileId, dossier), receipt: attachments[0] };
  }

  async function downloadSubmittedOriginal(surface, ref, fileId) {
    var source = submittedOriginal(surface, ref, fileId);
    if (!source) throw new Error('Skedari nuk është i disponueshëm për këtë dosje.');
    var saved = await fileTransaction('readonly', function (store) { return store.get(source.key); });
    var current = submittedOriginal(surface, ref, fileId);
    var receipt = current && current.receipt;
    if (!saved || !current || current.key !== source.key || receipt.name !== saved.name ||
        receipt.size !== saved.size || storedFileSize(saved) !== saved.size || receipt.receivedAt !== saved.at ||
        (receipt.type != null && receipt.type !== saved.type) ||
        (receipt.modifiedAt != null && receipt.modifiedAt !== saved.modifiedAt)) {
      throw new Error('Origjinali i këtij skedari nuk u gjet.');
    }
    return startDownload(saved);
  }

  var followupCopy = {
    sq: {
      notices: "Kërkesa të reja për dokumente",
      heading: "Dokumentet e kërkuara nga zyra",
      due: "Afati",
      caseId: "Dosja",
      open: "Hap kërkesën për dokument",
      received: "Dokumenti u mor nga zyra",
      formats: "PDF, JPG, PNG ose HEIC/HEIF · deri në 10 MB.",
      camera: "Bëj foto",
      choose: "Zgjidh skedar",
      send: "Dërgo dokumentin",
      ready: "Gati për dërgim:",
      saving: "Po ruhet dokumenti…",
      unreadable: "Skedari nuk mund të lexohet. Zgjidheni përsëri.",
      notConfirmed: "Ruajtja e dokumentit nuk u konfirmua. Skedari është ende këtu. Provoni përsëri.",
      conflict: "Në një skedë tjetër u dorëzua një dokument për këtë kërkesë. Skedari që zgjodhët këtu nuk u dorëzua.",
      readRequest: "Rilexo kërkesën",
      unavailable: "Kërkesat për dokumente nuk u lexuan plotësisht.",
      retry: "Provo përsëri",
      invalid: "Zgjidhni PDF, JPG, PNG ose HEIC/HEIF.",
      empty: "Skedari është bosh. Zgjidhni një dokument tjetër.",
      large: "Skedari kalon kufirin prej 10 MB.",
      staffHeading: "Kërkesat për dokumente",
      staffWaiting: "Presim dokumentin nga anëtari.",
      staffReceived: "Dokumenti u mor",
      staffDirect: "Skedarë të ngarkuar nga anëtari",
      staffFiles: "Dokumentet e anëtarit",
      download: "Shkarko dokumentin"
    },
    en: {
      notices: "New document requests",
      heading: "Documents requested by the office",
      due: "Due date",
      caseId: "Case",
      open: "Open document request",
      received: "The office received the document",
      formats: "PDF, JPG, PNG or HEIC/HEIF · up to 10 MB.",
      camera: "Take a photo",
      choose: "Choose file",
      send: "Send document",
      ready: "Ready to send:",
      saving: "Saving the document…",
      unreadable: "The file could not be read. Select it again.",
      notConfirmed: "Saving the document could not be confirmed. The file is still here. Try again.",
      conflict: "A document was submitted for this request in another tab. The file you selected here was not submitted.",
      readRequest: "Reload the request",
      unavailable: "The document requests could not be read in full.",
      retry: "Try again",
      invalid: "Select PDF, JPG, PNG or HEIC/HEIF.",
      empty: "The file is empty. Select another document.",
      large: "The file exceeds the 10 MB limit.",
      staffHeading: "Document requests",
      staffWaiting: "Waiting for the member’s document.",
      staffReceived: "Document received",
      staffDirect: "Files uploaded by the member",
      staffFiles: "Member documents",
      download: "Download document"
    },
    mk: {
      notices: "Нови барања за документи",
      heading: "Документи побарани од канцеларијата",
      due: "Рок",
      caseId: "Предмет",
      open: "Отвори барање за документ",
      received: "Канцеларијата го прими документот",
      formats: "PDF, JPG, PNG или HEIC/HEIF · до 10 MB.",
      camera: "Фотографирај",
      choose: "Избери датотека",
      send: "Испрати документ",
      ready: "Подготвено за испраќање:",
      saving: "Документот се зачувува…",
      unreadable: "Датотеката не може да се прочита. Изберете ја повторно.",
      notConfirmed: "Зачувувањето на документот не е потврдено. Датотеката е сè уште овде. Обидете се повторно.",
      conflict: "За ова барање е доставен документ во друго јазиче. Датотеката што ја избравте овде не е доставена.",
      readRequest: "Вчитај го барањето повторно",
      unavailable: "Барањата за документи не можеа да се прочитаат целосно.",
      retry: "Обидете се повторно",
      invalid: "Изберете PDF, JPG, PNG или HEIC/HEIF.",
      empty: "Датотеката е празна. Изберете друг документ.",
      large: "Датотеката го надминува ограничувањето од 10 MB.",
      staffHeading: "Барања за документи",
      staffWaiting: "Го чекаме документот од членот.",
      staffReceived: "Документот е примен",
      staffDirect: "Датотеки прикачени од членот",
      staffFiles: "Документи на членот",
      download: "Преземи документ"
    }
  };

  function date(value, locale) {
    return '<time class="num" datetime="' + esc(value) + '">' + esc(R.F.date(value, locale)) + '</time>';
  }

  function retryNotice(copy, surface, ref) {
    return '<p role="alert" data-followup-unavailable>' + esc(copy.unavailable) + '</p>' +
      '<button type="button" class="btn btn-s" data-followup-retry="' + surface + '" data-ref="' + esc(ref || '') + '">' + esc(copy.retry) + '</button>';
  }

  function memberNotices() {
    var context = Matrix.getCtx();
    if (context.role !== 'member') return '';
    var result = readList(memberPrefix(context.tenantId, context.userId));
    var notices = result.items.filter(function (record) {
      return record.kind !== 'direct' && !record.receipt && scope('member', record.ref, false);
    });
    if (!notices.length && !result.unavailable) return '';
    var locale = R.communicationLocale(), copy = followupCopy[locale];
    return '<section class="card flow" id="member-document-notices" lang="' + locale + '" aria-labelledby="member-document-notices-title">' +
      '<h2 id="member-document-notices-title">' + esc(copy.notices) + '</h2>' +
      (result.unavailable ? retryNotice(copy, 'notices') : '') +
      (notices.length ? '<ul class="stack-s">' + notices.map(function (record) {
        var href = 'member-case.html?ref=' + encodeURIComponent(record.ref) + '&documentRequest=' + encodeURIComponent(record.id) + '#yours';
        return '<li><p><b>' + esc(record.doc) + '</b> · <span class="num">' + esc(record.ref) + '</span></p><p>' + esc(copy.due) + ': ' +
          date(record.due, locale) + '</p><a class="btn btn-s" href="' + esc(R.communicationHref(href)) + '" data-followup-link>' + esc(copy.open) + '</a></li>';
      }).join('') + '</ul>' : '') + '</section>';
  }

  function memberCard(record, locale, entry) {
    var copy = followupCopy[locale], id = esc(record.id);
    var title = '<h3 id="followup-' + id + '" tabindex="-1">' + esc(record.doc) + '</h3>';
    var context = '<p>' + esc(record.why) + '</p><p>' + esc(copy.due) + ': ' + date(record.due, locale) + ' · ' + esc(copy.caseId) + ' <span class="num">' + esc(record.ref) + '</span></p>';
    var fields = record.receipt && !entry?.file
      ? '<div class="note note-ok" role="status" data-followup-receipt><span data-mark="done"></span><div><b>' + esc(copy.received) + '</b><p>' +
        esc(record.receipt.name) + ' · <time datetime="' + esc(record.receipt.at) + '">' + esc(R.F.dateTime(record.receipt.at, locale)) + '</time></p></div></div>'
      : '<form class="flow" data-followup-form><p class="hint">' + esc(copy.formats) + '</p>' +
        '<div class="btn-row"><label class="btn" data-icon="camera"><input class="vh" type="file" accept="image/*" capture="environment" data-followup-camera>' + esc(copy.camera) + '</label>' +
        '<label class="btn" data-icon="folder"><input class="vh" type="file" accept="' + accepted + '" data-followup-file>' + esc(copy.choose) + '</label></div>' +
        '<p role="status" data-followup-picked></p><p role="alert" data-followup-error></p>' +
        '<div class="btn-row"><button class="btn btn-pri" type="submit" data-followup-submit disabled>' + esc(copy.send) + '</button>' +
        '<button type="button" class="btn btn-s" data-followup-read-request hidden>' + esc(copy.readRequest) + '</button></div></form>';
    return '<article class="card flow" data-member-document="' + id + '" aria-labelledby="followup-' + id + '">' + title + context + fields + '</article>';
  }

  function memberFileProblem(file) {
    var problem = fileError(file);
    if (!problem) return '';
    if (problem.startsWith('Skedari është bosh')) return 'empty';
    return problem.startsWith('Skedari kalon kufirin') ? 'large' : 'invalid';
  }

  function paintMemberForm(form, state, copy) {
    var conflict = state.problem === 'conflict';
    form.querySelector('[data-followup-error]').textContent = state.problem ? copy[state.problem] : '';
    form.querySelector('[data-followup-picked]').textContent = state.saving ? copy.saving : state.file ? (conflict ? '' : copy.ready + ' ') + state.file.name : '';
    form.querySelector('[data-followup-submit]').disabled = state.saving || conflict || !state.file;
    form.querySelector('[data-followup-read-request]').hidden = !conflict;
    form.querySelectorAll('input[type="file"]').forEach(function (input) { input.disabled = state.saving || conflict; });
    form.toggleAttribute('data-file-selected', !!state.file);
  }

  function bindMemberForm(card, mount, copy) {
    var form = card.querySelector('[data-followup-form]');
    if (!form) return;
    var id = card.dataset.memberDocument;
    var entry = mount.picks.get(id) || { file: null, problem: '', saving: false };
    mount.picks.set(id, entry);
    paintMemberForm(form, entry, copy);
    form.querySelector('[data-followup-read-request]').addEventListener('click', function () {
      if (activeMount?.picks !== mount.picks) return;
      mount.picks.delete(id);
      mountMember(activeMount.main, mount.ref);
      document.getElementById('followup-' + id)?.focus();
    });
    form.addEventListener('change', function (event) {
      var chosen = event.target.files[0];
      if (!chosen) return;
      entry.problem = memberFileProblem(chosen);
      if (entry.problem) event.target.value = '';
      entry.file = entry.problem ? null : chosen;
      paintMemberForm(form, entry, copy);
    });
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (entry.saving || entry.problem === 'conflict' || !entry.file) return;
      var selectedFile = entry.file;
      entry.saving = true;
      entry.problem = '';
      paintMemberForm(form, entry, copy);
      try {
        await saveFile(mount.ref, id, selectedFile);
        mount.picks.delete(id);
        if (activeMount?.picks !== mount.picks) return;
        mountMember(activeMount.main, mount.ref);
        document.getElementById('followup-' + id)?.focus();
      } catch (failure) {
        var unreadable = failure && ['NotReadableError','NotFoundError','SecurityError'].includes(failure.name);
        entry.saving = false;
        entry.problem = failure?.name === 'DocumentConflictError' ? 'conflict' : unreadable ? 'unreadable' : 'notConfirmed';
        if (unreadable) {
          form.querySelectorAll('input[type="file"]').forEach(function (input) { input.value = ''; });
          entry.file = null;
        }
        if (form.isConnected) paintMemberForm(form, entry, copy);
        else if (activeMount?.picks === mount.picks) mountMember(activeMount.main, mount.ref);
      }
    });
  }

  function mountMember(main, ref) {
    var memberScope = scope('member', ref, false);
    var picks = memberScope && activeMount?.memberScope === memberScope ? activeMount.picks : new Map();
    activeMount = { main: main, ref: ref, memberScope: memberScope, picks: picks };
    var result = caseRecords('member', ref);
    var notices = result.items.filter(function (record) { return record.kind !== 'direct'; });
    var existing = main.querySelector('#member-document-followups');
    if (existing) existing.remove();
    if (!notices.length && !result.unavailable) return;
    var locale = R.communicationLocale(), copy = followupCopy[locale];
    main.insertAdjacentHTML('afterbegin', '<section id="member-document-followups" class="flow" lang="' + locale + '" aria-labelledby="member-document-followups-title">' +
      '<h2 id="member-document-followups-title">' + esc(copy.heading) + '</h2>' +
      (result.unavailable ? retryNotice(copy, 'member', ref) : '') +
      notices.map(function (record) { return memberCard(record, locale, picks.get(record.id)); }).join('') + '</section>');
    var section = main.querySelector('#member-document-followups');
    R.hydrate(section);
    section.querySelectorAll('[data-member-document]').forEach(function (card) { bindMemberForm(card, activeMount, copy); });
    var queryId = new URLSearchParams(location.search).get('documentRequest');
    if (queryId && queryId !== focusedRequest) {
      var title = document.getElementById('followup-' + queryId);
      if (title && section.contains(title)) {
        focusedRequest = queryId;
        requestAnimationFrame(function () { if (title.isConnected) title.focus(); });
      }
    }
  }

  function staffHtml(ref) {
    var result = caseRecords('staff', ref);
    var notices = result.items.filter(function (record) { return record.kind !== 'direct'; });
    var direct = result.items.filter(function (record) { return record.kind === 'direct' && record.receipt; });
    if (!notices.length && !direct.length && !result.unavailable) return '';
    var locale = R.communicationLocale(), copy = followupCopy[locale];
    var requestList = notices.length ? '<h3 id="staff-document-followups-title">' + esc(copy.staffHeading) + '</h3><ul class="stack-s">' +
      notices.map(function (record) {
        var heading = '<p><b>' + esc(record.doc) + '</b> · ' + esc(copy.due) + ' ' + date(record.due, locale) + '</p>';
        var body = record.receipt
          ? '<p><b>' + esc(copy.staffReceived) + '</b> · ' + esc(record.receipt.name) + ' · ' + esc(R.F.dateTime(record.receipt.at, locale)) + '</p>' +
            '<div class="btn-row"><button type="button" class="btn btn-s" data-staff-followup-download="' + esc(record.id) + '">' + esc(copy.download) + '</button></div><p role="alert" data-staff-followup-error></p>'
          : '<p>' + esc(copy.staffWaiting) + '</p>';
        return '<li data-staff-document="' + esc(record.id) + '">' + heading + body + '</li>';
      }).join('') + '</ul>' : '';
    var directList = direct.length ? '<h3>' + esc(copy.staffDirect) + '</h3><ul class="stack-s">' +
      direct.map(function (r) {
        return '<li data-staff-document="' + esc(r.id) + '"><p><b>' + esc(r.receipt.name) + '</b> · ' +
          esc(R.F.dateTime(r.receipt.at, locale)) + '</p><button type="button" class="btn btn-s" data-staff-followup-download="' +
          esc(r.id) + '">' + esc(copy.download) + '</button><p role="alert" data-staff-followup-error></p></li>';
      }).join('') + '</ul>' : '';
    return '<section class="card flow" lang="' + locale + '" aria-label="' + esc(copy.staffFiles) + '">' +
      (result.unavailable ? retryNotice(copy, 'staff', ref) : '') + requestList + directList + '</section>';
  }

  function focusAfterRetry(panel) {
    if (!panel) return;
    var target = panel.querySelector('[data-followup-retry]') || panel.querySelector('h2, h3') || panel;
    if (target.tabIndex < 0) target.tabIndex = -1;
    target.focus();
  }

  window.addEventListener('click', function (event) {
    var retry = event.target.closest?.('[data-followup-retry]');
    if (!retry) return;
    var surface = retry.dataset.followupRetry;
    if (surface === 'member' && activeMount && retry.dataset.ref === activeMount.ref) {
      mountMember(activeMount.main, activeMount.ref);
      focusAfterRetry(activeMount.main.querySelector('#member-document-followups') || activeMount.main);
    } else if (surface === 'staff') {
      var panel = retry.closest('#staff-document-followups');
      if (!panel) return;
      panel.innerHTML = staffHtml(retry.dataset.ref);
      R.hydrate(panel);
      focusAfterRetry(panel);
    } else if (surface === 'notices') {
      var section = retry.closest('#member-document-notices');
      if (!section) return;
      var wrapper = section.parentElement;
      section.outerHTML = memberNotices();
      R.hydrate(wrapper);
      focusAfterRetry(wrapper.querySelector('#member-document-notices') || wrapper);
    }
  });

  window.addEventListener('storage', function (event) {
    if (!activeMount || !event.key) return;
    var prefix = scope('member', activeMount.ref, false);
    if (prefix && event.key.startsWith(prefix)) {
      var hasFile = activeMount.main.querySelector('[data-file-selected]');
      if (!hasFile) mountMember(activeMount.main, activeMount.ref);
    }
  });

  window.addEventListener('pageshow', function (event) {
    if (event.persisted && activeMount && !activeMount.main.querySelector('[data-file-selected]')) {
      mountMember(activeMount.main, activeMount.ref);
    }
  });

  window.RadhaDocumentFollowup = {
    prepareRequest: prepareRequest,
    create: create,
    records: records,
    memberNotices: memberNotices,
    mountMember: mountMember,
    staffHtml: staffHtml,
    uploadError: fileError,
    saveMemberUpload: saveMemberUpload,
    findMemberUpload: findMemberUpload,
    saveDraftOriginal: saveDraftOriginal,
    forgetDraftOriginal: forgetDraftOriginal,
    downloadSubmittedOriginal: downloadSubmittedOriginal,
    downloadDraftOriginal: function (ref, fileId) { return downloadSubmittedOriginal('member', ref, fileId); },
    memberReceived: function (ref) { return receivedFor('member', ref); },
    staffReceived: function (ref) { return receivedFor('staff', ref); },
    downloadForMember: function (ref, id) { return downloadStoredFile('member', ref, id); },
    downloadFile: function (ref, id) { return downloadStoredFile('staff', ref, id); },
    changesStaffCase: function (event, ref) {
      var prefix = scope('staff', ref, false);
      return !!(prefix && event.key && event.key.startsWith(prefix));
    }
  };
})();
