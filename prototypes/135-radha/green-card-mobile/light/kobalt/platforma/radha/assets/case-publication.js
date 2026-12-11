/* Faza dhe data e miratuar për dosjen e lidhur në këtë prototip. */
(function () {
  'use strict';

  var matrix = window.RadhaMatrix;
  var ref142 = 'CLM-MK-2026-000142';
  var keyPrefix = 'radha-case-publication:v1:';
  var reviewStatus = 'Në shqyrtim';

  function scope(ref, audience) {
    if (ref !== ref142) return null;
    matrix.syncProfile();
    if (!sessionStorage.getItem('radha-matrix-ctx')) return null;
    var actor = matrix.getCtx();
    var dossier = matrix.findDossier(ref);
    if (!dossier || dossier.ref !== ref || dossier.state !== 'submitted' || !dossier.agentLinkActive ||
        actor.tenantId !== dossier.tenantId || actor.branchId !== dossier.branchId) return null;
    if (audience === 'office') {
      if (!['admin', 'tenant_admin'].includes(actor.role)) return null;
    } else if (audience === 'staff') {
      if (!['staff', 'branch_manager'].includes(actor.role) || !matrix.checkAccess('staff', ref, actor).allowed) return null;
    } else if (actor.role !== 'agent' || !matrix.checkAccess('agent', ref, actor).allowed) {
      return null;
    }
    return dossier;
  }

  function key(dossier) {
    return keyPrefix + [dossier.tenantId, dossier.branchId, dossier.agentId, dossier.ref].map(encodeURIComponent).join(':');
  }

  function validDate(date) {
    if (typeof date !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date)) return false;
    var parsed = new Date(date);
    return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date;
  }

  function stored(dossier) {
    var raw = localStorage.getItem(key(dossier));
    if (raw === null) return null;
    var value = JSON.parse(raw);
    if (!value || value.ref !== dossier.ref || value.stage !== 'review' || !validDate(value.nextUpdateDate) ||
        (value.revision !== undefined && (!Number.isSafeInteger(value.revision) || value.revision < 1))) {
      throw new Error('Përditësimi i miratuar nuk u lexua.');
    }
    return { status: reviewStatus, nextUpdateDate: value.nextUpdateDate, revision: value.revision || 1 };
  }

  function readFor(ref, audience) {
    var dossier = scope(ref, audience);
    var value = dossier && stored(dossier);
    if (!value || audience === 'office') return value;
    return { status: value.status, nextUpdateDate: value.nextUpdateDate };
  }

  function publishReview(ref, date, expectedRevision) {
    var dossier = scope(ref, 'office');
    if (!dossier) throw new Error('Ky profil nuk mund të miratojë përditësimin për këtë dosje.');
    if (!validDate(date)) throw new Error('Zgjidhni një datë të vlefshme për përditësimin e radhës.');
    var recordKey = key(dossier);
    var publisher = matrix.getCtx().userId;
    function publish() {
      var activeDossier = scope(ref, 'office');
      if (!activeDossier || key(activeDossier) !== recordKey || matrix.getCtx().userId !== publisher) {
        throw new Error('Ky profil nuk mund të miratojë përditësimin për këtë dosje.');
      }
      var existing = stored(activeDossier);
      if (existing && existing.nextUpdateDate === date) return existing;
      var revision = existing?.revision || 0;
      if (expectedRevision !== revision) {
        var conflict = new Error('Data e miratuar ndryshoi ndërkohë.');
        conflict.code = 'publication-conflict';
        throw conflict;
      }
      var internal = JSON.parse(sessionStorage.getItem('radha-office:' + dossier.tenantId) || '{}');
      if (!existing && internal?.cases?.[ref] !== 'review') {
        throw new Error('Kalojeni dosjen në shqyrtim para se të miratoni përditësimin.');
      }
      localStorage.setItem(recordKey, JSON.stringify({ ref: ref, stage: 'review', nextUpdateDate: date, revision: revision + 1 }));
      var verified = stored(activeDossier);
      if (!verified || verified.nextUpdateDate !== date || verified.revision !== revision + 1) {
        throw new Error('Publikimi nuk u konfirmua.');
      }
      return verified;
    }
    return navigator.locks?.request ? navigator.locks.request(recordKey, publish) : publish();
  }

  window.RadhaCasePublication = {
    keyPrefix: keyPrefix,
    canPublish: function (ref) { return Boolean(scope(ref, 'office')); },
    publishReview: publishReview,
    readForOffice: function (ref) { return readFor(ref, 'office'); },
    readForStaff: function (ref) { return readFor(ref, 'staff'); },
    readForAgent: function (ref) { return readFor(ref, 'agent'); },
  };
})();
