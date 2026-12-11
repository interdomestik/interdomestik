/* Phase 0 rehearsal data. The state and the actors are confined to this static prototype. */
(function () {
  'use strict';
  const key = 'radha-stage6-sales:v1:tenant_mk:shkup-qender';
  const actors = ['nita', 'drita', 'arsim', 'ljubica', 'vesa', 'besnik-ta'];
  const buyers = [['A', 'Arta Shembulli'], ['B', 'Blerim Shembulli']];
  const rosterFixtures = {
    valid: [['E01', 'Punonjësja Provë A'], ['E02', 'Punonjësi Provë B']],
    duplicate: [['E01', 'Punonjësja Provë A'], ['E01', 'Punonjësja Provë A']],
    overCap: [['E01', 'Punonjësja Provë A'], ['E02', 'Punonjësi Provë B'], ['E03', 'Punonjësja Provë C']],
  };
  const company = { name: 'Kompania Shembull DOOEL', seats: 2, through: '2027-12-03' };
  const quote = {
    entity: 'Interdomestik DOOEL Shkup', plan: 'Anëtarësi vjetore', terms: 'PROVE-2026-01',
    currency: 'EUR', priceMinor: 2000, rate: '62.0000', rateDate: '2026-11-30', amountMinor: 124000,
  };
  const actor = id => actors.includes(id) ? window.RadhaMatrix.PROFILES[id] : null;
  const scoped = profile => profile?.tenantId === 'tenant_mk' && profile.branchId === 'shkup-qender';
  const role = (profile, ...roles) => scoped(profile) && roles.includes(profile.role);
  const canRecord = profile => role(profile, 'staff') || (role(profile, 'agent') && profile.agentLinkActive);
  const cashOffice = profile => role(profile, 'staff', 'branch_manager', 'admin', 'tenant_admin');
  const companyOffice = profile => role(profile, 'staff', 'branch_manager', 'admin', 'tenant_admin');
  const canRead = profile => canRecord(profile) || cashOffice(profile);
  const companyAdmin = profile => role(profile, 'admin', 'tenant_admin');
  const canClose = profile => role(profile, 'branch_manager');
  const now = () => new Date().toISOString();
  const businessDay = at => window.RadhaFormat.businessDay(at);
  function closeDay(value, at = now()) {
    const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + 'T12:00:00Z') : null;
    return date && Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) && value <= businessDay(at)
      ? value : businessDay(at);
  }
  const source = value => String(value ?? '').trim().toUpperCase();
  function requireRule(allowed, code = 'denied', issue) {
    if (!allowed) throw Object.assign(Error(code), { issue });
  }
  function token(value, field = 'reference') {
    const normalized = source(value);
    requireRule(/^[A-Z0-9][A-Z0-9-]{2,39}$/.test(normalized), 'reference', { field });
    return normalized;
  }
  function minor(value) {
    const match = /^(\d{1,8})(?:[.,](\d{1,2}))?$/.exec(String(value ?? '').trim());
    requireRule(Boolean(match), 'amount', { field: 'amount' });
    return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  }
  function read() {
    const raw = localStorage.getItem(key);
    if (!raw) return { sequence: 0, cash: [], company: null, closes: [] };
    const state = JSON.parse(raw);
    requireRule(Array.isArray(state.cash) && Array.isArray(state.closes) && Number.isSafeInteger(state.sequence), 'unread');
    return state;
  }
  function write(state) {
    const expected = JSON.stringify(state);
    localStorage.setItem(key, expected);
    requireRule(localStorage.getItem(key) === expected, 'unconfirmed');
  }
  function sum(rows) { return rows.reduce((value, row) => value + row.amountMinor, 0); }
  function cashFor(state, profile) {
    return profile.role === 'agent' ? state.cash.filter(item => item.collector === profile.userId) : state.cash;
  }
  function stage(item) {
    return item.reconciled ? 'reconciled' : item.deposit ? 'deposited' : item.received ? 'handed' : 'held';
  }
  function cashDifference(item) {
    const check = item.checks.at(-1);
    if (!item.deposit || item.reconciled || check?.match !== false) return null;
    return {
      statement: check.statement, by: check.by, at: check.at,
      expectedReference: item.deposit.reference, observedReference: check.deposit,
      expectedAmountMinor: item.amountMinor, observedAmountMinor: check.amountMinor,
    };
  }
  function snapshot(state, day) {
    const rows = state.cash.filter(item => businessDay(item.paidAt) === day);
    const resolved = rows.filter(item => item.reconciled);
    const unresolved = rows.filter(item => !item.reconciled).map(item => {
      const difference = cashDifference(item);
      return {
        ref: item.receipt, amountMinor: item.amountMinor, stage: stage(item), holder: item.holder,
        ...(difference ? { difference } : {}),
      };
    });
    return { day, receivedMinor: sum(rows), reconciledMinor: sum(resolved), unresolvedMinor: sum(unresolved), unresolved };
  }
  function rehearsalOpen() {
    const settings = new URLSearchParams(location.search).getAll('simulim');
    return settings.length === 1 && settings[0] === '1';
  }
  function get(profileId, rehearsal, day) {
    const profile = actor(profileId);
    if (!rehearsal || !rehearsalOpen() || !canRead(profile)) return null;
    const state = read();
    return {
      cash: cashFor(state, profile),
      company: companyOffice(profile) ? state.company : null,
      close: canClose(profile) ? snapshot(state, closeDay(day)) : null,
      closes: canClose(profile) ? state.closes : [],
    };
  }
  function cashByReceipt(state, value) {
    const item = state.cash.find(row => row.receipt === value);
    requireRule(Boolean(item), 'denied');
    return item;
  }
  function recordCash(state, profile, data, at) {
    requireRule(canRecord(profile));
    const buyer = buyers.find(row => row[0] === data.buyer);
    requireRule(Boolean(buyer), 'buyer', { field: 'buyer' });
    requireRule(minor(data.amount) === quote.amountMinor, 'mismatch', { field: 'amount', expected: quote.amountMinor });
    requireRule(!state.cash.some(row => row.buyer === buyer[0]), 'duplicate', { field: 'buyer' });
    const number = ++state.sequence;
    const receipt = 'ARK-PROVE-2026-' + String(number).padStart(4, '0');
    state.cash.push({
      receipt, buyer: buyer[0], buyerName: buyer[1], collector: profile.userId, holder: profile.userId,
      amountMinor: quote.amountMinor, quote, businessDay: businessDay(at),
      paidAt: at, heldAt: at, checks: [],
    });
  }
  function matchIssues(reference, expectedRef, amount, expectedAmount) {
    const issues = [];
    if (reference !== expectedRef) issues.push({ field: 'reference', expected: expectedRef });
    if (amount !== expectedAmount) issues.push({ field: 'amount', expected: expectedAmount });
    return issues;
  }
  function moveCash(state, name, profile, data, at) {
    const item = cashByReceipt(state, data.receipt);
    const staff = role(profile, 'staff');
    const id = profile.userId;
    const holder = item.holder === id;
    const target = actor(data.recipient);
    if (name === 'verifyCash') {
      requireRule(staff && !item.verification);
      requireRule(id !== item.collector, 'ownReceipt');
      item.verification = { by: id, at };
    } else if (name === 'activateCash') {
      requireRule(staff && !item.activation);
      requireRule(Boolean(item.verification), 'verifyFirst');
      item.activation = { by: id, at, through: '2027-12-03' };
    } else if (name === 'offerCash') {
      requireRule(canRecord(profile) && holder && !item.transfer && !item.received && !item.deposit);
      requireRule(role(target, 'staff') && target.userId !== id, 'recipient', { field: 'recipient' });
      item.transfer = { from: id, to: target.userId, at };
    } else if (name === 'acceptCash') {
      requireRule(staff && item.transfer?.to === id && !item.received && !item.deposit);
      item.holder = id;
      item.received = { ...item.transfer, by: id, at };
    } else if (name === 'depositCash') {
      requireRule(staff && holder && Boolean(item.received) && !item.deposit);
      const reference = token(data.reference);
      requireRule(!state.cash.some(row => row.deposit?.reference === reference), 'duplicate', { field: 'reference' });
      requireRule(minor(data.amount) === item.amountMinor, 'mismatch', { field: 'amount', expected: item.amountMinor });
      item.deposit = { reference, amountMinor: item.amountMinor, by: id, at };
    } else if (name === 'reconcileCash') {
      requireRule(staff && Boolean(item.deposit) && !item.reconciled);
      const statement = token(data.statement, 'statement');
      const deposit = token(data.reference);
      const amountMinor = minor(data.amount);
      requireRule(!state.cash.some(row => row.reconciled?.statement === statement) &&
        state.company?.payment?.statement !== statement, 'duplicate', { field: 'statement' });
      const issues = matchIssues(deposit, item.deposit.reference, amountMinor, item.amountMinor);
      const match = !issues.length;
      const evidence = { statement, deposit, amountMinor, match, by: id, at };
      item.checks.push(evidence);
      if (match) item.reconciled = evidence;
      return match ? 'ok' : { code: 'difference', issues };
    } else requireRule(false);
    return 'ok';
  }
  function newInvoice(state, profile, at) {
    requireRule(companyAdmin(profile) && !state.company);
    state.company = {
      invoice: 'FAT-PROVE-2026-0001', reference: 'MK-COMP-PROVE-0001', amountMinor: quote.amountMinor * company.seats,
      quote, by: profile.userId, at, payments: [], revisions: [],
    };
  }
  function activeRoster(invoice) {
    return invoice.revisions.at(-1);
  }
  function rosterErrors(rows) {
    const employeeIds = new Set();
    const errors = [];
    rows.forEach(([id], index) => {
      if (employeeIds.has(id)) errors.push({ row: index + 1, code: 'rosterDuplicate' });
      employeeIds.add(id);
    });
    if (rows.length > company.seats) errors.push({ row: company.seats + 1, code: 'rosterCap' });
    return errors;
  }
  function moveCompany(state, action, profile, data, at) {
    const invoice = state.company;
    requireRule(Boolean(invoice) && companyOffice(profile) && !invoice.activated);
    const by = profile.userId;
    const roster = activeRoster(invoice);
    if (action === 'matchInvoice') {
      requireRule(role(profile, 'staff') && !invoice.payment);
      const statement = token(data.statement, 'statement');
      const reference = token(data.reference);
      const amountMinor = minor(data.amount);
      requireRule(!state.cash.some(row => row.reconciled?.statement === statement), 'duplicate', { field: 'statement' });
      const issues = matchIssues(reference, invoice.reference, amountMinor, invoice.amountMinor);
      const match = !issues.length;
      const evidence = { statement, reference, amountMinor, match, by, at };
      invoice.payments.push(evidence);
      if (match) invoice.payment = evidence;
      return match ? 'ok' : { code: 'difference', issues };
    }
    if (action === 'previewRoster') {
      requireRule(role(profile, 'staff'));
      const rows = Object.hasOwn(rosterFixtures, data.fixture) ? rosterFixtures[data.fixture] : null;
      requireRule(Boolean(rows), 'rosterChoose', { field: 'fixture' });
      if (roster?.fixture === data.fixture) return 'ok';
      invoice.revisions.push({ version: invoice.revisions.length + 1, fixture: data.fixture, rows,
        errors: rosterErrors(rows), by, at });
    } else if (action === 'recordApproval') {
      requireRule(companyAdmin(profile) && roster && !roster.approved && !roster.errors.length, 'rosterPending');
      const evidence = token(data.evidence, 'evidence');
      roster.approved = { evidence, by, at };
    } else if (action === 'verifyRoster') {
      requireRule(role(profile, 'staff') && roster?.approved && !roster.verified && !roster.errors.length, 'rosterPending');
      roster.verified = { by, at };
    } else if (action === 'activateCompany') {
      requireRule(role(profile, 'staff') && roster?.approved && roster.verified && !roster.errors.length, 'rosterPending');
      requireRule(Boolean(invoice.payment), 'paymentFirst');
      invoice.activated = { by, at, through: company.through, seats: roster.rows.length, revision: roster.version };
    } else requireRule(false);
    return 'ok';
  }
  function act(name, payload, profileId, rehearsal, clock = now) {
    const profile = actor(profileId);
    requireRule(rehearsal && rehearsalOpen() && canRead(profile));
    const perform = () => {
      const state = read();
      const at = clock();
      let result = 'ok';
      if (name === 'recordCash') recordCash(state, profile, payload, at);
      else if (name === 'closeCash') {
        requireRule(canClose(profile));
        const report = snapshot(state, closeDay(payload.day, at));
        requireRule(report.receivedMinor > 0, 'noPayments');
        const signature = JSON.stringify(report);
        if (state.closes.findLast(close => close.day === report.day)?.signature === signature) return 'ok';
        state.closes.push({ ...report, signature, at, by: profile.userId });
      } else if (name === 'issueInvoice') newInvoice(state, profile, at);
      else if (['matchInvoice', 'previewRoster', 'recordApproval', 'verifyRoster', 'activateCompany'].includes(name)) {
        result = moveCompany(state, name, profile, payload, at);
      } else result = moveCash(state, name, profile, payload, at);
      write(state);
      return result;
    };
    return navigator.locks?.request ? navigator.locks.request(key, perform) : perform();
  }

  window.Stage6SalesStore = {
    key, actor, actors, buyers, quote, company, stage, scoped, role, canRead, canRecord, cashOffice, companyOffice,
    companyAdmin, canClose, cashDifference, closeDay, get, act,
  };
})();
