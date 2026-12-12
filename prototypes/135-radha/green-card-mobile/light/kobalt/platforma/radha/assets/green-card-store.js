/* A browser-only Group 3 rehearsal. The data and correspondence are synthetic. */
(function () {
  'use strict';

  const KEY = 'radha-shkup-fable-green-card-v2';
  const caseRef = 'CLM-MK-2026-000164';
  const sourceRef = 'CLM-MK-2026-000142';
  const matrix = window.RadhaMatrix;
  const member = Object.freeze({ name: 'Arta Krasniqi', number: 'MK-2026-001402', validUntil: '2027-11-30' });
  const actors = Object.freeze({ agent: 'Nita Hasani', member: member.name, staff: 'Drita Gashi', manager: 'Ljubica Naumova', admin: 'Vesa Morina' });
  const documentNames = Object.freeze({ report: 'Procesverbali i policisë · PROVË.pdf', card: 'Kopja Green Card · PROVË.pdf' });
  const recipientScopes = Object.freeze({
    bureau: ['bureau'],
    insurer: ['insurer'],
    'bureau-and-insurer': ['bureau', 'insurer'],
  });
  const documentAllocations = Object.freeze({
    none: Object.freeze([]),
    report: Object.freeze(['report']),
    card: Object.freeze(['card']),
    both: Object.freeze(['report', 'card']),
  });
  const registerExamples = Object.freeze({
    firstAuthority: [
      'Komunikim i simuluar i regjistruar me versionin e parë.',
      'Симулациска комуникација е заведена со првата верзија.',
      'Simulated correspondence recorded using the first version.',
      'Simulirana komunikacija evidentirana je uz prvu verziju ovlašćenja.',
    ],
  });
  const locales = ['sq', 'mk', 'en', 'sr'];
  const dayFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Skopje', year: 'numeric', month: '2-digit', day: '2-digit'
  });

  function fail(code) {
    throw Object.assign(new Error(code), { code });
  }

  function today(at = new Date()) {
    const date = Object.fromEntries(dayFormatter.formatToParts(at).map(part => [part.type, part.value]));
    return [date.year, date.month, date.day].join('-');
  }

  function date(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) fail('date');
    const parsed = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value) fail('date');
    return value;
  }

  function text(value, limit = 1000) {
    const clean = String(value ?? '').trim();
    if (!clean || clean.length > limit) fail('fields');
    return clean;
  }

  function oneOf(value, values) {
    if (!values.includes(value)) fail('fields');
    return value;
  }

  const now = () => new Date().toISOString();
  const id = () => crypto.randomUUID();
  const checked = value => value === true || value === 'on' || value === '1';

  function parseState(raw) {
    if (!raw) return {
      intake: null, assignment: null, request: null, documents: [], internalNotes: [],
      messages: [], authorityEvents: [], register: [], followup: null, closed: null
    };
    let stored;
    try { stored = JSON.parse(raw); } catch (_) { fail('read'); }
    if (!stored || !['documents', 'internalNotes', 'messages', 'register'].every(key => Array.isArray(stored[key]))) fail('read');
    if (!Object.hasOwn(stored, 'authorityEvents')) {
      // The older prototype retained only the last check. Keep what can still be recovered.
      const { authority, ...rest } = stored;
      if (!authority) return { ...rest, authorityEvents: [] };
      const { revokedAt, revokedBy, ...record } = authority;
      const authorityId = 'legacy:' + record.at;
      const authorityEvents = [{ type: 'recorded', record: { ...record, id: authorityId } }];
      if (revokedAt) authorityEvents.push({ type: 'revoked', authorityId, at: revokedAt, actor: revokedBy });
      return { ...rest, authorityEvents };
    }
    if (!Array.isArray(stored.authorityEvents)) fail('read');
    return stored;
  }

  let databasePromise;
  let memoryView = null;
  let mirrorUnavailable = false;
  const storeName = 'case';
  const stateKey = 'current';

  function storeError() {
    return Object.assign(new Error('save'), { code: 'save' });
  }

  function openDatabase() {
    if (!databasePromise) {
      databasePromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(KEY + '-transactions', 1);
        request.onupgradeneeded = () => request.result.createObjectStore(storeName);
        request.onerror = () => reject(storeError());
        request.onsuccess = () => {
          const database = request.result;
          database.onversionchange = () => {
            database.close();
            databasePromise = undefined;
          };
          resolve(database);
        };
      }).catch(error => {
        databasePromise = undefined;
        throw error;
      });
    }
    return databasePromise;
  }

  async function transaction(work) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = database.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const request = store.get(stateKey);
      let result;
      let failure;
      request.onsuccess = () => {
        try {
          result = work(request.result, store);
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure || storeError());
    });
  }

  function mirrorValue() {
    if (mirrorUnavailable) return memoryView;
    try { return localStorage.getItem(KEY); }
    catch (_) { return memoryView; }
  }

  function readState() {
    return parseState(mirrorValue());
  }

  function refreshView(announce = false) {
    // Publish the newest committed record while holding the same ordered IndexedDB
    // transaction. A delayed tab cannot overwrite the mirror with an earlier record.
    return transaction(raw => {
      if (raw === undefined || raw === mirrorValue()) return;
      memoryView = raw;
      try {
        if (raw === null) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, raw);
        mirrorUnavailable = false;
      } catch (_) {
        mirrorUnavailable = true;
      }
      if (announce) window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: raw }));
    });
  }

  function update(work) {
    const commit = async () => {
      await transaction(work);
      // A committed operation must not report failure because refreshing its view failed.
      await refreshView().catch(() => {});
    };
    return navigator.locks?.request ? navigator.locks.request(KEY, commit) : commit();
  }

  function mutate(action) {
    return update((raw, store) => {
      const state = parseState(raw === undefined ? mirrorValue() : raw);
      action(state);
      store.put(JSON.stringify(state), stateKey);
    });
  }

  function resetTrial() {
    return update((_, store) => {
      store.put(null, stateKey);
    });
  }

  function mayView(role, ref) {
    switch (role) {
      case 'agent': return ref === sourceRef && today() <= member.validUntil &&
        matrix.checkAccess('agent', sourceRef, matrix.PROFILES.nita).allowed;
      case 'member': return ref === caseRef && matrix.checkAccess('member', caseRef, matrix.PROFILES.arta).allowed;
      case 'staff': return ref === '' || ref === caseRef;
      case 'admin': return ref === caseRef;
      case 'manager': return ref === '' || ref === caseRef;
      default: return false;
    }
  }

  function phase(state) {
    if (state.closed) return 'closed';
    if (state.register.some(entry => entry.type === 'inbound')) return 'follow-up';
    if (state.register.length) return 'waiting-reply';
    if (state.request && Object.keys(documentNames).some(id => !state.documents.some(document => document.id === id))) return 'awaiting-document';
    if (state.documents.length) return 'awaiting-register';
    if (state.assignment) return 'assigned';
    return state.intake ? 'referred' : 'new';
  }

  const cutoffHour = 16;
  const hourFormatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Skopje', hour: '2-digit', hourCycle: 'h23'
  });

  function isWeekend(day) {
    return [0, 6].includes(day.getUTCDay());
  }

  function nextWeekday(day) {
    do { day.setUTCDate(day.getUTCDate() + 1); } while (isWeekend(day));
  }

  function responseClock(documents, messages) {
    const firstDocument = documents[0];
    if (!firstDocument) return null;
    const reply = messages.find(entry => entry.from === 'staff' && entry.at >= firstDocument.at);
    const receivedAt = new Date(firstDocument.at);
    const end = new Date(today(receivedAt) + 'T00:00:00Z');
    if (isWeekend(end) || Number(hourFormatter.format(receivedAt)) >= cutoffHour) nextWeekday(end);
    nextWeekday(end);
    return {
      from: firstDocument.at, until: end.toISOString().slice(0, 10), firstReply: reply?.at ?? null,
      elapsedMinutes: reply ? Math.floor((Date.parse(reply.at) - Date.parse(firstDocument.at)) / 60000) : null
    };
  }

  function allocationFor(record) {
    if (record.recipientScope !== 'bureau-and-insurer') return null;
    const allocation = record.documentAllocation;
    return allocation && recipientScopes['bureau-and-insurer'].every(party => Object.hasOwn(documentAllocations, allocation[party]))
      ? allocation : null;
  }

  function authorityStatus(record) {
    if (!record) return null;
    const expired = today() > record.expires;
    const recipientParties = typeof record.recipientScope === 'string' && Object.hasOwn(recipientScopes, record.recipientScope)
      ? [...recipientScopes[record.recipientScope]] : [];
    const valid = Boolean(!record.revokedAt && record.evidenceRef && record.evidenceVersion &&
      record.agreement && record.mandate && record.attestAuthority && record.jurisdiction === 'MK' &&
      recipientParties.length && !expired);
    const shareValid = Boolean(valid && record.sharing && record.attestSharing);
    const documentAllocation = allocationFor(record);
    const allowedDocuments = Object.fromEntries(recipientParties.map(party => {
      if (!shareValid) return [party, []];
      if (recipientParties.length === 1) return [party, Object.keys(documentNames)];
      return [party, documentAllocations[documentAllocation?.[party]] ?? []];
    }));
    return { ...record, recipientParties, expired, valid, shareValid, documentAllocation, allowedDocuments };
  }

  function authorityLedger(state) {
    const records = new Map();
    for (const event of state.authorityEvents) {
      if (event.type === 'recorded') {
        if (!event.record?.id || records.has(event.record.id)) fail('read');
        records.set(event.record.id, { ...event.record, revokedAt: null, revokedBy: null });
      } else if (event.type === 'revoked') {
        const record = records.get(event.authorityId);
        if (!record || record.revokedAt || !event.at) fail('read');
        record.revokedAt = event.at;
        record.revokedBy = event.actor;
      } else fail('read');
    }
    const history = [...records.values()];
    return { current: history.at(-1) || null, history };
  }

  function officeAuthority(state) {
    const { current, history } = authorityLedger(state);
    const authority = authorityStatus(current);
    return {
      authority,
      authorityHistory: history.map(record => {
        const status = record.revokedAt ? 'revoked' : record.id !== current.id ? 'superseded' :
          authority.expired ? 'expired' : authority.valid ? 'active' : 'incomplete';
        return { ...record, status, documentAllocation: allocationFor(record) };
      }),
    };
  }

  function checkExpectedAuthority(payload, current) {
    if (Object.hasOwn(payload, 'expectedAuthorityId') && payload.expectedAuthorityId !== (current?.id || '')) {
      fail('authorityChanged');
    }
  }

  function aggregate(records) {
    const counts = new Map();
    for (const entry of records) {
      const key = today(new Date(entry.at));
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts].sort(([left], [right]) => right.localeCompare(left)).map(([date, count]) => ({ date, count }));
  }

  function registerExample(example, language) {
    if (!Object.hasOwn(registerExamples, example)) return null;
    return registerExamples[example][locales.indexOf(language)] || null;
  }

  function registerText(payload) {
    const language = oneOf(payload.language || 'sq', locales);
    const note = text(payload.text);
    return {
      text: note,
      language,
      ...(registerExample(payload.example, language) === note ? { example: payload.example } : {}),
    };
  }

  function memberDocuments(state) {
    const outbound = state.register.filter(entry => entry.type === 'outbound');
    return state.documents.map(document => ({
      ...document,
      sharedWith: outbound.filter(entry => entry.documents.some(shared => shared.id === document.id))
        .map(({ party, at }) => ({ party, at }))
    }));
  }

  function read(role, ref = '') {
    if (!mayView(role, ref)) return { access: false };
    const full = readState();
    if (role === 'manager') return { access: true, view: 'management', total: full.register.length, counts: aggregate(full.register) };
    if (role === 'agent') return { access: true, caseRef: sourceRef, phase: full.intake ? 'referred' : 'new', member, intake: full.intake };
    if (role === 'member') return {
      access: true, caseRef, phase: phase(full), member, intake: full.intake, request: full.request,
      documents: memberDocuments(full), responseClock: responseClock(full.documents, full.messages),
      messages: full.messages.map(({ from, text, at, language }) => ({ from, text, at, language })), closed: full.closed
    };
    const isAssigned = Boolean(full.assignment);
    const view = ref === '' ? 'queue' : 'case';
    if (role === 'admin') return {
      access: true, view, caseRef, phase: phase(full), isAssigned, canWrite: isAssigned && !full.closed,
      ...officeAuthority(full), register: full.register, documents: full.documents
    };
    const nextFollowup = full.followup?.date || full.register.at(-1)?.date || full.request?.date || full.assignment?.date;
    return {
      access: true, view, caseRef, phase: phase(full), member, intake: full.intake,
      assignment: full.assignment, isAssigned, canWrite: isAssigned && !full.closed,
      request: full.request, documents: full.documents, messages: full.messages,
      internalNotes: full.internalNotes, responseClock: responseClock(full.documents, full.messages),
      ...officeAuthority(full), register: full.register, followup: full.followup, nextFollowup,
      isOverdue: Boolean(!full.closed && nextFollowup && nextFollowup < today()), closed: full.closed
    };
  }

  function need(role, wanted) {
    if (role !== wanted) fail('denied');
  }

  function needStage(condition) {
    if (!condition) fail('order');
  }

  function assigned(role, state) {
    need(role, 'staff');
    needStage(state.assignment && !state.closed);
  }

  function canCorrespond(role, state) {
    if (!['staff', 'admin'].includes(role)) fail('denied');
    needStage(state.assignment && !state.closed);
  }

  function memberNotificationLanguage() {
    try {
      const preferred = localStorage.getItem('radha-shkup-member-locale:arta');
      return locales.includes(preferred) ? preferred : 'en';
    } catch {
      return 'en';
    }
  }

  function createMessage(role, payload) {
    const recipientLanguage = role === 'staff' ? memberNotificationLanguage() : 'mk';
    const language = oneOf(payload.language || 'sq', locales);
    return {
      id: id(), from: role, text: text(payload.text), at: now(), language,
      notification: { status: role === 'staff' && checked(payload.failed) ? 'failed' : 'sent',
        attempts: 1, language: recipientLanguage }
    };
  }

  const actions = {
    refer(role, state, payload) {
      need(role, 'agent');
      if (state.intake) return;
      if (checked(payload.injury)) fail('injury');
      const accidentDate = date(payload.accidentDate);
      if (accidentDate > today()) fail('date');
      const country = oneOf(payload.country, ['MK']);
      const vehicleCountry = oneOf(payload.vehicleCountry, ['AL', 'XK', 'DE', 'CH', 'RS', 'BG', 'GR', 'ME', 'TR']);
      state.intake = { sourceRef, at: now(), actor: actors.agent, accidentDate, country, vehicleCountry, summary: text(payload.summary) };
    },
    assign(role, state, payload) {
      need(role, 'staff');
      needStage(state.intake && !state.closed);
      if (!state.assignment) state.assignment = { name: actors.staff, next: text(payload.next, 220), date: date(payload.date), at: now() };
    },
    note(role, state, payload) {
      assigned(role, state);
      state.internalNotes.push({ text: text(payload.text), actor: actors.staff, at: now() });
    },
    requestDocument(role, state, payload) {
      assigned(role, state);
      state.request = { text: text(payload.text, 420), date: date(payload.date), at: now() };
    },
    attach(role, state, payload) {
      need(role, 'member');
      needStage(state.request && !state.closed);
      const document = oneOf(payload.document, Object.keys(documentNames));
      if (!state.documents.some(entry => entry.id === document)) {
        state.documents.push({ id: document, name: documentNames[document], at: now() });
      }
    },
    memberMessage(role, state, payload) {
      need(role, 'member');
      needStage(state.intake && !state.closed);
      state.messages.push(createMessage(role, payload));
    },
    staffReply(role, state, payload) {
      assigned(role, state);
      state.messages.push(createMessage(role, payload));
    },
    retryNotice(role, state, payload) {
      assigned(role, state);
      const message = state.messages.find(entry => entry.id === payload.id && entry.from === 'staff');
      needStage(message);
      if (message.notification.status === 'failed') {
        message.notification = { ...message.notification, status: 'sent', attempts: message.notification.attempts + 1 };
      }
    },
    setAuthority(role, state, payload) {
      canCorrespond(role, state);
      const { current, history } = authorityLedger(state);
      checkExpectedAuthority(payload, current);
      const evidenceRef = text(payload.evidenceRef, 80);
      const evidenceVersion = text(payload.evidenceVersion, 30);
      if (history.some(record => record.evidenceRef?.toUpperCase() === evidenceRef.toUpperCase() &&
          record.evidenceVersion?.toUpperCase() === evidenceVersion.toUpperCase())) fail('authorityDuplicate');
      const recipientScope = oneOf(payload.recipientScope, Object.keys(recipientScopes));
      const documentAllocation = recipientScope === 'bureau-and-insurer' ? {
        bureau: oneOf(payload.bureauDocuments, Object.keys(documentAllocations)),
        insurer: oneOf(payload.insurerDocuments, Object.keys(documentAllocations)),
      } : null;
      const record = {
        id: id(), evidenceRef, evidenceVersion, recipientScope, documentAllocation,
        agreement: checked(payload.agreement), mandate: checked(payload.mandate), sharing: checked(payload.sharing),
        attestAuthority: checked(payload.attestAuthority), attestSharing: checked(payload.attestSharing),
        jurisdiction: oneOf(payload.jurisdiction, ['MK', 'other']), expires: date(payload.expires),
        actor: actors[role], at: now()
      };
      state.authorityEvents.push({ type: 'recorded', record });
    },
    revoke(role, state, payload) {
      canCorrespond(role, state);
      const { current } = authorityLedger(state);
      checkExpectedAuthority(payload, current);
      needStage(current);
      if (payload.expectedAuthorityAt !== undefined && current.at !== payload.expectedAuthorityAt) fail('authorityChanged');
      if (!current.revokedAt) {
        state.authorityEvents.push({ type: 'revoked', authorityId: current.id, at: now(), actor: actors[role] });
      }
    },
    outbound(role, state, payload) {
      canCorrespond(role, state);
      const { current } = authorityLedger(state);
      checkExpectedAuthority(payload, current);
      const authority = authorityStatus(current);
      const party = oneOf(payload.party, ['bureau', 'insurer']);
      if (!authority?.valid || !authority.recipientParties.includes(party)) fail('authority');
      const ids = Array.isArray(payload.documents) ? payload.documents : payload.documents ? [payload.documents] : [];
      const documents = state.documents.filter(document => ids.includes(document.id));
      if (documents.length !== new Set(ids).size) fail('document');
      if (documents.length && !authority.shareValid) fail('sharing');
      if (documents.some(document => !authority.allowedDocuments[party].includes(document.id))) fail('recipientDocument');
      state.register.push({
        id: id(), type: 'outbound', party,
        channel: oneOf(payload.channel, ['portal', 'phone', 'mail']),
        ...registerText(payload), externalRef: text(payload.externalRef, 80),
        at: now(), date: date(payload.date), actor: actors[role], documents, authority
      });
    },
    inbound(role, state, payload) {
      canCorrespond(role, state);
      const outgoing = state.register.find(entry => entry.type === 'outbound' && entry.id === payload.outboundId);
      needStage(outgoing);
      state.register.push({
        id: id(), type: 'inbound', outboundId: outgoing.id, party: outgoing.party, channel: outgoing.channel,
        ...registerText(payload), externalRef: outgoing.externalRef,
        at: now(), date: date(payload.date), actor: actors[role], documents: []
      });
    },
    followUp(role, state, payload) {
      assigned(role, state);
      needStage(state.register.some(entry => entry.type === 'inbound'));
      const followedOn = date(payload.date);
      if (followedOn > today()) fail('date');
      state.followup = { text: text(payload.text), date: followedOn, at: now() };
    },
    closeCase(role, state, payload) {
      assigned(role, state);
      needStage(state.followup && state.register.some(entry => entry.type === 'inbound'));
      state.closed = { text: text(payload.text), at: now() };
    }
  };

  function run(role, ref, action, payload = {}) {
    if (!mayView(role, ref) || role === 'manager' || !Object.hasOwn(actions, action)) fail('denied');
    if (role !== 'agent' && ref !== caseRef) fail('denied');
    return mutate(state => actions[action](role, state, payload));
  }

  if (window.GreenCardTrial?.KEY === 'radha-shkup-fable-green-card-v1') {
    window.GreenCardBaselineTrial = window.GreenCardTrial;
  }
  window.GreenCardTrial = Object.freeze({
    KEY, caseRef, sourceRef, actors, documentNames, documentAllocations,
    registerExample, memberNotificationLanguage, read, run, resetTrial
  });
  void refreshView(true).catch(() => {});
})();
