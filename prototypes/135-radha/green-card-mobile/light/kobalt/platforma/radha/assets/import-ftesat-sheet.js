/* WP-09 comparison fixture. All rows and addresses are synthetic. */
(function () {
  'use strict';

  const list = 'LST-TEST-0001';
  const otherList = 'LST-TEST-0002';
  const checked = '2026-12-03';
  const columns = ['first_name', 'last_name', 'email', 'member_type', 'company_code', 'company_name',
    'contract_number', 'paid_until', 'language'];
  const first = ['Agim', 'Besa', 'Marko', 'Elena', 'Drita', 'Ilir', 'Vesna', 'Arta', 'Goran', 'Lule', 'Petar', 'Teuta'];
  const last = ['Shembulli', 'Provani', 'Testovski', 'Primerova', 'Modeli', 'Fiktivi', 'Mostra', 'Probni'];
  const fixed = new Map([[310, email => email.replace('.test', '')], [455, email => email.replace('@', '')],
    [689, email => email.replace('@', '@@')], [944, email => email.replace('.', ' ')],
    [1127, email => email.replace('.test', ',test')]]);
  const past = new Map([[145, '2026-09-30'], [702, '2026-11-15'], [1333, '2026-12-02']]);
  const repeat = new Map([[903, 214], [1188, 377]]);
  const cross = { row: 618, other: 23, name: 'Mira Shembulli',
    email: ['mira.shembu', 'll', 'i@shembull.test'], otherEmail: ['mira.shembu', 'l', 'i@shembull.test'],
    date: '2027-03-14', otherDate: '2026-12-31' };
  const resolutions = ['email-77', 'email-1290', 'past', 'repeat', 'active'];

  function regular(row, company = false) {
    const code = String(row).padStart(4, '0');
    const month = String(1 + (row % 12)).padStart(2, '0');
    const day = String(1 + (row % 28)).padStart(2, '0');
    const firstName = first[row % first.length];
    const lastName = last[row % last.length];
    return { row, name: firstName + ' ' + lastName, firstName, lastName,
      email: (company ? 'c' : 'm') + code + '@shembull.test',
      memberType: company ? 'company' : 'individual',
      companyCode: company ? 'TEST-DOOEL' : '', companyName: company ? 'Kompania Test DOOEL' : '',
      contractNumber: company ? 'PROVE-KONTRATA-01' : '', language: row === 1402 || row % 2 === 0 ? 'sq' : 'mk',
      date: '2027-' + month + '-' + day, payment: (company ? 'PROVE-C-' : 'PROVE-I-') + code,
      status: 'clean', of: null };
  }

  function individual(row, revision) {
    let item = regular(row);
    if (repeat.has(row)) item = { ...regular(repeat.get(row)), row, status: 'repeat', of: repeat.get(row) };
    if (past.has(row)) item = { ...item, date: past.get(row), status: 'past' };
    if (row === 77 || row === 1290) item = { ...item, email: row === 77 ? '' : 'prove.pa-adrese', status: 'email' };
    if (row === 1010) item = { ...item, status: 'active' };
    if (row === cross.row) item = { ...item, name: cross.name, firstName: 'Mira', lastName: 'Shembulli', email: cross.email.join(''), date: cross.date, status: 'cross' };
    if (revision === 1 && fixed.has(row)) item = { ...item, email: fixed.get(row)(item.email), status: 'email' };
    if (row === 1402) item = { ...item, name: 'Arta Krasniqi', firstName: 'Arta', lastName: 'Krasniqi', email: 'arta.k@shembull.test',
      date: '2027-11-30', payment: 'PROVE-PAGUAR-01402' };
    return Object.freeze(item);
  }

  const sheets = Object.fromEntries([1, 2].map(revision => [revision,
    Object.freeze(Array.from({ length: 1412 }, (_, index) => individual(index + 1, revision)))]));
  const companyRows = Object.freeze(Array.from({ length: 64 }, (_, index) => {
    const item = regular(index + 1, true);
    return Object.freeze(item.row === cross.other
      ? { ...item, name: cross.name, firstName: 'Mira', lastName: 'Shembulli', email: cross.otherEmail.join(''), date: cross.otherDate, status: 'cross', of: cross.row }
      : item);
  }));

  function outcome(item, state, revision) {
    if (item.status === 'clean') return 'eligible';
    if (revision === 1) return 'unresolved';
    if (item.status === 'cross') return state.duplicate?.choice === 'individual' ? 'eligible' :
      state.duplicate?.choice === 'other' ? 'excluded' : 'unresolved';
    return state.resolutions.includes(item.status === 'email' ? 'email-' + item.row : item.status) ? 'excluded' : 'unresolved';
  }

  function counts(state, revision) {
    const result = { eligible: 0, excluded: 0, unresolved: 0 };
    sheets[revision].forEach(item => result[outcome(item, state, revision)]++);
    return result;
  }

  function ready(state) {
    return state.revision === 2 && resolutions.every(key => state.resolutions.includes(key));
  }

  function eligible(state) {
    return sheets[2].filter(item => outcome(item, state, 2) === 'eligible');
  }

  function csvField(value) {
    return /[",\n\r]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
  }

  async function fingerprint(rows, revision, kind) {
    const csv = [columns.join(','), ...rows.map(item => [
      item.firstName, item.lastName, item.email, item.memberType, item.companyCode,
      item.companyName, item.contractNumber, item.date, item.language
    ].map(csvField).join(','))].join('\n') + '\n';
    // Upload identity follows the CSV; approval also binds the proof references and sheet positions checked in the rehearsal.
    const serialized = kind === 'eligible' ? JSON.stringify({
      list, revision, csv, paymentReferences: rows.map(item => [item.row, item.payment])
    }) : csv;
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized));
    return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  window.RadhaImportSheet = Object.freeze({ list, otherList, checked, columns, sheets, companyRows, cross, resolutions,
    fixed: Object.freeze([...fixed.keys()]), counts, eligible, ready, outcome, fingerprint });
})();
