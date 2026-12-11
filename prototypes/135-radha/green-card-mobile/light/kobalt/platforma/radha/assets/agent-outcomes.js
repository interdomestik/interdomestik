/* Shared, office-safe outcomes. Contact notes and attempts stay in the agent's tab. */
(function () {
  'use strict';

  var matrix = window.RadhaMatrix;
  var agent = matrix.PROFILES.nita;
  var prefix = ['radha-agent-outcome', 'v1', agent.tenantId, agent.branchId, agent.userId].join(':') + ':';
  var requesters = {
    'NDJ-PROVË-031': 'drita', 'NDJ-PROVË-034': 'arsim', 'NDJ-PROVË-038': 'drita',
    'NDJ-PROVË-039': 'ljubica', 'NDJ-PROVË-040': 'drita', 'NDJ-PROVË-041': 'arsim', 'NDJ-PROVË-042': 'ljubica'
  };

  function allowed(ref, audience) {
    if (!Object.hasOwn(requesters, ref) || !sessionStorage.getItem('radha-matrix-ctx')) return false;
    var profile = matrix.getCtx();
    if (profile.tenantId !== agent.tenantId || profile.branchId !== agent.branchId) return false;
    if (audience === 'agent') return profile.role === 'agent' && profile.userId === agent.userId && profile.agentLinkActive;
    return profile.role === 'branch_manager' || (profile.role === 'staff' && profile.userId === requesters[ref]);
  }

  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var parsed = new Date(value);
    return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
  }

  function validate(value) {
    if (!value || typeof value.revision !== 'string' || !value.revision || typeof value.pending !== 'boolean' ||
        (value.status === 'no-answer' ? !validDate(value.confirmedDue) : value.confirmedDue !== null) ||
        !(['reached', 'no-answer'].includes(value.status) || (value.pending && value.status === null)) ||
        (value.pending && value.status === 'reached')) throw new Error('Invalid shared follow-up result');
    return { revision: value.revision, pending: value.pending, status: value.status, confirmedDue: value.confirmedDue };
  }

  function read(ref, audience) {
    if (!allowed(ref, audience)) return null;
    var raw = localStorage.getItem(prefix + ref);
    return raw === null ? null : validate(JSON.parse(raw));
  }

  function write(ref, value, expectedRevision) {
    if (!allowed(ref, 'agent')) throw new Error('Unavailable follow-up');
    var current = read(ref, 'agent');
    if ((current?.revision || '') !== expectedRevision) throw new Error('Changed follow-up');
    var payload = JSON.stringify(validate(value));
    localStorage.setItem(prefix + ref, payload);
    if (localStorage.getItem(prefix + ref) !== payload) throw new Error('Unconfirmed follow-up publication');
  }

  function serialize(ref, action, onError) {
    if (navigator.locks?.request) {
      navigator.locks.request(prefix + ref, action).catch(onError);
      return;
    }
    try { action(); } catch (error) { onError(error); }
  }

  window.RadhaAgentOutcomes = {
    refs: Object.freeze(Object.keys(requesters)),
    canReadForOffice: function (ref) { return allowed(ref, 'office'); },
    readForOffice: function (ref) { return read(ref, 'office'); },
    readForAgent: function (ref) { return read(ref, 'agent'); },
    changed: function (event) { return event.key === null || event.key.startsWith(prefix); },
    write: write,
    serialize: serialize
  };
})();
