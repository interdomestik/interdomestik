/* Public Green Card projections: each role renders only the data provided for that surface. */
(function () {
  'use strict';

  const sourceRef = 'CLM-MK-2026-000142';
  const serviceRef = 'CLM-MK-2026-000164';
  const countries = {
    MK: ['Maqedonia e Veriut', 'Северна Македонија', 'North Macedonia', "Severna Makedonija"],
    AL: ['Shqipëria', 'Албанија', 'Albania', "Albanija"],
    XK: ['Kosova', 'Косово', 'Kosovo', "Kosovo"],
    DE: ['Gjermania', 'Германија', 'Germany', "Nemačka"],
    CH: ['Zvicra', 'Швајцарија', 'Switzerland', "Švajcarska"],
    RS: ['Serbia', 'Србија', 'Serbia', "Srbija"],
    BG: ['Bullgaria', 'Бугарија', 'Bulgaria', "Bugarska"],
    GR: ['Greqia', 'Грција', 'Greece', "Grčka"],
    ME: ['Mali i Zi', 'Црна Гора', 'Montenegro', "Crna Gora"],
    TR: ['Turqia', 'Турција', 'Türkiye', "Turska"],
  };
  const copy = {
    denial: ['Kjo dosje nuk është e disponueshme për profilin tuaj.', 'Овој предмет не е достапен за вашиот профил.', 'This case is unavailable to your profile.', "Ovaj predmet nije dostupan vašem profilu."],
    agentTitle: ['Referoni një rast Green Card', 'Упатете предмет за Зелена карта', 'Refer a Green Card case', "Uputite predmet Zelene karte"],
    memberTitle: ['Dosja juaj Green Card', 'Вашиот предмет за Зелена карта', 'Your Green Card case', "Vaš predmet Zelene karte"],
    member: ['Anëtarja', 'Членка', 'Member', "Član"],
    membership: ['Anëtarësi aktive', 'Активно членство', 'Active membership', "Aktivno članstvo"],
    membershipNumber: ['Fundi i numrit të anëtarësisë', 'Последните знаци од бројот на членство', 'Membership number ending', "Završetak broja članstva"],
    validUntil: ['Vlen deri më', 'Важи до', 'Valid until', "Važi do"],
    sourceCase: ['Dosja burimore', 'Изворен предмет', 'Source case', "Izvorni predmet"],
    eligibilityDetails: ['Vlefshmëria e anëtarësisë', 'Важност на членството', 'Membership validity', "Važenje članstva"],
    startReferral: ['Plotësoni të dhënat e aksidentit', 'Внесете податоци за незгодата', 'Enter accident details', "Unesite podatke o nezgodi"],
    referralScope: ['Të dhënat e aksidentit', 'Податоци за незгодата', 'Accident details', "Podaci o nezgodi"],
    date: ['Data e aksidentit', 'Датум на незгодата', 'Accident date', "Datum nezgode"],
    dateDay: ['Dita', 'Ден', 'Day', "Dan"],
    dateMonth: ['Muaji', 'Месец', 'Month', "Mesec"],
    dateYear: ['Viti', 'Година', 'Year', "Godina"],
    dateExample: ['Për shembull, 28 / 11 / 2026.', 'На пример, 28 / 11 / 2026.', 'For example, 28 / 11 / 2026.', "Na primer, 28 / 11 / 2026."],
    dateIncomplete: ['Shënoni ditën, muajin dhe vitin me katër shifra.', 'Внесете ден, месец и година со четири цифри.', 'Enter the day, month and four-digit year.', "Unesite dan, mesec i četvorocifrenu godinu."],
    dateInvalid: ['Kontrolloni ditën, muajin dhe vitin. Kjo datë nuk ekziston.', 'Проверете ги денот, месецот и годината. Овој датум не постои.', 'Check the day, month and year. This date does not exist.', "Proverite dan, mesec i godinu. Ovaj datum ne postoji."],
    country: ['Shteti ku ndodhi aksidenti', 'Држава каде што се случи незгодата', 'Country where the accident happened', "Država u kojoj se dogodila nezgoda"],
    vehicleCountry: ['Shteti i targave të veturës tjetër', 'Држава на регистарските таблички на другото возило', 'Country of the other vehicle’s registration', "Država registracije drugog vozila"],
    pickCountry: ['Zgjidhni shtetin', 'Изберете држава', 'Choose a country', "Izaberite državu"],
    summary: ['Përshkrim i shkurtër i ngjarjes', 'Краток опис на настанот', 'Short description of what happened', "Kratak opis događaja"],
    injury: ['Ka lëndime të raportuara.', 'Има пријавени повреди.', 'Injuries were reported.', "Prijavljene su povrede."],
    injuryScope: ['Ky referim provues mbulon dëmin material. Për rast me lëndime, flisni me zyrën.', 'Ова пробно упатување опфаќа материјална штета. За случај со повреди, разговарајте со канцеларијата.', 'This trial referral covers property damage. For a case involving injuries, speak to the office.', "Ovo probno upućivanje obuhvata materijalnu štetu. Za predmet sa povredama obratite se kancelariji."],
    refer: ['Refero te zyra', 'Упатете до канцеларијата', 'Refer to the office', "Uputite kancelariji"],
    referred: ['Referimi u ruajt për zyrën', 'Упатувањето е зачувано за канцеларијата', 'The referral was saved for the office', "Upućivanje je sačuvano za kancelariju"],
    referredDetail: ['Zyra e shqyrton referimin dhe përcakton hapin e radhës.', 'Канцеларијата го разгледува упатувањето и го определува следниот чекор.', 'The office reviews the referral and decides the next step.', "Kancelarija razmatra predmet i određuje sledeći korak."],
    directCheck: ['Provo qasjen direkte te dosja e zyrës', 'Проверете директен пристап до предметот во канцеларијата', 'Check direct access to the office case', "Proverite direktan pristup predmetu u kancelariji"],
    stage: ['Gjendja e dosjes', 'Состојба на предметот', 'Case status', "Stanje predmeta"],
    unsubmitted: ['Referimi ende nuk është paraqitur në zyrë.', 'Упатувањето сè уште не е поднесено во канцеларијата.', 'The referral has not yet been submitted to the office.', "Predmet još nije upućen kancelariji."],
    awaitingOffice: ['Pret shqyrtimin e zyrës', 'Се чека преглед од канцеларијата', 'Awaiting office review', "Čeka se pregled kancelarije"],
    reviewing: ['Dosja është në shqyrtim', 'Предметот се разгледува', 'The case is under review', "Predmet je u razmatranju"],
    memberTurn: ['Radha juaj', 'Ваш ред', 'Your turn', "Vaš red"],
    needsDocument: ['Na duhet një dokument për dosjen', 'Ни треба документ за предметот', 'We need a document for the case', "Potreban nam je dokument za predmet"],
    requestDue: ['Data e kërkuar nga zyra', 'Датум побаран од канцеларијата', 'Date requested by the office', "Rok koji je odredila kancelarija"],
    report: ['Procesverbali i policisë', 'Полициски записник', 'Police report', "Policijski zapisnik"],
    card: ['Kopja e Kartonit të Gjelbër të veturës tjetër', 'Копија од Зелената карта на другото возило', 'Copy of the other vehicle’s Green Card', "Kopija Zelene karte drugog vozila"],
    document: ['Dokumenti sintetik', 'Синтетички документ', 'Synthetic document', "Sintetički dokument"],
    pickDocument: ['Zgjidhni dokumentin', 'Изберете документ', 'Choose a document', "Izaberite dokument"],
    attach: ['Shto dokumentin e provës', 'Додајте го пробниот документ', 'Attach the test document', "Priložite probni dokument"],
    documentHint: ['Zgjidhni një dokument nga shembujt e provës.', 'Изберете документ од примерите за пробата.', 'Choose one of the test documents.', "Izaberite jedan od probnih dokumenata."],
    documents: ['Dokumentet në dosjen tuaj', 'Документи во вашиот предмет', 'Documents in your case', "Dokumenti u vašem predmetu"],
    noDocuments: ['Ende nuk është ruajtur dokument në këtë dosje.', 'Во овој предмет сè уште нема зачуван документ.', 'No document has been saved to this case yet.', "U ovom predmetu još nema sačuvanih dokumenata."],
    received: ['I marrë nga zyra', 'Примено во канцеларијата', 'Received by the office', "Kancelarija je primila dokument"],
    receipt: ['E morëm dokumentin tuaj. Zakonisht ju shkruajmë deri në fund të ditës së ardhshme të punës për t’ju treguar si po ecën kontrolli.', 'Го примивме вашиот документ. Обично ви пишуваме до крајот на следниот работен ден за да ви кажеме како напредува проверката.', 'We received your document. We usually write by the end of the next working day to tell you how the review is going.', "Primili smo vaš dokument. Obično vam se javljamo do kraja narednog radnog dana da vam kažemo kako napreduje pregled."],
    external: ['Pret përgjigjen e palës tjetër', 'Се чека одговор од другата страна', 'Awaiting a reply from the other party', "Čeka se odgovor druge strane"],
    externalReply: ['Zyra po shqyrton përgjigjen e palës tjetër.', 'Канцеларијата го разгледува одговорот на другата страна.', 'The office is reviewing the other party’s reply.', "Kancelarija razmatra odgovor druge strane."],
    preparing: ['Zyra po përgatit hapin e radhës.', 'Канцеларијата го подготвува следниот чекор.', 'The office is preparing the next step.', "Kancelarija priprema sledeći korak."],
    messages: ['Mesazhet me Ekipin e rastit', 'Пораки со тимот за предметот', 'Messages with the case team', "Poruke sa timom za predmet"],
    noMessages: ['Ende nuk ka mesazhe në këtë dosje.', 'Сè уште нема пораки во овој предмет.', 'There are no messages in this case yet.', "U ovom predmetu još nema poruka."],
    office: ['Ekipi i rastit', 'Тимот за предметот', 'Case team', "Tim za predmet"],
    you: ['Ju', 'Вие', 'You', "Vi"],
    message: ['Mesazhi juaj', 'Вашата порака', 'Your message', "Vaša poruka"],
    send: ['Dërgo mesazhin', 'Испратете ја пораката', 'Send message', "Pošaljite poruku"],
    final: ['Përfundimi i dosjes', 'Исход на предметот', 'Case outcome', "Ishod predmeta"],
    caseClosed: ['Dosja u mbyll', 'Предметот е затворен', 'Case closed', "Predmet je zatvoren"],
    discuss: ['Pyet Ekipin e rastit për hapat e mëtejshëm', 'Прашајте го тимот за предметот за следните чекори', 'Ask the case team about the next steps', "Pitajte tim za predmet o sledećim koracima"],
  };

  function labels(helper) {
    return (key) => helper.translate(...copy[key]);
  }

  function countryField(id, name, label, options, helper, t) {
    return '<div class="field"><label for="' + id + '">' + label + '</label><select class="input" id="' +
      id + '" name="' + name + '" required><option value="">' + t('pickCountry') + '</option>' +
      options.map(code => '<option value="' + code + '">' + helper.translate(...countries[code]) + '</option>').join('') + '</select></div>';
  }

  function textarea(id, name, label, maxLength) {
    return '<div class="field"><label for="' + id + '">' + label + '</label><textarea class="input" id="' +
      id + '" name="' + name + '" maxlength="' + maxLength + '" rows="4" required></textarea></div>';
  }

  function accidentDateFields(t) {
    const parts = [['day', 'Day', '1,2', 2], ['month', 'Month', '1,2', 2], ['year', 'Year', '4', 4]];
    return '<fieldset id="gc-accident-date" class="gc-accident-date"><legend>' + t('date') + '</legend>' +
      '<p class="hint" id="gc-accident-date-hint">' + t('dateExample') + '</p><div class="gc-date-parts">' +
      parts.map(([part, label, digits, limit]) =>
        '<div class="field"><label for="gc-accident-' + part + '">' + t('date' + label) + '</label>' +
        '<input class="input" id="gc-accident-' + part + '" name="accident' + label +
        '" data-gc-date-part type="text" inputmode="numeric" pattern="[0-9]{' + digits +
        '}" maxlength="' + limit + '" aria-describedby="gc-accident-date-hint" required></div>').join('') +
      '</div><p class="err" id="gc-accident-date-error" role="alert" hidden></p>' +
      '<input type="hidden" name="accidentDate"></fieldset>';
  }

  function showDateError(form, field, key) {
    const error = form.querySelector('#gc-accident-date-error');
    const locale = { sq: 0, mk: 1, en: 2, 'sr-Latn': 3 }[document.documentElement.lang] ?? 0;
    error.textContent = copy[key][locale];
    error.hidden = false;
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', 'gc-accident-date-hint gc-accident-date-error');
    field.focus();
  }

  document.addEventListener('invalid', event => {
    const field = event.target;
    const form = field.form;
    if (form?.id !== 'gc-referral-form') return;
    const firstInvalid = [...form.querySelectorAll('[data-gc-date-part]')]
      .find(control => !control.validity.valid);
    if (!firstInvalid) return;
    event.preventDefault();
    if (firstInvalid === field) showDateError(form, field, 'dateIncomplete');
  }, true);

  document.addEventListener('input', event => {
    const field = event.target;
    if (!field.matches('#gc-referral-form [data-gc-date-part]')) return;
    field.form.querySelector('#gc-accident-date-error').hidden = true;
    for (const control of field.form.querySelectorAll('[data-gc-date-part][aria-invalid]')) {
      control.removeAttribute('aria-invalid');
      control.setAttribute('aria-describedby', 'gc-accident-date-hint');
    }
  });

  document.addEventListener('submit', event => {
    const form = event.target;
    if (!form.matches('#gc-referral-form')) return;
    const { accidentDay: day, accidentMonth: month, accidentYear: year, accidentDate } = form.elements;
    const iso = [year.value, month.value.padStart(2, '0'), day.value.padStart(2, '0')].join('-');
    const parsed = new Date(iso + 'T00:00:00Z');
    if (Number(year.value) > 0 && Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === iso) {
      accidentDate.value = iso;
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const field = Number(year.value) < 1 ? year : Number(month.value) < 1 || Number(month.value) > 12 ? month : day;
    showDateError(form, field, 'dateInvalid');
  }, true);

  function submit(label) {
    return '<button class="btn btn-pri btn-l" type="submit">' + label + '</button>';
  }

  function title(label) {
    return '<h1 class="page" tabindex="-1">' + label + '</h1>';
  }

  function reference(ref, helper) {
    return '<p class="muted num" data-gc-public-ref>' + helper.esc(ref) + '</p>';
  }

  function agentView(ref, state, helper, t) {
    const member = state.member;
    const ending = member.number ? helper.esc(member.number.slice(-4)) : '';
    const alreadyReferred = state.intake;
    const details = member.validUntil ? '<details id="gc-agent-details" class="gc-secondary-details">' +
      '<summary>' + t('eligibilityDetails') + '</summary><p>' + t('validUntil') + ' · ' +
      helper.date(member.validUntil) + '</p></details>' : '';
    const identity = '<section class="gc-agent-identity" data-gc-agent-scope aria-label="' + t('member') + '">' +
      '<div class="gc-agent-person"><strong>' + helper.esc(member.name) + '</strong>' +
      (ending ? '<span class="gc-agent-ending"><span class="vh">' + t('membershipNumber') + ' </span>' +
        '<span aria-hidden="true">•••• </span><span class="num" data-gc-membership-ending>' + ending + '</span></span>' : '') +
      '<span class="gc-agent-active">' + t('membership') + '</span></div>' +
      '<div class="gc-agent-origin"><p><span>' + t('sourceCase') + '</span> <strong class="num" data-gc-public-ref>' +
      helper.esc(ref) + '</strong></p>' + details + helper.badge('WP-16') + '</div></section>';
    const content = alreadyReferred
      ? '<section class="card flow gc-primary-task" data-gc-agent-referral><h2>' + t('referred') + '</h2><p>' + t('referredDetail') + '</p>' +
        (alreadyReferred.accidentDate ? '<p data-gc-referral-date><strong>' + t('date') + '</strong> · ' +
          helper.date(alreadyReferred.accidentDate) + '</p>' : '') +
        (alreadyReferred.at ? '<p>' + helper.stamp(alreadyReferred.at) + '</p>' : '') + '</section>'
      : '<form class="card flow gc-primary-task" data-gc-action="refer" id="gc-referral-form" aria-labelledby="gc-referral-title">' +
        '<h2 id="gc-referral-title">' + t('referralScope') + '</h2>' + accidentDateFields(t) + '<div class="gc-form-grid">' +
        countryField('gc-accident-country', 'country', t('country'), ['MK'], helper, t) +
        countryField('gc-vehicle-country', 'vehicleCountry', t('vehicleCountry'),
          ['AL', 'XK', 'DE', 'CH', 'RS', 'BG', 'GR', 'ME', 'TR'], helper, t) + '</div>' +
        textarea('gc-referral-summary', 'summary', t('summary'), 700) +
        '<label class="choice"><input type="checkbox" name="injury" aria-describedby="gc-injury-scope"><span>' +
        t('injury') + '</span></label><p class="hint" id="gc-injury-scope">' + t('injuryScope') + '</p>' +
        submit(t('refer')) + '</form>';
    const start = alreadyReferred ? '' : '<div><a class="btn btn-pri" href="#gc-accident-day">' + t('startReferral') + '</a></div>';
    return '<div class="gc-agent-view flow">' + title(t('agentTitle')) + identity + start + content +
      '<p><a class="btn btn-s" id="gc-agent-denied-link" href="' + helper.esc(helper.href('agent', serviceRef)) + '">' +
      t('directCheck') + '</a></p></div>';
  }

  function knownDocument(value) {
    return value === 'report' || value === 'card';
  }

  function memberRequest(request, options, helper, t) {
    const reportMissing = options.includes('report');
    return '<section class="task flow gc-member-primary" data-party="member" data-gc-member-request aria-labelledby="gc-request-title">' +
      '<p class="task-who" data-gc-member-stage><span data-mark="member" aria-hidden="true"></span>' + t('memberTurn') + '</p>' +
      '<h2 id="gc-request-title">' + t(reportMissing ? 'report' : 'card') + '</h2>' +
      (reportMissing && request.text ? '<p dir="auto">' + helper.esc(request.text) + '</p>' : '') +
      (reportMissing && request.date ? '<p><strong>' + t('requestDue') + '</strong> · ' + helper.date(request.date) + '</p>' : '') +
      helper.badge('WP-11') +
      '<form class="flow" data-gc-action="attach" id="gc-member-attach"><div class="field">' +
      '<label for="gc-document-choice">' + t('document') + '</label><select class="input" name="document" id="gc-document-choice" required>' +
      '<option value="">' + t('pickDocument') + '</option>' + options.map(type =>
        '<option value="' + type + '">' + t(type) + '</option>').join('') + '</select></div>' +
      '<p class="hint">' + t('documentHint') + '</p>' + submit(t('attach')) + '</form></section>';
  }

  function memberDocuments(documents, helper, t) {
    return '<section class="card flow" data-gc-member-documents><h2>' + t('documents') + '</h2>' +
      (documents.length ? '<p data-gc-member-receipt>' + t('receipt') + '</p><ul class="stack-s">' + documents.map(item => {
        return '<li data-gc-member-document="' + item.id + '"><strong>' + t(item.id) + '</strong><p>' + t('received') +
          (item.at ? ' · ' + helper.stamp(item.at) : '') + '</p>' + helper.badge('WP-11') + '</li>';
      }).join('') + '</ul>' : '<p>' + t('noDocuments') + '</p>') + '</section>';
  }

  function memberMessages(messages, canSend, helper, t) {
    const history = messages.length ? '<ol class="stack-s">' + messages.map(message =>
      '<li class="card"><p><strong>' + t(message.from === 'member' ? 'you' : 'office') + '</strong>' +
      (message.at ? ' · ' + helper.stamp(message.at) : '') + '</p><p' +
      (message.from === 'staff' && ['sq', 'mk', 'en', 'sr'].includes(message.language) ? ' lang="' + window.RadhaFormat.LANG[message.language] + '"' : '') +
      ' dir="auto">' + helper.esc(message.text) + '</p>' + helper.badge('WP-11') + '</li>').join('') +
      '</ol>' : '<p>' + t('noMessages') + '</p>';
    return '<section class="card flow" id="gc-member-conversation"><h2>' + t('messages') + '</h2>' + history +
      (canSend ? '<form class="flow" data-gc-action="memberMessage" id="gc-member-message">' +
        textarea('gc-member-message-text', 'text', t('message'), 600) + submit(t('send')) + '</form>' : '') + '</section>';
  }

  function memberFinal(closed, lang, helper, t) {
    if (!closed) return '';
    const language = ['sq', 'mk', 'en', 'sr'].includes(lang) ? lang : 'en';
    const support = 'public.html?pilot=shkup&loc=' + language + '#help';
    return '<section class="card flow" data-gc-member-final><h2>' + t('final') + '</h2>' +
      (closed.text ? '<p dir="auto">' + helper.esc(closed.text) + '</p>' : '') +
      (closed.at ? '<p>' + helper.stamp(closed.at) + '</p>' : '') +
      '<p><a class="btn btn-s" href="' + helper.esc(support) + '">' + t('discuss') + '</a></p>' + helper.badge('WP-12') + '</section>';
  }

  function memberView(ref, lang, state, helper, t) {
    const documents = (state.documents || []).filter(item => item && knownDocument(item.id));
    const messages = (state.messages || []).filter(item =>
      item && ['member', 'staff'].includes(item.from) && typeof item.text === 'string'
    );
    const available = ['report', 'card'].filter(type => !documents.some(item => item.id === type));
    const isClosed = Boolean(state.closed || state.phase === 'closed');
    const needsDocument = !isClosed && state.phase === 'awaiting-document' && state.request && available.length > 0;
    const status = isClosed ? 'caseClosed' : {
      new: 'unsubmitted',
      referred: 'awaitingOffice',
      assigned: 'reviewing',
      'awaiting-document': 'needsDocument',
      'awaiting-register': 'preparing',
      'waiting-reply': 'external',
      'follow-up': 'externalReply',
    }[state.phase] || 'reviewing';
    const stageWp = ['waiting-reply', 'follow-up', 'closed'].includes(state.phase) ? 'WP-12' : 'WP-11';
    return '<div class="flow">' + title(t('memberTitle')) + reference(ref, helper) +
      (needsDocument ? memberRequest(state.request, available, helper, t) :
        '<section class="gc-member-current" aria-label="' + t('stage') + '" data-gc-member-stage>' +
        '<strong>' + t(status) + '</strong>' + helper.badge(stageWp) + '</section>') +
      memberFinal(state.closed, lang, helper, t) + memberDocuments(documents, helper, t) +
      memberMessages(messages, Boolean(state.intake) && !isClosed, helper, t) + '</div>';
  }

  function publicView({ role, lang, ref, state, helper }) {
    const t = labels(helper);
    const canView = state.access === true && (
      (role === 'agent' && ref === sourceRef && state.member?.name) || (role === 'member' && ref === serviceRef)
    );
    if (!canView) return '<section class="card flow" data-gc-access-denied>' + title(t('denial')) + '</section>';
    return role === 'agent' ? agentView(ref, state, helper, t) : memberView(ref, lang, state, helper, t);
  }

  window.GreenCardViews ||= {};
  window.GreenCardViews.public = publicView;
})();
