(function () {
  'use strict';

  const sheet = window.RadhaImportSheet;
  const office = window.RadhaImportTrial;
  const words = {
    title: ['Parapamja e listës së importit', 'Претпреглед на списокот за увоз', 'Import list preview'],
    simulation: ['E simuluar · WP‑09', 'Симулирано · WP‑09', 'Simulated · WP‑09'],
    revised: ['Rishikimi', 'Ревизија', 'Revision'],
    checked: ['Kontrolluar më', 'Проверено на', 'Checked on'],
    sourceHash: ['Gjurmë e skedarit të provës', 'Отпечаток на пробната датотека', 'Test sheet fingerprint'],
    hashing: ['Po llogaritet…', 'Се пресметува…', 'Calculating…'],
    hashError: ['Gjurma nuk u llogarit', 'Отпечатокот не е пресметан', 'Fingerprint unavailable'],
    eligible: ['Do të ftohen', 'Ќе бидат поканети', 'Eligible for invitation'],
    excluded: ['Jashtë listës së miratimit', 'Надвор од списокот за одобрување', 'Outside the approval list'],
    unresolved: ['Pa vendim', 'Без одлука', 'Unresolved'],
    rows: ['Rreshta', 'Редови', 'Rows'],
    layout: ['Paraqitja e provës', 'Распоред на пробата', 'Review layout'],
    b: ['Rreshtat me probleme së pari', 'Прво редовите со проблеми', 'Problems first'],
    recommended: ['Rekomandimi i Fable, në provë', 'Препорака на Fable, во проба', 'Fable recommendation, under test'],
    a: ['Sipas rendit të fletës', 'По редослед на листот', 'Sheet order'],
    problems: ['Rreshtat me probleme', 'Редови со проблеми', 'Flagged rows'],
    totals: ['Totalet', 'Вкупно', 'Totals'],
    full: ['Lista e plotë', 'Целосен список', 'Full sheet'],
    decision: ['Dorëzimi dhe miratimi', 'Поднесување и одобрување', 'Submission and approval'],
    old: ['Hap rishikimin 1', 'Отвори ја ревизија 1', 'Open revision 1'],
    reopen: ['Hap rishikimin 2', 'Отвори ја ревизија 2', 'Open revision 2'],
    superseded: ['Rishikimi 1 u zëvendësua. Mund ta lexoni si dëshmi të provës.', 'Ревизија 1 е заменета. Достапна е за читање како доказ од пробата.', 'Revision 1 was superseded. You can read it as rehearsal evidence.'],
    csvColumns: ['Kolonat e fletës CSV', 'Колони во CSV листот', 'CSV sheet columns'],
    rowRule: ['Numri shënon pozicionin e të dhënave, pa rreshtin e titujve.', 'Бројот ја означува позицијата на податокот, без заглавието.', 'The number is the data-row position, excluding the header.'],
    corrected: ['Ngarko fletën e korrigjuar', 'Прикачи го поправениот лист', 'Upload the corrected sheet'],
    replay: ['Ngarko sërish të njëjtën fletë', 'Повторно прикачи го истиот лист', 'Upload the same sheet again'],
    correction: ['Korrigjimi bëhet në fletë. Për provën, ngarkoni kopjen me pesë emaile të korrigjuara.', 'Поправката се прави во листот. За пробата, прикачете го примерокот со пет поправени адреси.', 'Make corrections in the sheet. In this simulation, load the revision with five corrected email addresses.'],
    noWrite: ['E simuluar · E njëjta fletë. Nuk u krijua rishikim dhe nuk u regjistrua anëtarësi.', 'Симулирано · Истиот лист. Не е создадена ревизија и не е запишано членство.', 'Simulated · Same sheet. No new revision or membership was recorded.'],
    fixes: ['Pesë emaile u korrigjuan nga rishikimi 1', 'Пет адреси се поправени во однос на ревизија 1', 'Five email addresses corrected since revision 1'],
    previousValue: ['Vlera e mëparshme', 'Претходна вредност', 'Previous value'],
    newValue: ['Vlera e re', 'Нова вредност', 'New value'],
    noRowsChanged: ['0 rreshta të shtuar · 0 të hequr nga fleta e ngarkuar.', '0 додадени редови · 0 отстранети од прикачениот лист.', '0 added rows · 0 removed from the uploaded sheet.'],
    missing: ['Mungon adresa', 'Недостига адреса', 'Missing address'],
    email: ['Email i pavlefshëm ose që mungon', 'Неважечка или празна е-пошта', 'Invalid or missing email'],
    past: ['Afati i paguar ka kaluar', 'Платениот рок е поминат', 'Paid-through date has passed'],
    repeat: ['Përsëritje brenda fletës', 'Повторување во листот', 'Repeat within the sheet'],
    active: ['Ka tashmë anëtarësi aktive', 'Веќе има активно членство', 'Already has an active membership'],
    cross: ['I njëjti person në dy burime', 'Истото лице во два извора', 'Same person in two sources'],
    unresolvedCross: ['Pa zgjedhje të paracaktuar. Administratori vendos për provën dhe shënon arsyen.', 'Нема почетен избор. Администраторот одлучува за пробата и ја внесува причината.', 'No option is preselected. The administrator makes a rehearsal decision and records the reason.'],
    excludedRow: ['Konfirmo përjashtimin', 'Потврди го исклучувањето', 'Confirm exclusion'],
    confirmRows: ['Konfirmo këta rreshta', 'Потврди ги овие редови', 'Confirm these rows'],
    resolved: ['Përjashtuar në provë', 'Исклучено во пробата', 'Excluded in the rehearsal'],
    decide: ['Ruaj vendimin e provës', 'Зачувај ја пробната одлука', 'Save the rehearsal decision'],
    choiceA: ['Për këtë provë, mbaj anëtarësinë individuale në Fletën 1. Fleta 2 mbetet për miratim veçmas.', 'За оваа проба, задржи го индивидуалното членство во Лист 1. Лист 2 останува за посебно одобрување.', 'For this rehearsal, keep the individual membership in Sheet 1. Sheet 2 still requires separate approval.'],
    choiceB: ['Për këtë provë, përjashto rreshtin nga Fleta 1. Fleta 2 mbetet për miratim veçmas.', 'За оваа проба, исклучи го редот од Лист 1. Лист 2 останува за посебно одобрување.', 'For this rehearsal, exclude the row from Sheet 1. Sheet 2 still requires separate approval.'],
    reason: ['Arsyeja e vendimit', 'Причина за одлуката', 'Reason for the decision'],
    row: ['Rreshti', 'Ред', 'Row'],
    name: ['Emri', 'Име', 'Name'],
    address: ['Adresa e emailit', 'Адреса за е-пошта', 'Email address'],
    date: ['E paguar deri më', 'Платено до', 'Paid through'],
    payment: ['Referenca e pagesës', 'Референца за плаќање', 'Payment proof reference'],
    state: ['Gjendja', 'Состојба', 'Status'],
    individual: ['Fleta 1 · burim individual', 'Лист 1 · индивидуален извор', 'Sheet 1 · individual source'],
    company: ['Fleta 2 · Kompania Test DOOEL', 'Лист 2 · Компанија Тест ДООЕЛ', 'Sheet 2 · Test Company DOOEL'],
    otherWaiting: ['Fleta 2 kërkon vendim më vete dhe nuk hyn në këtë miratim.', 'Лист 2 бара посебна одлука и не е опфатен со ова одобрување.', 'Sheet 2 needs a separate decision and is outside this approval.'],
    all: ['Të gjithë rreshtat', 'Сите редови', 'All rows'],
    changes: ['Të ndryshuar', 'Променети', 'Changed rows'],
    duplicates: ['Dublikatat', 'Дупликати', 'Duplicates'],
    back: ['Faqja e mëparshme', 'Претходна страница', 'Previous page'],
    forward: ['Faqja tjetër', 'Следна страница', 'Next page'],
    sample: ['Dhjetë rreshta për kontroll me fletën', 'Десет редови за споредба со листот', 'Ten rows to check against the sheet'],
    byMonth: ['Afatet e vlefshmërisë sipas muajit', 'Рокови на важност по месец', 'Paid-through dates by month'],
    check30: ['Përfundojnë brenda 30 ditësh nga kontrolli', 'Завршуваат во рок од 30 дена од проверката', 'Expire within 30 days of the check'],
    submit: ['Dërgo rishikimin 2 për miratim', 'Испрати ја ревизија 2 на одобрување', 'Submit revision 2 for approval'],
    waitsStaff: ['Punonjësi duhet të rishikojë fletën e korrigjuar dhe të konfirmojë pesë vendimet e përjashtimit.', 'Службеникот треба да го прегледа поправениот лист и да ги потврди петте одлуки за исклучување.', 'The worker must review the corrected sheet and confirm five exclusion decisions.'],
    submitted: ['Rishikimi 2 u dorëzua në provë. Dublikata mes burimeve i mbetet administratorit.', 'Ревизија 2 е пробно поднесена. За дупликатот меѓу изворите одлучува администраторот.', 'Revision 2 was submitted in the rehearsal. The administrator handles the cross-source duplicate.'],
    waitsAdmin: ['Administratori i entitetit merr vendimin për dublikatën dhe miraton rishikimin.', 'Администраторот на субјектот одлучува за дупликатот и ја одобрува ревизијата.', 'The entity administrator decides the duplicate and approves the revision.'],
    approvalTitle: ['Lista e saktë për miratim', 'Точен список за одобрување', 'Exact list for approval'],
    eligibleHash: ['Gjurmë SHA‑256 e rreshtave që miratohen', 'SHA‑256 отпечаток за одобрените редови', 'SHA‑256 fingerprint of the rows being approved'],
    typeCount: ['Shkruaj numrin e personave që do të ftohen', 'Внеси го бројот на лица што ќе бидат поканети', 'Type the number of people eligible for invitation'],
    wrongCount: ['Numri duhet të përputhet me totalin e listës së miratimit.', 'Бројот треба да се совпаѓа со вкупниот број за одобрување.', 'The number must match the approval list total.'],
    approve: ['Mirato rishikimin 2', 'Одобри ја ревизија 2', 'Approve revision 2'],
    approved: ['Miratimi u regjistrua në simulim. Regjistrimi i importit dhe vala e ftesave i mbeten pronarit.', 'Одобрувањето е запишано во симулацијата. Запишувањето на увозот и бранот покани остануваат кај сопственикот.', 'Approval was recorded in the simulation. The owner still needs to commit the import and start the invitation wave.'],
    waitHash: ['Përpara miratimit kontrolloni përmbledhjen dhe gjurmën e rreshtave.', 'Пред одобрување проверете го резимето и отпечатокот на редовите.', 'Check the summary and row fingerprint before approving.'],
    pending: ['Në pritje', 'Се чека', 'Pending'],
    error: ['Veprimi nuk u pranua. Kontrolloni rolin, rishikimin dhe të dhënat e formularit.', 'Дејството не е прифатено. Проверете ги улогата, ревизијата и податоците во формуларот.', 'The action was refused. Check the role, revision and form details.']
  };

  const serbian = {
    title: 'Pregled spiska za uvoz',
    simulation: 'Simulacija · WP‑09',
    revised: 'Revizija',
    checked: 'Datum provere',
    sourceHash: 'Otisak probne datoteke',
    hashing: 'Izračunavanje…',
    hashError: 'Otisak nije dostupan',
    eligible: 'Ispunjavaju uslove za pozivnicu',
    excluded: 'Izvan spiska za odobrenje',
    unresolved: 'Bez odluke',
    rows: 'Redovi',
    layout: 'Raspored pregleda',
    b: 'Prvo problematični redovi',
    recommended: 'Preporuka Fable-a, u probi',
    a: 'Redosled u tabeli',
    problems: 'Označeni redovi',
    totals: 'Ukupno',
    full: 'Ceo spisak',
    decision: 'Podnošenje i odobrenje',
    old: 'Otvori reviziju 1',
    reopen: 'Otvori reviziju 2',
    superseded: 'Revizija 1 je zamenjena. Možete je pročitati kao dokaz o probi.',
    csvColumns: 'Kolone u CSV datoteci',
    rowRule: 'Broj označava položaj reda sa podacima i ne računa red sa zaglavljem.',
    corrected: 'Učitaj ispravljenu datoteku',
    replay: 'Učitaj istu datoteku ponovo',
    correction: 'Ispravite podatke u datoteci. Za ovu probu učitajte reviziju sa pet ispravljenih adresa e-pošte.',
    noWrite: 'Simulacija · Ista datoteka. Nova revizija i novo članstvo nisu evidentirani.',
    fixes: 'Pet adresa e-pošte ispravljeno je od revizije 1',
    previousValue: 'Prethodna vrednost',
    newValue: 'Nova vrednost',
    noRowsChanged: '0 dodatih i 0 uklonjenih redova u učitanoj datoteci.',
    missing: 'Nedostaje adresa',
    email: 'Adresa e-pošte je nevažeća ili nedostaje',
    past: 'Plaćeni period je istekao',
    repeat: 'Ponovljen red u datoteci',
    active: 'Članstvo je već aktivno',
    cross: 'Isto lice u dva izvora',
    unresolvedCross: 'Nijedna opcija nije unapred izabrana. Administrator donosi odluku za probu i beleži razlog.',
    excludedRow: 'Potvrdi izostavljanje',
    confirmRows: 'Potvrdi ove redove',
    resolved: 'Izostavljeno u probi',
    decide: 'Sačuvaj probnu odluku',
    choiceA: 'Za ovu probu zadrži individualno članstvo na Spisku 1. Spisak 2 zahteva zasebno odobrenje.',
    choiceB: 'Za ovu probu izostavi red sa Spiska 1. Spisak 2 zahteva zasebno odobrenje.',
    reason: 'Razlog za odluku',
    row: 'Red',
    name: 'Ime',
    address: 'Adresa e-pošte',
    date: 'Plaćeno do',
    payment: 'Referenca dokaza o uplati',
    state: 'Status',
    individual: 'Spisak 1 · individualni izvor',
    company: 'Spisak 2 · Kompania Test DOOEL',
    otherWaiting: 'Spisak 2 zahteva odvojenu odluku i ovo odobrenje ga ne obuhvata.',
    all: 'Svi redovi',
    changes: 'Izmenjeni redovi',
    duplicates: 'Duplikati',
    back: 'Prethodna stranica',
    forward: 'Sledeća stranica',
    sample: 'Deset redova za poređenje sa datotekom',
    byMonth: 'Datumi do kojih je članstvo plaćeno, po mesecima',
    check30: 'Ističu u roku od 30 dana od provere',
    submit: 'Podnesi reviziju 2 na odobrenje',
    waitsStaff: 'Zaposleni treba da pregleda ispravljenu datoteku i potvrdi pet odluka o izostavljanju.',
    submitted: 'Revizija 2 je podneta u probi. Administrator odlučuje o duplikatu između izvora.',
    waitsAdmin: 'Administrator pravnog lica odlučuje o duplikatu i odobrava reviziju.',
    approvalTitle: 'Tačan spisak za odobrenje',
    eligibleHash: 'SHA‑256 otisak redova koji se odobravaju',
    typeCount: 'Unesite broj osoba koje ispunjavaju uslove za pozivnicu',
    wrongCount: 'Broj mora da se podudara sa ukupnim brojem na spisku za odobrenje.',
    approve: 'Odobri reviziju 2',
    approved: 'Odobrenje je evidentirano u probi. Vlasnik treba da evidentira uvoz i pokrene talas pozivnica.',
    waitHash: 'Pre odobrenja proverite sažetak i otisak redova.',
    pending: 'Na čekanju',
    error: 'Radnja je odbijena. Proverite ulogu, reviziju i podatke u obrascu.',
  };

  const order = ['problems', 'totals', 'full', 'decision'];
  const filters = ['all', 'problems', 'duplicates', 'changes', 'excluded'];
  const languageIndex = { sq: 0, mk: 1, en: 2 };
  const opts = new URLSearchParams(location.search);
  const ui = { layout: opts.get('layout') === 'a' ? 'a' : 'b', step: 'problems',
    filter: 'all', page: 1, older: opts.get('rev') === '1', typedCount: '', notice: '', activeRole: '', draft: null };
  const digests = {};
  const size = 50;
  let refresh = null;

  function escape(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
  }

  const language = () => document.documentElement.lang.split('-')[0];
  function t(key) {
    const locale = language();
    return locale === 'sr' ? serbian[key] : words[key][languageIndex[locale] ?? 2];
  }
  function number(value) { return window.RadhaFormat.number(value, language()); }
  function fact(key, value, wide = false) {
    return '<div' + (wide ? ' class="import-wide"' : '') + '><dt>' + t(key) + '</dt><dd>' + escape(value) + '</dd></div>';
  }
  function action(key, label, disabled = false) {
    return '<button type="button" class="btn' + (key === 'corrected' || key === 'submit' ? ' btn-pri' : '') + '" data-review-action="' + key + '"' +
      (disabled ? ' disabled' : '') + '>' + t(label) + '</button>';
  }

  function rowLine(item, review, rev) {
    const state = sheet.outcome(item, review, rev);
    return '<tr><th scope="row">' + item.row + '</th><td>' + escape(item.name) + '</td><td>' +
      (item.email ? escape(item.email) : t('missing')) + '</td><td>' + item.date + '</td><td>' + escape(item.payment) +
      '</td><td>' + (item.status === 'clean' ? t('eligible') : t(item.status) + ' · ' + t(state)) + '</td></tr>';
  }
  function table(items, review, rev, heading) {
    return '<div class="import-table-wrap" tabindex="0" role="region" aria-label="' + t(heading) + '"><table class="import-table">' +
      '<thead><tr>' + ['row', 'name', 'address', 'date', 'payment', 'state'].map(key => '<th scope="col">' + t(key) + '</th>').join('') +
      '</tr></thead><tbody>' + items.map(item => rowLine(item, review, rev)).join('') + '</tbody></table></div>';
  }
  function reviewStats(review, rev) {
    const counts = sheet.counts(review, rev);
    return '<dl id="fable-review-counts" class="import-facts import-review-counts" data-rev="' + rev +
      '" data-eligible="' + counts.eligible + '" data-excluded="' + counts.excluded + '" data-unresolved="' + counts.unresolved + '">' +
      fact('eligible', number(counts.eligible)) + fact('excluded', number(counts.excluded)) +
      fact('unresolved', number(counts.unresolved)) + fact('rows', number(sheet.sheets[rev].length)) + '</dl>';
  }
  function choices(key, selected, entries) {
    return '<div class="import-actions">' + entries.map(entry => '<button type="button" class="btn btn-s" data-review-' + key + '="' + entry +
      '" aria-pressed="' + (entry === selected) + '">' + t(entry) + '</button>').join('') + '</div>';
  }
  function focusStep() { document.getElementById('fable-review-step')?.focus(); }

  function changes() {
    const previous = sheet.sheets[1];
    const corrected = sheet.sheets[2];
    return '<section class="import-review-block"><h3>' + t('fixes') + '</h3><p>' + t('noRowsChanged') + '</p>' +
      '<dl class="import-review-diff">' + sheet.fixed.map(row => '<div><dt>' + t('row') + ' ' + row + '</dt><dd>' +
        '<span><b>' + t('previousValue') + '</b><br>' + escape(previous[row - 1].email) + '</span><span><b>' +
        t('newValue') + '</b><br>' + escape(corrected[row - 1].email) + '</span></dd></div>').join('') + '</dl></section>';
  }
  function duplicate(review, role, rev, approved) {
    const pair = sheet.cross;
    const cards = [
      ['individual', sheet.list, pair.row, pair.email, pair.date],
      ['company', sheet.otherList, pair.other, pair.otherEmail, pair.otherDate]
    ].map(([key, list, row, email, date]) => '<article class="import-review-pair"><h4>' + t(key) + '</h4><p><b>' +
      escape(list) + ' · ' + t('row') + ' ' + row + '</b></p><p>' + escape(pair.name) + '</p><p>' +
      escape(email[0]) + '<mark>' + escape(email[1]) + '</mark>' + escape(email[2]) + '</p><p>' + t('date') + ' ' + date + '</p></article>');
    const draft = ui.draft || review.duplicate;
    const form = rev === 2 && role === 'admin' && review.submitted && !approved
      ? '<form id="fable-duplicate" class="import-review-form"><fieldset><legend>' + t('unresolvedCross') + '</legend>' +
        ['individual', 'other'].map((choice, index) => '<label class="choice"><input type="radio" name="choice" value="' + choice +
          '"' + (draft?.choice === choice ? ' checked' : '') + ' required><span>' + t(index ? 'choiceB' : 'choiceA') + '</span></label>').join('') +
        '</fieldset><label for="fable-duplicate-reason">' + t('reason') + '</label>' +
        '<textarea id="fable-duplicate-reason" name="reason" maxlength="240" required>' + escape(draft?.reason || '') +
        '</textarea><button class="btn btn-pri" type="submit">' + t('decide') + '</button></form>' : '<p>' + t('unresolvedCross') + '</p>';
    const result = rev === 2 && review.duplicate ? '<p id="fable-duplicate-record" data-choice="' + review.duplicate.choice +
      '"><b>' + t(review.duplicate.choice === 'individual' ? 'choiceA' : 'choiceB') + '</b> ' +
      t('reason') + ' · ' + escape(review.duplicate.reason) + '</p>' : '';
    return '<section class="import-review-block" id="fable-duplicate-panel"><h3>' + t('cross') + '</h3><div class="import-review-pairs">' +
      cards.join('') + '</div><p>' + t('otherWaiting') + '</p>' + result + form + '</section>';
  }
  function resolution(key, review, role, rev) {
    if (rev !== 2) return '';
    if (review.resolutions.includes(key)) return '<span class="import-resolved" data-review-resolved="' + key +
      '" tabindex="-1">' + t('resolved') + '</span>';
    if (role !== 'staff' || review.submitted) return '';
    return '<button class="btn btn-s" type="button" data-review-resolution="' + key + '">' +
      t(key.startsWith('email-') ? 'excludedRow' : 'confirmRows') + '</button>';
  }
  function issueGroups(review, role, rev) {
    return ['email', 'past', 'repeat', 'active'].map(kind => {
      const rows = sheet.sheets[rev].filter(item => item.status === kind);
      return '<section class="import-review-block" data-review-kind="' + kind + '"><h3>' + t(kind) + ' · ' + rows.length +
        '</h3><ul class="import-issues">' + rows.map(item => '<li><span><b>' + t('row') + ' ' + item.row + '</b> · ' +
          (kind === 'email' ? (item.email ? escape(item.email) : t('missing')) :
            kind === 'repeat' ? t('row') + ' ' + item.of : item.date) + '</span>' +
          (kind === 'email' ? resolution('email-' + item.row, review, role, rev) : '') + '</li>').join('') + '</ul>' +
        (kind === 'email' ? '' : resolution(kind, review, role, rev)) + '</section>';
    }).join('');
  }
  function staffActions(review, role, rev) {
    if (role !== 'staff' || rev !== review.revision || review.submitted) return '';
    if (rev === 1) return '<p>' + t('correction') + '</p>' + action('corrected', 'corrected');
    return action('corrected', 'replay');
  }
  function full(review, rev) {
    const rows = sheet.sheets[rev].filter(item => {
      if (ui.filter === 'problems') return item.status !== 'clean';
      if (ui.filter === 'duplicates') return ['repeat', 'cross'].includes(item.status);
      if (ui.filter === 'changes') return rev === 2 && sheet.fixed.includes(item.row);
      if (ui.filter === 'excluded') return sheet.outcome(item, review, rev) === 'excluded';
      return true;
    });
    const pages = Math.max(1, Math.ceil(rows.length / size));
    const page = Math.min(ui.page, pages);
    return '<p>' + t('rowRule') + '</p><details class="import-csv-layout"><summary>' + t('csvColumns') +
      '</summary><code>' + sheet.columns.join(', ') + '</code></details>' + choices('filter', ui.filter, filters) + '<p role="status">' + number(rows.length) + ' ' + t('rows') +
      ' · ' + page + ' / ' + pages + '</p>' + table(rows.slice((page - 1) * size, page * size), review, rev, 'full') +
      '<div class="import-actions">' + action('back', 'back', page <= 1) + action('forward', 'forward', page >= pages) + '</div>';
  }
  function totals(review, rev) {
    const rows = sheet.sheets[rev].filter(item => sheet.outcome(item, review, rev) === 'eligible');
    const monthTotals = new Map();
    rows.forEach(item => {
      const month = item.date.slice(0, 7);
      monthTotals.set(month, (monthTotals.get(month) || 0) + 1);
    });
    const months = [...monthTotals].sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) =>
      '<li>' + month + ' · ' + number(count) + '</li>').join('');
    const until = new Date(Date.parse(sheet.checked) + 30 * 86400000).toISOString().slice(0, 10);
    const expiring = rows.filter(item => item.date >= sheet.checked && item.date <= until).length;
    const samples = Array.from({ length: 10 }, (_, i) => rows[Math.floor(i * rows.length / 10)]);
    return '<section class="import-review-block"><h3>' + t('individual') + ' · ' + number(sheet.sheets[rev].length) +
      '</h3><p>' + t('company') + ' · ' + number(sheet.companyRows.length) + '</p><p>' + t('otherWaiting') +
      '</p></section><section class="import-review-block"><h3>' + t('byMonth') + '</h3><p>' + t('check30') +
      ' · <b>' + number(expiring) + '</b></p><ul class="import-review-months">' + months + '</ul></section>' +
      '<section class="import-review-block"><h3>' + t('sample') + '</h3>' + table(samples, review, rev, 'sample') + '</section>';
  }
  function approval(review, rev, role, approved) {
    if (rev === 1) return '<p>' + t('waitsStaff') + '</p>';
    if (!review.submitted) {
      return '<p>' + t('waitsStaff') + '</p>' + (role === 'staff' ? action('submit', 'submit', !sheet.ready(review)) : '');
    }
    if (approved) return '<p id="fable-approval-receipt" data-fingerprint="' + escape(approved.fingerprint) + '">' + t('approved') + '</p>';
    if (role !== 'admin' || !review.duplicate) return '<p>' + t('submitted') + '</p><p>' + t('waitsAdmin') + '</p>';
    const count = sheet.counts(review, rev).eligible;
    const check = ui.typedCount.trim() === String(count);
    return '<h3>' + t('approvalTitle') + '</h3><dl class="import-facts">' +
      fact('individual', sheet.list) + fact('revised', rev) + fact('eligible', number(count)) +
      fact('eligibleHash', review.duplicate.fingerprint, true) + '</dl><p>' + t('otherWaiting') + '</p>' +
      '<p>' + t('reason') + ' · ' + escape(review.duplicate.reason) + '</p><p>' + t('waitHash') + '</p>' +
      '<form id="fable-approve" class="import-review-form" data-expected="' + count + '" data-fingerprint="' + escape(review.duplicate.fingerprint) + '"><label for="fable-approval-count">' +
      t('typeCount') + '</label><input class="input" id="fable-approval-count" name="count" type="text" inputmode="numeric" pattern="[0-9]+" ' +
      'value="' + escape(ui.typedCount) + '" aria-describedby="fable-count-rule" required><p id="fable-count-rule">' + t('wrongCount') +
      '</p><button class="btn btn-pri" data-import-action="stage" type="submit"' + (check ? '' : ' disabled') + '>' + t('approve') +
      ' · ' + number(count) + '</button></form>';
  }

  function draw(role, snapshot) {
    const review = office.review();
    const rev = ui.older ? 1 : review.revision;
    if (ui.activeRole && ui.activeRole !== role && role === 'admin' && review.submitted && !review.duplicate) {
      ui.step = ui.layout === 'a' ? 'full' : 'problems';
    }
    ui.activeRole = role;
    if (ui.layout === 'a' && ui.step === 'problems') ui.step = 'full';
    const old = rev < review.revision;
    const heading = '<h3 id="fable-review-step" tabindex="-1">' + t(ui.step) + '</h3>';
    const screen = old
      ? '<p>' + t('superseded') + '</p>' + full(review, rev)
      : (ui.step === 'full' ? full(review, rev) + (ui.layout === 'a' ? duplicate(review, role, rev, snapshot.approved) +
          issueGroups(review, role, rev) : '')
        : ui.step === 'totals' ? totals(review, rev)
        : ui.step === 'decision' ? approval(review, rev, role, snapshot.approved)
        : duplicate(review, role, rev, snapshot.approved) + (rev === 2 ? changes() : '') + issueGroups(review, role, rev));
    return '<section class="card import-panel" id="fable-import-review" aria-labelledby="fable-review-title"><p>' + t('simulation') +
      '</p><h2 id="fable-review-title">' + t('title') + '</h2><p><b>' + sheet.list + ' · ' + t('revised') + ' ' + rev +
      '</b> · ' + t('checked') + ' ' + sheet.checked + '</p><p class="import-digest" data-review-source-hash="' + rev + '">' +
      t('sourceHash') + ' · ' + escape(digests[rev] || t('hashing')) + '</p>' + reviewStats(review, rev) +
      '<p><b>' + t('layout') + '</b> · ' + t('b') + ' (' + t('recommended') + ')</p>' + choices('layout', ui.layout, ['b', 'a']) +
      (review.revision === 2 ? action(old ? 'current' : 'old', old ? 'reopen' : 'old') : '') +
      (!old ? choices('view', ui.step, ui.layout === 'a' ? order.slice(1) : order) : '') +
      (ui.notice ? '<p id="fable-review-notice" role="status" tabindex="-1">' + t(ui.notice) + '</p>' : '') +
      (old ? '' : staffActions(review, role, rev)) + heading + screen + '</section>';
  }

  function bind(content, context) {
    refresh = context.render;

    async function apply(operation, nextStep, notice, focusSelector) {
      context.showError(null);
      try {
        await operation();
        ui.notice = notice || '';
        ui.typedCount = '';
        if (nextStep) ui.step = nextStep;
        refresh();
        const focusTarget = focusSelector && content.querySelector(focusSelector);
        if (focusTarget) focusTarget.focus();
        else if (notice) document.getElementById('fable-review-notice')?.focus();
        else focusStep();
      } catch (_) {
        context.showError(t('error'));
      }
    }

    content.addEventListener('input', event => {
      if (event.target.form?.id === 'fable-duplicate') {
        const values = new FormData(event.target.form);
        ui.draft = { choice: values.get('choice'), reason: values.get('reason') };
      }
      if (event.target.id !== 'fable-approval-count') return;
      ui.typedCount = event.target.value;
      const form = event.target.form;
      form.querySelector('button').disabled = ui.typedCount.trim() !== form.dataset.expected;
    });
    content.addEventListener('submit', async event => {
      const form = event.target;
      if (!['fable-duplicate', 'fable-approve'].includes(form.id)) return;
      event.preventDefault();
      const role = context.readRole();
      const values = new FormData(form);
      const button = form.querySelector('button');
      if (button.disabled || !form.reportValidity()) return;
      button.disabled = true;
      if (form.id === 'fable-duplicate') {
        ui.draft = null;
        await apply(() => office.decideDuplicate(role, values.get('choice'), values.get('reason')));
      } else {
        await apply(() => office.stageApproved(role, 2, values.get('count'), form.dataset.fingerprint));
        document.getElementById('import-turn-title')?.focus();
      }
      if (button.isConnected) button.disabled = false;
    });
    content.addEventListener('click', async event => {
      const trigger = event.target.closest('[data-review-view], [data-review-layout], [data-review-filter], [data-review-action], [data-review-resolution]');
      if (!trigger || trigger.disabled) return;
      const data = trigger.dataset;
      const role = context.readRole();
      if (data.reviewResolution || ['corrected', 'submit'].includes(data.reviewAction)) {
        trigger.disabled = true;
        if (data.reviewResolution) await apply(() => office.resolveIssue(role, data.reviewResolution), null, null,
          '[data-review-resolved="' + data.reviewResolution + '"]');
        if (data.reviewAction === 'corrected') {
          const repeated = office.review().revision === 2;
          await apply(() => office.uploadCorrected(role), 'problems', repeated ? 'noWrite' : '');
        }
        if (data.reviewAction === 'submit') await apply(() => office.submitReview(role), 'decision');
        if (trigger.isConnected) trigger.disabled = false;
        return;
      }
      if (data.reviewView) ui.step = data.reviewView;
      if (data.reviewLayout) {
        ui.layout = data.reviewLayout;
        ui.step = ui.layout === 'a' ? 'full' : 'problems';
      }
      if (data.reviewFilter) {
        ui.filter = data.reviewFilter;
        ui.page = 1;
      }
      if (data.reviewAction === 'back') ui.page--;
      if (data.reviewAction === 'forward') ui.page++;
      if (data.reviewAction === 'old') { ui.older = true; ui.page = 1; ui.filter = 'all'; }
      if (data.reviewAction === 'current') { ui.older = false; ui.step = ui.layout === 'a' ? 'full' : 'problems'; }
      refresh();
      focusStep();
    });

    for (const rev of [1, 2]) {
      sheet.fingerprint(sheet.sheets[rev], rev, 'source').then(value => {
        digests[rev] = value;
        const target = content.querySelector('[data-review-source-hash="' + rev + '"]');
        if (target) target.textContent = t('sourceHash') + ' · ' + value;
      }).catch(() => {
        digests[rev] = t('hashError');
        const target = content.querySelector('[data-review-source-hash="' + rev + '"]');
        if (target) target.textContent = t('hashError');
      });
    }
  }

  window.RadhaImportReview = Object.freeze({ draw, bind });
})();
