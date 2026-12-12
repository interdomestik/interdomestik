/* Synthetic Fable import and invitation rehearsal. */
(function () {
  'use strict';

  const KEY = 'radha-shkup-fable-import-trial-v1';
  const sheet = window.RadhaImportSheet;
  const fixture = Object.freeze({
    listId: 'LST-TEST-0001',
    revision: 2,
    name: 'Arta Krasniqi',
    email: 'arta.k@shembull.test',
    memberNo: 'MK-2026-001402',
    validUntil: '2027-11-30',
    paymentRef: 'PROVE-PAGUAR-01402',
    ref: 'CLM-MK-2026-000142',
    language: 'sq'
  });
  const dayFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Skopje', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  const week = 7 * 24 * 60 * 60 * 1000;

  function refuse(code) {
    throw Object.assign(new Error(code), { code });
  }

  function initialReview() {
    return { revision: 1, resolutions: [], submitted: false, duplicate: null };
  }

  function read() {
    const state = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (state === null) return { approved: null, imported: null, wave: null, credential: null, review: initialReview() };
    if (!state || typeof state !== 'object' || Array.isArray(state) ||
        !['approved', 'imported', 'wave', 'credential', 'review'].every(field => Object.hasOwn(state, field))) refuse('invalid-record');
    return state;
  }

  function matchesRevision(record) {
    return record?.revision === fixture.revision && /^[0-9a-f]{64}$/.test(record.fingerprint || '') &&
      Number.isSafeInteger(record.count) && record.count > 0;
  }

  function matchesImport(state) {
    return matchesRevision(state.approved) && matchesRevision(state.imported) &&
      state.approved.fingerprint === state.imported.fingerprint && state.approved.count === state.imported.count;
  }

  function verifyRevision(revision) {
    if (String(revision) !== String(fixture.revision)) refuse('wrong-revision');
  }

  function requireRole(role, permitted) {
    if (role !== permitted) refuse('role');
  }

  function now() {
    return new Date().toISOString();
  }

  function currentlyEligible(state) {
    if (!matchesImport(state)) return false;
    const parts = Object.fromEntries(dayFormatter.formatToParts(new Date()).map(part => [part.type, part.value]));
    return [parts.year, parts.month, parts.day].join('-') <= fixture.validUntil;
  }

  function save(state) {
    const serialized = JSON.stringify(state);
    localStorage.setItem(KEY, serialized);
    if (localStorage.getItem(KEY) !== serialized) refuse('save-unconfirmed');
  }

  // Re-read while holding the local lock so a retry and a second tab share the same invitation.
  function update(action) {
    const apply = () => action(read());
    return navigator.locks?.request ? navigator.locks.request(KEY, apply) : Promise.resolve().then(apply);
  }

  function display(state) {
    return { approved: state.approved, imported: state.imported, wave: state.wave };
  }

  function snapshot() {
    return display(read());
  }

  function review() { return read().review; }

  function uploadCorrected(role) {
    return update(state => {
      requireRole(role, 'staff');
      if (state.review.revision === 1) {
        state.review.revision = 2;
        state.review.previewedAt = now();
        save(state);
      }
      return state.review;
    });
  }

  function resolveIssue(role, key) {
    return update(state => {
      requireRole(role, 'staff');
      if (state.review.revision !== 2 || state.review.submitted) refuse('cannot-prepare');
      if (!sheet.resolutions.includes(key)) refuse('invalid-issue');
      if (!state.review.resolutions.includes(key)) {
        state.review.resolutions.push(key);
        save(state);
      }
      return state.review;
    });
  }

  function submitReview(role) {
    return update(state => {
      requireRole(role, 'staff');
      if (!sheet.ready(state.review)) refuse('blocking-issues');
      if (!state.review.submitted) {
        state.review.submitted = true;
        state.review.submittedAt = now();
        save(state);
      }
      return state.review;
    });
  }

  function decideDuplicate(role, choice, reason) {
    return update(async state => {
      requireRole(role, 'admin');
      if (!state.review.submitted || state.approved) refuse('cannot-decide');
      const note = String(reason || '').trim();
      if (!['individual', 'other'].includes(choice) || !note || note.length > 240) refuse('duplicate-decision-required');
      const previous = JSON.stringify(state.review);
      state.review.duplicate = { choice, reason: note };
      state.review.duplicate.fingerprint = await sheet.fingerprint(sheet.eligible(state.review), fixture.revision, 'eligible');
      if (JSON.stringify(read().review) !== previous || read().approved) refuse('changed-review');
      save(state);
      return state.review;
    });
  }

  function stageApproved(role, revision, typedCount, fingerprint) {
    return update(async state => {
      requireRole(role, 'admin');
      verifyRevision(revision);
      if (state.approved) return display(state);
      if (!state.review.submitted || !sheet.ready(state.review) || !state.review.duplicate) refuse('blocking-issues');
      const rows = sheet.eligible(state.review);
      const expected = state.review.duplicate.fingerprint;
      if (String(typedCount).trim() !== String(rows.length)) refuse('wrong-count');
      if (fingerprint !== expected || fingerprint !== await sheet.fingerprint(rows, fixture.revision, 'eligible')) {
        refuse('wrong-fingerprint');
      }
      const current = read();
      if (current.approved || JSON.stringify(current.review) !== JSON.stringify(state.review)) refuse('changed-review');
      state.approved = { revision: fixture.revision, fingerprint, count: rows.length, at: now() };
      save(state);
      return display(state);
    });
  }

  function commitImport(role, revision) {
    return update(state => {
      requireRole(role, 'owner');
      verifyRevision(revision);
      if (!matchesRevision(state.approved)) refuse('needs-approval');
      if (state.imported && !matchesRevision(state.imported)) refuse('wrong-revision');
      if (!state.imported) {
        state.imported = { revision: state.approved.revision, fingerprint: state.approved.fingerprint, count: state.approved.count, at: now() };
        if (!currentlyEligible(state)) refuse('expired-member');
        save(state);
      }
      return display(state);
    });
  }

  function issueWave(role) {
    return update(state => {
      requireRole(role, 'owner');
      if (!matchesRevision(state.imported)) refuse('needs-import');
      if (!currentlyEligible(state)) refuse('expired-member');
      if (!state.wave) {
        state.wave = {
          id: fixture.listId + '-V1',
          revision: state.imported.revision,
          fingerprint: state.imported.fingerprint,
          status: 'failed',
          at: now(),
          attempts: 1,
          token: 'prove-import-' + crypto.randomUUID(),
          expiresAt: Date.now() + week,
          lastError: 'SIM-MAIL-UNAVAILABLE'
        };
        save(state);
      }
      return display(state);
    });
  }

  function retryDelivery(role) {
    return update(state => {
      requireRole(role, 'staff');
      if (!state.wave) refuse('needs-wave');
      if (!currentlyEligible(state)) refuse('expired-member');
      if (state.wave.status === 'failed') {
        state.wave.status = 'sent';
        state.wave.sentAt = now();
        state.wave.expiresAt = Date.now() + week;
        state.wave.attempts++;
        delete state.wave.lastError;
        save(state);
      }
      return display(state);
    });
  }

  function matchesWave(state) {
    return matchesImport(state) && state.wave?.revision === state.imported.revision &&
      state.wave.fingerprint === state.imported.fingerprint;
  }

  function tokenStatus(state, token) {
    const wave = state.wave;
    if (!matchesWave(state) || !token || wave.token !== token || !['sent', 'activated'].includes(wave.status)) return 'lost';
    if (wave.status === 'activated') return 'used';
    if (!currentlyEligible(state) || Date.now() >= wave.expiresAt) return 'expired';
    return 'activate';
  }

  function inviteState(token) {
    return tokenStatus(read(), token);
  }

  function deliveredInvite() {
    const state = read();
    if (tokenStatus(state, state.wave?.token) !== 'activate') return null;
    const reqLoc = new URLSearchParams(location.search).get('loc');
    const lang = ['sq', 'mk', 'en', 'sr'].includes(state.wave?.language) ? state.wave.language
      : ['sq', 'mk', 'en', 'sr'].includes(reqLoc) ? reqLoc : fixture.language;
    const isMkRecipient = new URLSearchParams(location.search).get('recipient') === 'mk' || lang === 'mk';
    return {
      token: state.wave.token,
      email: isMkRecipient && new URLSearchParams(location.search).get('recipient') === 'mk' ? 'elena.s@shembull.test' : fixture.email,
      language: lang
    };
  }

  function commitActivation(token, activation) {
    return update(state => {
      if (tokenStatus(state, token) !== 'activate') return false;
      const { credential, accepted } = activation || {};
      if (!credential?.proof || !credential.salt || accepted?.terms !== '3.2' ||
          accepted?.privacy !== '2.1' || !Number.isFinite(Date.parse(accepted.at))) return false;
      state.wave.status = 'activated';
      state.wave.accepted = accepted;
      state.credential = credential;
      save(state);
      return true;
    });
  }

  function activationRecorded(state) {
    const accepted = state.wave?.accepted;
    return matchesWave(state) && state.wave.status === 'activated' && accepted?.terms === '3.2' &&
      accepted.privacy === '2.1' && Number.isFinite(Date.parse(accepted.at));
  }

  function credential() {
    const state = read();
    return activationRecorded(state) ? state.credential : null;
  }

  function replaceCredential(expectedProof, replacement) {
    return update(state => {
      if (!activationRecorded(state) || !expectedProof || state.credential?.proof !== expectedProof ||
          !replacement?.proof || !replacement.salt) return false;
      state.credential = replacement;
      save(state);
      return true;
    });
  }

  window.RadhaImportTrial = Object.freeze({
    KEY, fixture, snapshot, review, uploadCorrected, resolveIssue, submitReview, decideDuplicate,
    stageApproved, commitImport, issueWave, retryDelivery, inviteState,
    deliveredInvite, commitActivation, credential, replaceCredential
  });
})();
