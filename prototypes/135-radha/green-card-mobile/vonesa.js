(function () {
  'use strict';

  const scenarios = {
    standard: { outcome: 'likely-eligible', reference: 'VON-TR-0001', flight: 'ZQ 218', date: '2026-11-21', arrival: '16:35', minutes: 205 },
    missing: { outcome: 'missing-information', reference: 'VON-TR-0002', flight: 'ZQ 219', date: '2026-11-21' },
    conflict: { outcome: 'provider-discrepancy', reference: 'VON-TR-0003', flight: 'ZQ 220', date: '2026-11-21', arrival: '16:35', alternate: '15:40' },
    ineligible: { outcome: 'likely-ineligible', reference: 'VON-TR-0004', flight: 'ZQ 221', date: '2026-11-21', arrival: '14:25', minutes: 75 },
    extraordinary: { outcome: 'extraordinary-circumstances-review', reference: 'VON-TR-0005', flight: 'ZQ 222', date: '2026-11-22', arrival: '16:55', minutes: 225 },
    limitation: { outcome: 'limitation-concern', reference: 'VON-TR-0006', flight: 'ZQ 223', date: '2019-11-21', arrival: '16:35', minutes: 205 },
    human: { outcome: 'human-review', reference: 'VON-TR-0007', flight: 'ZQ 224', date: '2026-11-23', arrival: '17:10', minutes: 240 },
  };
  const additionalOutcomes = {
    sq: {
      standard: { title: 'Mund të kualifikohet paraprakisht', reason: 'Shembulli nga Vjena tregon mbi tre orë vonesë në mbërritje dhe nuk ka pengesë të regjistruar. Shkaku dhe provat kërkojnë verifikim.' },
      ineligible: { title: 'Me gjasë nuk kualifikohet', reason: 'Në këtë shembull vonesa është 75 minuta dhe nuk plotëson pragun e kontrollit për vonesë të gjatë.' },
      extraordinary: { title: 'Shqyrtim i rrethanave të jashtëzakonshme', reason: 'Ofruesi sintetik shënon kufizim nga kontrolli i trafikut ajror. Shkaku dhe masat e kompanisë ajrore duhen verifikuar.' },
      limitation: { title: 'Afati kërkon kontroll', reason: 'Data e fluturimit është e vjetër. Juridiksioni dhe afati i zbatueshëm duhen verifikuar para çdo veprimi.' },
      human: { title: 'Nevojitet shqyrtim njerëzor', reason: 'Bileta sintetike përmban dy operatorë dhe nuk sqaron kush e operoi segmentin. Kërkohet shqyrtim para vlerësimit.' },
    },
    mk: {
      standard: { title: 'Прелиминарно веројатно ги исполнува условите', reason: 'Примерот од Виена има над три часа доцнење при пристигнување и нема евидентирана пречка. Причината и доказите треба да се проверат.' },
      ineligible: { title: 'Веројатно не ги исполнува условите', reason: 'Доцнењето од 75 минути во примерот е под прагот за долго доцнење.' },
      extraordinary: { title: 'Проверка на вонредни околности', reason: 'Синтетичкиот давател наведува ограничување од контролата на воздушниот сообраќај. Причината и мерките на авиокомпанијата треба да се проверат.' },
      limitation: { title: 'Потребна е проверка на рокот', reason: 'Датумот на летот е стар. Пред постапување треба да се проверат надлежноста и применливиот рок.' },
      human: { title: 'Потребна е проверка од стручно лице', reason: 'На синтетичкиот билет има два превозници и не е јасно кој го извршил сегментот. Потребна е проверка пред процена.' },
    },
    en: {
      standard: { title: 'Likely eligible on preliminary review', reason: 'This Vienna fixture shows more than three hours of arrival delay with no recorded exception. The cause and evidence still need checking.' },
      ineligible: { title: 'Likely ineligible', reason: 'The 75-minute arrival delay in this fixture falls below the long-delay screening threshold.' },
      extraordinary: { title: 'Extraordinary circumstances need review', reason: 'The synthetic provider reports an air traffic control restriction. The cause and the airline’s measures need checking.' },
      limitation: { title: 'Possible limitation issue', reason: 'The flight date is old. The applicable jurisdiction and time limit need checking before any action.' },
      human: { title: 'Human review required', reason: 'The synthetic ticket shows two carriers and leaves the actual operating carrier unclear. A reviewer is needed before assessment.' },
    },
    sr: {
      standard: { title: 'Preliminarno verovatno ispunjava uslove', reason: 'U primeru leta iz Beča kašnjenje u dolasku prelazi tri sata i nema zabeleženih izuzetaka. Uzrok i dokaze još treba proveriti.' },
      ineligible: { title: 'Verovatno ne ispunjava uslove', reason: 'Kašnjenje u dolasku od 75 minuta u ovom primeru je ispod praga za proveru dužeg kašnjenja.' },
      extraordinary: { title: 'Potrebno je proveriti vanredne okolnosti', reason: 'Sintetički izvor navodi ograničenje koje je odredila kontrola letenja. Treba proveriti uzrok i mere avio-kompanije.' },
      limitation: { title: 'Potrebna je provera roka', reason: 'Od leta je prošlo dosta vremena. Pre bilo kakvog postupanja treba proveriti nadležnost i primenjivi rok.' },
      human: { title: 'Potrebna je provera stručnog lica', reason: 'Na sintetičkoj karti navedena su dva prevoznika i nije jasno ko je obavio taj deo leta. Potrebna je provera pre procene.' },
    },
  };
  const consentVersion = 'local-draft-1';
  const scopeKey = 'radha-trial:vonesa:session';
  const draftPrefix = 'radha-trial:vonesa:draft:';
  const steps = ['vonesa', 'vonesa-rezultati', 'vonesa-dokumentet', 'vonesa-dosja'];
  const labels = {
    sq: {
      trialScenarios: 'Skenarë të provës',
      missingArrival: 'Pa të dhëna', alternateArrival: 'Kohë sipas burimit të dytë sintetik',
      unconfirmedDelay: 'E pakonfirmuar', unresolved: 'Provat lokale ruhen, ndërsa koha e mbërritjes mbetet për t’u verifikuar.',
      variants: {
        missing: { title: 'Mungon koha e mbërritjes', reason: 'Shembulli nuk ka kohë mbërritjeje. Shtoni një konfirmim në draftin lokal për ta pasur gati për shqyrtim.' },
        conflict: { title: 'Burimet japin orë të ndryshme', reason: 'Dy burime sintetike japin orë të ndryshme të mbërritjes. Duhet kontrolluar prova përpara se të përdoret ndonjëra.' },
      },
      title: 'Vonesa e fluturimit', open: 'Kontrolloni një vonesë', route: 'Vjenë → Prishtinë',
      flight: 'Fluturimi', scheduled: 'Mbërritja e planifikuar', actual: 'Mbërritja sipas shembullit',
      delay: 'Vonesa në mbërritje', source: 'Burimi · Shembull sintetik, pa verifikim nga një ofrues.',
      localTime: 'Orët e mbërritjes sipas kohës lokale në Prishtinë.',
      check: 'Shikoni rezultatin e provës', assessment: 'Rezultati paraprak i provës',
      guard: 'Ky ushtrim informues nuk jep këshillë juridike dhe nuk vendos për përgjegjësinë, kompensimin ose marrëveshjen.',
      nothingSent: 'Asgjë nuk është dërguar te zyra ose kompania ajrore. Askush nuk po e shqyrton këtë provë.',
      noCharge: 'Kjo provë nuk krijon pagesë ose afat trajtimi.',
      docs: 'Shtoni provat e fluturimit', edit: 'Rishikoni provat e draftit', flightBack: 'Kthehuni te fluturimi',
      proof: 'Bileta e rezervimit · dokument sintetik', proofList: 'Provat e draftit',
      choices: 'Ruajtja e draftit lokal', extra: 'Përfshini konfirmimin sintetik të vonesës',
      extraIncluded: 'Konfirmimi sintetik i vonesës', extraMissing: 'Mungon konfirmimi sintetik i vonesës',
      required: 'E detyrueshme', consent: 'Pranoj që provat sintetike të ruhen vetëm në këtë skedë.',
      consentScope: 'Ky pëlqim vlen për ruajtjen lokale të provës. Përpunimi real kërkon pëlqim më vete.',
      save: 'Ruani draftin në këtë skedë', resultBack: 'Kthehuni te rezultati',
      saved: 'Drafti lokal u ruajt.', discarded: 'Drafti lokal u fshi.',
      draftTitle: 'Drafti lokal i fluturimit', status: 'Draft lokal i padërguar',
      complete: 'Provat sintetike janë të plota.', missing: 'Duhet plotësuar konfirmimi sintetik i vonesës.',
      cases: 'Kthehuni te dosjet', home: 'Kthehuni në ballinë', reference: 'Referencë prove',
      noRecord: 'Në këtë sesion nuk ka draft lokal të fluturimit.',
      delete: 'Fshijeni draftin lokal',
      storage: 'Drafti nuk u ruajt. Të dhënat mbeten në formular. Provoni përsëri.',
      deleteError: 'Drafti nuk u fshi. Provoni përsëri.',
      denied: 'Sesioni i provës nuk lejon këtë veprim. Hapeni përsëri provën nga ballina.',
      consentError: 'Jepni pëlqimin për ruajtjen lokale të draftit.',
      tabs: { home: 'Krye', cases: 'Dosje', documents: 'Dok.', help: 'Ndihmë', membership: 'Anëtar' },
    },
    mk: {
      trialScenarios: 'Пробни сценарија',
      missingArrival: 'Нема податоци', alternateArrival: 'Време од вториот синтетички извор',
      unconfirmedDelay: 'Непотврдено', unresolved: 'Локалните докази се зачувани, а времето на пристигнување треба да се провери.',
      variants: {
        missing: { title: 'Недостига времето на пристигнување', reason: 'Во примерот нема време на пристигнување. Додајте потврда во локалниот нацрт за да го подготвите за разгледување.' },
        conflict: { title: 'Изворите даваат различни времиња', reason: 'Два синтетички извори даваат различни времиња на пристигнување. Доказот треба да се провери пред да се користи некое од нив.' },
      },
      title: 'Доцнење на летот', open: 'Проверете доцнење', route: 'Виена → Приштина',
      flight: 'Лет', scheduled: 'Планирано пристигнување', actual: 'Пристигнување според примерот',
      delay: 'Доцнење при пристигнување', source: 'Извор · Синтетички пример, без проверка од давател.',
      localTime: 'Времињата на пристигнување се по локално време во Приштина.',
      check: 'Погледнете го резултатот од пробата', assessment: 'Прелиминарен резултат од пробата',
      guard: 'Оваа информативна вежба не дава правен совет и не одлучува за одговорност, надомест или спогодба.',
      nothingSent: 'Ништо не е испратено до канцеларијата или авиокомпанијата. Никој не ја разгледува оваа проба.',
      noCharge: 'Оваа проба не создава наплата или рок за постапување.',
      docs: 'Додајте докази за летот', edit: 'Прегледајте ги доказите во нацртот', flightBack: 'Назад до летот',
      proof: 'Билет од резервацијата · синтетички документ', proofList: 'Докази во нацртот',
      choices: 'Зачувување на локалниот нацрт', extra: 'Вклучете ја синтетичката потврда за доцнење',
      extraIncluded: 'Синтетичка потврда за доцнење', extraMissing: 'Недостига синтетичка потврда за доцнење',
      required: 'Задолжително', consent: 'Се согласувам синтетичките докази да се зачуваат само во ова јазиче.',
      consentScope: 'Оваа согласност е за локално зачувување на пробата. За вистинска обработка се бара посебна согласност.',
      save: 'Зачувајте го нацртот во ова јазиче', resultBack: 'Назад до резултатот',
      saved: 'Локалниот нацрт е зачуван.', discarded: 'Локалниот нацрт е избришан.',
      draftTitle: 'Локален нацрт за летот', status: 'Локален неиспратен нацрт',
      complete: 'Синтетичките докази се целосни.', missing: 'Треба да се дополни синтетичката потврда за доцнење.',
      cases: 'Назад до досиејата', home: 'Назад на почетната страница', reference: 'Пробна референца',
      noRecord: 'Во оваа сесија нема локален нацрт за лет.',
      delete: 'Избришете го локалниот нацрт',
      storage: 'Нацртот не е зачуван. Податоците остануваат во образецот. Обидете се повторно.',
      deleteError: 'Нацртот не е избришан. Обидете се повторно.',
      denied: 'Пробната сесија не го дозволува ова дејство. Отворете ја пробата повторно од почетната страница.',
      consentError: 'Дајте согласност за локално зачувување на нацртот.',
      tabs: { home: 'Дома', cases: 'Досие', documents: 'Док.', help: 'Пом.', membership: 'Член' },
    },
    en: {
      trialScenarios: 'Trial scenarios',
      missingArrival: 'No data', alternateArrival: 'Time from the second synthetic source',
      unconfirmedDelay: 'Unconfirmed', unresolved: 'Local evidence is saved and the arrival time still needs verification.',
      variants: {
        missing: { title: 'Arrival time is missing', reason: 'The sample has no arrival time. Add a confirmation to the local draft to prepare it for review.' },
        conflict: { title: 'The sources give different times', reason: 'Two synthetic sources give different arrival times. Check the evidence before relying on either one.' },
      },
      title: 'Flight delay', open: 'Check a flight delay', route: 'Vienna → Pristina',
      flight: 'Flight', scheduled: 'Scheduled arrival', actual: 'Arrival in this example',
      delay: 'Arrival delay', source: 'Source · Synthetic sample, without provider verification.',
      localTime: 'Arrival times use local time in Pristina.',
      check: 'See the trial result', assessment: 'Preliminary trial result',
      guard: 'This educational exercise provides no legal advice and makes no decision about liability, compensation or settlement.',
      nothingSent: 'Nothing was sent to the office or the airline. Nobody is reviewing this trial.',
      noCharge: 'This trial creates no charge or processing deadline.',
      docs: 'Add flight evidence', edit: 'Review draft evidence', flightBack: 'Back to flight',
      proof: 'Booking ticket · synthetic document', proofList: 'Draft evidence',
      choices: 'Local draft storage', extra: 'Include the synthetic delay confirmation',
      extraIncluded: 'Synthetic delay confirmation', extraMissing: 'Synthetic delay confirmation missing',
      required: 'Required', consent: 'I agree to keep the synthetic evidence in this tab only.',
      consentScope: 'This consent covers local trial storage. Real processing requires separate consent.',
      save: 'Save draft in this tab', resultBack: 'Back to result',
      saved: 'Local draft saved.', discarded: 'Local draft deleted.',
      draftTitle: 'Local flight draft', status: 'Local unsent draft',
      complete: 'The synthetic evidence is complete.', missing: 'Add the synthetic delay confirmation.',
      cases: 'Back to cases', home: 'Back to home', reference: 'Trial reference',
      noRecord: 'There is no local flight draft in this session.',
      delete: 'Delete local draft',
      storage: 'The draft was not saved. Your form data is still here. Try again.',
      deleteError: 'The draft was not deleted. Try again.',
      denied: 'The trial session does not allow this action. Reopen the trial from home.',
      consentError: 'Give consent to save the draft locally.',
      tabs: { home: 'Home', cases: 'Cases', documents: 'Docs', help: 'Help', membership: 'Profile' },
    },
    sr: {
      trialScenarios: 'Probni scenariji',
      missingArrival: 'Nema podataka', alternateArrival: 'Vreme iz drugog sintetičkog izvora',
      unconfirmedDelay: 'Nije potvrđeno', unresolved: 'Dokazi su sačuvani lokalno. Vreme dolaska još treba proveriti.',
      variants: {
        missing: { title: 'Nedostaje vreme dolaska', reason: 'U primeru nema vremena dolaska. Dodajte potvrdu u lokalni nacrt da biste ga pripremili za pregled.' },
        conflict: { title: 'Izvori navode različita vremena', reason: 'Dva sintetička izvora navode različita vremena dolaska. Proverite dokaze pre nego što se oslonite na bilo koje od njih.' },
      },
      title: 'Kašnjenje leta', open: 'Proverite kašnjenje leta', route: 'Beč → Priština',
      flight: 'Let', scheduled: 'Planirani dolazak', actual: 'Dolazak prema primeru',
      delay: 'Kašnjenje u dolasku', source: 'Izvor · Sintetički primer bez potvrde pružaoca podataka.',
      localTime: 'Vremena dolaska prikazana su po lokalnom vremenu u Prištini.',
      check: 'Pogledajte rezultat probe', assessment: 'Preliminarni rezultat probe',
      guard: 'Ova informativna vežba ne daje pravni savet i ne odlučuje o odgovornosti, naknadi ili nagodbi.',
      nothingSent: 'Ništa nije poslato kancelariji ni avio-kompaniji. Niko ne pregleda ovu probu.',
      noCharge: 'Ova proba ne stvara obavezu plaćanja niti rok za obradu.',
      docs: 'Dodajte dokaze o letu', edit: 'Pregledajte dokaze u nacrtu', flightBack: 'Nazad na let',
      proof: 'Karta iz rezervacije · sintetički dokument', proofList: 'Dokazi u nacrtu',
      choices: 'Lokalno čuvanje nacrta', extra: 'Dodajte sintetičku potvrdu o kašnjenju',
      extraIncluded: 'Sintetička potvrda o kašnjenju', extraMissing: 'Nedostaje sintetička potvrda o kašnjenju',
      required: 'Obavezno', consent: 'Dajem saglasnost da se sintetički dokazi sačuvaju samo na ovoj kartici pregledača.',
      consentScope: 'Ova saglasnost važi za lokalno čuvanje probnih podataka. Za stvarnu obradu potrebna je posebna saglasnost.',
      save: 'Sačuvajte nacrt na ovoj kartici', resultBack: 'Nazad na rezultat',
      saved: 'Lokalni nacrt je sačuvan.', discarded: 'Lokalni nacrt je obrisan.',
      draftTitle: 'Lokalni nacrt za let', status: 'Lokalni neposlati nacrt',
      complete: 'Sintetički dokazi su potpuni.', missing: 'Dodajte sintetičku potvrdu o kašnjenju.',
      cases: 'Nazad na predmete', home: 'Nazad na početnu stranicu', reference: 'Probna referenca',
      noRecord: 'U ovoj sesiji nema lokalnog nacrta za let.',
      delete: 'Obrišite lokalni nacrt',
      storage: 'Nacrt nije sačuvan. Podaci su i dalje u obrascu. Pokušajte ponovo.',
      deleteError: 'Nacrt nije obrisan. Pokušajte ponovo.',
      denied: 'Probna sesija ne dozvoljava ovu radnju. Ponovo otvorite probu sa početne stranice.',
      consentError: 'Dajte saglasnost za lokalno čuvanje nacrta.',
      tabs: { home: 'Početna', cases: 'Predm.', documents: 'Dok.', help: 'Pomoć', membership: 'Član' },
    },
  };

  function outcomeCopy(lang, id) {
    return additionalOutcomes[lang][id] || labels[lang].variants[id];
  }

  let choices;
  let formError;
  let notice;

  function flagged() {
    const query = new URLSearchParams(location.search);
    const options = query.getAll('vonesa');
    return query.get('pilot') === 'shkup' && options.length === 1 && options[0] === '1';
  }

  function scenarioId() {
    const options = new URLSearchParams(location.search).getAll('vonesaRasti');
    return options.length === 1 && Object.hasOwn(scenarios, options[0]) ? options[0] : 'standard';
  }

  function storageKey(id = scenarioId()) {
    const scope = sessionStorage.getItem(scopeKey);
    return scope ? draftPrefix + scope + (id === 'standard' ? '' : ':' + id) : null;
  }

  function enabled() {
    if (!flagged()) return false;
    try {
      const session = sessionStorage.getItem('radha-shkup-fable-import-session');
      return ['activated', 'signed-in'].includes(session) && Boolean(storageKey());
    } catch {
      return false;
    }
  }

  function clear() {
    choices = formError = notice = undefined;
    try {
      for (const id of Object.keys(scenarios)) {
        const key = storageKey(id);
        if (key) sessionStorage.removeItem(key);
      }
      sessionStorage.removeItem('radha-trial:vonesa:v1');
      sessionStorage.removeItem(scopeKey);
    } catch { /* No browser storage means no draft can be accessed here. */ }
  }

  function savedCase(id = scenarioId()) {
    if (!enabled()) return null;
    try {
      const data = JSON.parse(sessionStorage.getItem(storageKey(id)));
      return data?.reference === scenarios[id].reference && typeof data.hasProof === 'boolean' &&
        data.consent?.version === consentVersion && Number.isFinite(Date.parse(data.consent.at)) ? data : null;
    } catch {
      return null;
    }
  }

  function heading(title) {
    return '<h1 class="page" id="pilot-heading" tabindex="-1">' + title + '</h1>';
  }

  function link(label, hash, primary = false) {
    return '<a class="btn' + (primary ? ' btn-pri' : '') + '" href="#' + hash + '">' + label + '</a>';
  }

  function actions(...items) {
    return '<div class="vonesa-actions">' + items.join('') + '</div>';
  }

  function status(t) {
    const message = notice ? '<p role="status" class="vonesa-notice">' + t[notice] + '</p>' : '';
    notice = undefined;
    return message;
  }

  function alert(message = '') {
    return '<p id="vonesa-error" class="vonesa-error" role="alert">' + message + '</p>';
  }

  function scenarioLink(id, step) {
    if (id === scenarioId()) return '#' + step;
    const url = new URL(location.href);
    if (id === 'standard') url.searchParams.delete('vonesaRasti');
    else url.searchParams.set('vonesaRasti', id);
    return (url.search + '#' + step).replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  }

  function scenarioLinks(t, id, lang) {
    return '<details class="vonesa-scenarios"><summary>' + t.trialScenarios + '</summary><ul>' +
      Object.keys(scenarios).map(key => {
        const label = outcomeCopy(lang, key).title;
        return key === id ? '<li><span aria-current="true">' + label + '</span></li>' :
          '<li><a class="btn" href="' + scenarioLink(key, 'vonesa') + '">' + label + '</a></li>';
      }).join('') + '</ul></details>';
  }

  function flightFacts(t, lang, scenario) {
    const date = window.RadhaFormat.el(scenario.date, lang);
    const duration = scenario.minutes == null ? t.unconfirmedDelay :
      new Intl.NumberFormat(window.RadhaFormat.LANG[lang], { style: 'unit', unit: 'minute', unitDisplay: 'long' }).format(scenario.minutes);
    return '<div class="vonesa-flight flow"><p class="vonesa-flight-id">' + t.flight + ' ' + scenario.flight + ' · ' + date + '</p>' +
      '<p class="vonesa-route">' + t.route + '</p>' +
      '<dl class="vonesa-facts"><div><dt>' + t.scheduled + '</dt><dd>13:10</dd></div>' +
      '<div><dt>' + t.actual + '</dt><dd>' + (scenario.arrival ?? t.missingArrival) + '</dd></div>' +
      (scenario.alternate ? '<div><dt>' + t.alternateArrival + '</dt><dd>' + scenario.alternate + '</dd></div>' : '') +
      '<div><dt>' + t.delay + '</dt><dd>' + duration +
      '</dd></div></dl><p class="vonesa-note">' +
      t.localTime + '</p><p class="vonesa-note" data-vonesa-source>' + t.source + '</p></div>';
  }

  function entry(lang) {
    if (!enabled()) return '';
    const t = labels[lang];
    return '<a class="vonesa-card" data-vonesa-entry href="#vonesa">' +
      '<span class="vonesa-icon" data-icon="flight" aria-hidden="true"></span>' +
      '<strong>' + t.title + '</strong>' +
      '<span class="vonesa-arrow" aria-hidden="true">›</span></a>';
  }

  function caseCard(lang) {
    const t = labels[lang];
    const cards = Object.keys(scenarios).filter(id => savedCase(id)).map(id => {
      const name = outcomeCopy(lang, id).title;
      return '<a class="vonesa-card" data-vonesa-case href="' + scenarioLink(id, 'vonesa-dosja') + '">' +
        '<span class="vonesa-icon" data-icon="flight" aria-hidden="true"></span>' +
        '<span><strong>' + t.draftTitle + ' · ' + scenarios[id].flight + '</strong><span>' + t.status +
        (name ? ' · ' + name : '') + '</span></span>' +
        '<span class="vonesa-arrow" aria-hidden="true">›</span></a>';
    });
    return status(t) + cards.join('');
  }

  function view(step, lang) {
    const t = labels[lang];
    const record = savedCase();
    const id = scenarioId();
    const scenario = scenarios[id];
    const variant = outcomeCopy(lang, id);
    if (step === 'vonesa') return heading(t.title) + '<section class="card flow vonesa-panel">' +
      flightFacts(t, lang, scenario) + actions(link(t.check, 'vonesa-rezultati', true), link(t.home, 'turn')) +
      scenarioLinks(t, id, lang) + '</section>';
    if (step === 'vonesa-rezultati') return heading(t.assessment) +
      '<section class="card flow vonesa-panel" data-vonesa-outcome="' + id + '" data-eligibility-outcome="' + scenario.outcome + '"><h2>' + variant.title +
      '</h2><p>' + variant.reason +
      '</p><p data-vonesa-unsent>' + t.nothingSent + '</p><p class="vonesa-note">' + t.guard +
      ' ' + t.noCharge + '</p>' + actions(link(t.docs, 'vonesa-dokumentet', true), link(t.flightBack, 'vonesa')) + '</section>';
    if (step === 'vonesa-dokumentet') {
      const proof = choices?.proof ?? record?.hasProof;
      const consent = choices?.consent;
      return heading(t.docs) + '<form class="card flow vonesa-panel" data-vonesa-form novalidate><p>' + t.proof +
        '</p><fieldset class="flow vonesa-fields"><legend>' + t.choices + '</legend>' +
        '<label class="vonesa-choice"><input type="checkbox" name="proof"' + (proof ? ' checked' : '') +
        '><span>' + t.extra + '</span></label>' +
        '<label class="vonesa-choice"><input type="checkbox" name="consent" required aria-describedby="vonesa-consent-scope vonesa-error"' +
        (consent ? ' checked' : '') + (formError === 'consentError' ? ' aria-invalid="true"' : '') + '>' +
        '<span>' + t.consent + ' <strong>(' + t.required + ')</strong></span></label>' +
        '<p class="vonesa-note" id="vonesa-consent-scope">' + t.consentScope + '</p></fieldset>' +
        alert(formError ? t[formError] : '') +
        actions('<button type="submit" class="btn btn-pri" data-vonesa-save>' + t.save + '</button>', link(t.resultBack, 'vonesa-rezultati')) +
        '</form>';
    }
    if (!record) return heading(t.draftTitle) + '<section class="card flow vonesa-panel"><p>' +
      t.noRecord + '</p>' + actions(link(t.open, 'vonesa', true), link(t.cases, 'cases')) + '</section>';
    return heading(t.draftTitle) + status(t) + '<section class="card flow vonesa-panel" data-vonesa-record="' +
      (record.hasProof ? 'review' : 'missing') + '"><h2>' + t.status + '</h2><p data-vonesa-unsent>' + t.nothingSent +
      '</p><p class="vonesa-flight-id">' + t.reference + ' · ' + scenario.reference + ' · ' + scenario.flight + '</p><p>' +
      (record.hasProof ? (id === 'missing' || id === 'conflict' ? t.unresolved : t.complete) : t.missing) + '</p><h3>' + t.proofList + '</h3><ul><li>' + t.proof + '</li><li>' +
      (record.hasProof ? t.extraIncluded : t.extraMissing) + '</li></ul><p class="vonesa-note">' + t.noCharge + '</p>' +
      actions(link(record.hasProof ? t.edit : t.docs, 'vonesa-dokumentet', true), link(t.cases, 'cases')) +
      alert() + '<button type="button" class="btn vonesa-delete" data-vonesa-delete>' + t.delete + '</button></section>';
  }

  function showError(surface, t, code, target) {
    const error = surface.querySelector('#vonesa-error');
    error.textContent = t[code];
    if (target) {
      target.setAttribute('aria-invalid', 'true');
      target.focus();
    } else {
      error.tabIndex = -1;
      error.focus();
    }
  }

  function bind(main, language, allowed) {
    main.addEventListener('submit', event => {
      const form = event.target;
      if (!form.matches('[data-vonesa-form]')) return;
      event.preventDefault();
      const t = labels[language()];
      const consent = form.elements.namedItem('consent');
      choices = { consent: consent.checked, proof: form.elements.namedItem('proof').checked };
      if (!enabled() || !allowed()) {
        formError = 'denied';
        showError(form, t, formError);
        return;
      }
      if (!choices.consent) {
        formError = 'consentError';
        showError(form, t, formError, consent);
        return;
      }
      try {
        const key = storageKey();
        const record = JSON.stringify({
          reference: scenarios[scenarioId()].reference, hasProof: choices.proof, consent: { version: consentVersion, at: new Date().toISOString() },
        });
        sessionStorage.setItem(key, record);
        if (sessionStorage.getItem(key) !== record) throw Error('Draft write unconfirmed.');
        choices = formError = undefined;
        notice = 'saved';
        location.hash = 'vonesa-dosja';
      } catch {
        formError = 'storage';
        showError(form, t, formError);
      }
    });
    main.addEventListener('change', event => {
      const form = event.target.closest('[data-vonesa-form]');
      if (!form) return;
      const consent = form.elements.namedItem('consent');
      choices = { consent: consent.checked, proof: form.elements.namedItem('proof').checked };
      if (formError === 'consentError' && choices.consent) {
        formError = undefined;
        consent.removeAttribute('aria-invalid');
        form.querySelector('#vonesa-error').textContent = '';
      }
    });
    main.addEventListener('click', event => {
      const button = event.target.closest('[data-vonesa-delete]');
      if (!button) return;
      const record = button.closest('[data-vonesa-record]');
      const t = labels[language()];
      if (!enabled() || !allowed()) {
        showError(record, t, 'denied');
        return;
      }
      try {
        const key = storageKey();
        sessionStorage.removeItem(key);
        if (sessionStorage.getItem(key) !== null) throw Error('Draft deletion unconfirmed.');
        choices = formError = undefined;
        notice = 'discarded';
        location.hash = 'cases';
      } catch {
        showError(record, t, 'deleteError');
      }
    });
  }

  window.RadhaVonesa = {
    entry, caseCard, view, bind, enabled, clear,
    tab: (key, lang) => labels[lang].tabs[key],
    recognizes: step => steps.includes(step),
    includes: step => enabled() && steps.includes(step),
  };
})();
