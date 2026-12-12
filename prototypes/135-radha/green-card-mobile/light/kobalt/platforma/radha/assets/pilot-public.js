(function () {
  'use strict';

  const A = window.RadhaPilotAccess;
  const V = window.RadhaPilotValue;
  const copy = {
    helpNow: ['Ndihmë tani', 'Помош веднаш', 'Help now'],
    title: ['Si mund t’ju ndihmojmë?', 'Како можеме да ви помогнеме?', 'How can we help?'],
    lead: ['Udhëzime dhe ndihmë nga zyra jonë në Shkup për aksidente, lëndime, dëme në pronë dhe sigurime.', 'Упатства и помош од нашата канцеларија во Скопје за незгоди, повреди, штети на имот и осигурување.', 'Guidance and assistance from our Skopje office for accidents, injuries, property damage and insurance.'],
    emergency: ['Nëse dikush është i lënduar ose ka rrezik të menjëhershëm, telefononi', 'Ако има повредени или непосредна опасност, јавете се на', 'If someone is injured or in immediate danger, call'],
    officeTitle: ['Më duhet ndihma e zyrës', 'Ми треба помош од канцеларијата', 'I need help from the office'],
    officeIntro: ['Flisni me zyrën në Shkup në shqip ose maqedonisht.', 'Разговарајте со канцеларијата во Скопје на албански или македонски.', 'Speak with the Skopje office in Albanian or Macedonian.'],
    office: ['Kontakto zyrën', 'Контактирај ја канцеларијата', 'Contact the office'],
    hours: ['Hënë–premte, 08:00–16:00, sipas orarit të Shkupit.', 'Понеделник–петок, 08:00–16:00, по скопско време.', 'Monday–Friday, 08:00–16:00 Skopje time.'],
    phone: ['Telefono zyrën', 'Јави се во канцеларијата', 'Call the office'],
    samplePhone: ['Numër shembull për prototipin.', 'Примерен број за прототипот.', 'Sample number for the prototype.'],
    account: ['Llogaria dhe anëtarësimi', 'Сметка и членство', 'Account and membership'],
    partners: ['Partnerët', 'Партнери', 'Partners'],
    guidanceListTitle: ['Udhëzime publike falas', 'Бесплатни јавни упатства', 'Free public guidance'],
    guidance01: ['Shihni cilat prova mund t’ju duhen (orientim bazë)', 'Проверете кои докази може да ви бидат потребни (основни насоки)', 'See what evidence you may need (basic guidance)'],
    guidance02: ['Hapat dhe dokumentet e procedurës', 'Чекори и документи за постапката', 'Procedure steps and documents'],
    signin: ['Hyr në llogari', 'Најави се', 'Sign in'],
    invitation: ['Kam ftesë', 'Имам покана', 'I have an invitation'],
    guidance: ['Dua udhëzime', 'Сакам упатства', 'I want guidance'],
    guidanceIntro: ['Një listë e shkurtër për atë që ndodhi. Lista nuk hap rast.', 'Кратка листа за тоа што се случило. Листата не отвора предмет.', 'A short checklist for what happened. The checklist does not open a case.'],
    car: ['Aksident me veturë', 'Сообраќајна незгода', 'Car accident'],
    injury: ['Lëndim', 'Повреда', 'Injury'],
    home: ['Dëm në pronë', 'Штета на имот', 'Property damage'],
    homeDwelling: ['Dëm në banesë', 'Штета во домот', 'Damage to your home'],
    flight: ['Vonesa në fluturim · Në përgatitje', 'Доцнење на лет · Во подготовка', 'Flight delay · In preparation'],
    other: ['Diçka tjetër', 'Нешто друго', 'Something else'],
    carStep1: ['Mblidhni fotografitë e vendit dhe të veturave, nëse është e sigurt.', 'Соберете фотографии од местото и возилата ако е безбедно.', 'Gather photos of the scene and the cars when safe.'],
    carStep2: ['Ruani dokumentin që ju kërkon policia ose siguruesi.', 'Зачувајте го документот што ќе го побара полицијата или осигурителот.', 'Keep the document requested by the police or your insurer.'],
    carStep3: ['Shënoni shoqërinë e sigurimit dhe numrin e policës së palës tjetër.', 'Запишете ја осигурителната компанија и бројот на полисата на другата страна.', 'Note the other party’s insurer and policy number.'],
    injuryStep: ['Kërkoni ndihmë mjekësore nëse ju duhet. Dokumentet e shëndetit mbajini te vetja dhe flisni me zyrën për hapin e radhës.', 'Побарајте медицинска помош ако ви треба. Чувајте ги здравствените документи кај себе и разговарајте со канцеларијата за следниот чекор.', 'Seek medical help if you need it. Keep health documents private and contact the office about the next step.'],
    homeStep1: ['Bëni fotografi të dëmit para riparimit, kur është e sigurt.', 'Фотографирајте ја штетата пред поправката, кога е безбедно.', 'Take photos of the damage before repairs when safe.'],
    homeStep2: ['Mbani policën e pronës dhe faturat ose ofertat e riparimit, nëse i keni.', 'Чувајте ја полисата за имот и сметките или понудите за поправка, ако ги имате.', 'Keep the property policy and repair invoices or estimates, if available.'],
    flightStep1: ['Ruani kartën e imbarkimit dhe njoftimin e linjës ajrore për vonesën ose anulimin.', 'Чувајте ја картата за качување и известувањето од авиокомпанијата.', 'Keep your boarding pass and airline delay or cancellation notice.'],
    flightStep2: ['Ky shërbim (VONESA) do të vijë më vonë dhe nuk është aktiv në pilotin aktual.', 'Оваа услуга (VONESA) ќе биде достапна подоцна и не е активна во тековниот пилот.', 'This service (VONESA) is coming later and is not active in the current pilot.'],
    greencard: ['Green Card / Diaspora', 'Зелен картон / Дијаспора', 'Green Card / Diaspora'],
    diasporaTitle: ['Për diasporën · Green Card', 'За дијаспората · Зелен картон', 'For diaspora · Green Card'],
    diasporaIntro: ['Udhëtoni ose keni aksident jashtë vendit? Shihni udhëzuesin e shpejtë për Green Card dhe asistencë ndërkombëtare.', 'Патувате или имате незгода во странство? Погледнете го брзиот водич за Зелен картон и меѓународна помош.', 'Travelling or had an accident abroad? Open the quick Green Card & international assistance guide.'],
    diasporaCta: ['Udhëzuesi Green Card', 'Водич за Зелен картон', 'Green Card guide'],
    otherStep: ['Shënoni çfarë ndodhi dhe kur. Mbani dokumentet ose mesazhet përkatëse dhe pyesni zyrën për hapin e radhës.', 'Запишете што се случило и кога. Чувајте ги соодветните документи или пораки и прашајте ја канцеларијата за следниот чекор.', 'Note what happened and when. Keep relevant documents or messages and ask the office about the next step.'],
    limits: ['Lista nuk përbën këshillë profesionale, nuk krijon përfaqësim ligjor dhe nuk dërgon të dhëna.', 'Листата не е стручен совет, не создава правно застапување и не испраќа податоци.', 'The checklist does not provide professional advice, create legal representation or send data.'],
    links: ['Lidhje të tjera', 'Други врски', 'Other links'],
    pricing: ['Çmimet dhe kushtet', 'Цени и услови', 'Pricing and terms'],
    entry: ['Kthehu te hyrja publike', 'Назад на јавната страница', 'Back to the public entry'],
    privacy: ['Njoftimi i privatësisë', 'Известување за приватност', 'Privacy Notice'],
    terms: ['Kushtet e anëtarësisë', 'Услови за членство', 'Membership Terms'],
    termsSummary: ['Përmbledhje e kushteve', 'Резиме на условите', 'Terms summary'],
    draft: ['Tekst i provës për pilotin. Versioni ligjor pret miratim.', 'Пробен текст за пилотот. Правната верзија чека одобрување.', 'Draft for the pilot. The legal version is pending approval.'],
    privacyData: ['Të dhënat e llogarisë dhe të rastit përdoren për shërbimin e anëtarësisë dhe përgatitjen e kërkesës suaj.', 'Податоците за сметката и предметот се користат за услугата за членство и подготовка на вашето барање.', 'We use account and case data to provide member services and prepare your request.'],
    privacySharing: ['Para ndarjes së të dhënave me një palë tjetër, zyra ju shpjegon çfarë dokumentesh kërkohen dhe çfarë autorizimi duhet.', 'Пред споделување податоци со друга страна, канцеларијата ви објаснува кои документи се потребни и какво овластување е потребно.', 'Before sharing data with another party, the office explains what documents and authorization are needed.'],
    privacyRights: ['Për qasje, korrigjim ose fshirje të të dhënave tuaja kontaktoni zyrën.', 'За пристап, исправка или бришење на вашите податоци контактирајте ја канцеларијата.', 'Contact the office to request access, correction or deletion of your data.'],
    termsService: ['Anëtarësia përfshin orientim dhe asistencë sipas planit të regjistruar. Datën e vlefshmërisë e shihni te llogaria.', 'Членството вклучува насоки и помош според регистрираниот план. Рокот на важност е достапен во сметката.', 'Membership includes guidance and assistance under the registered plan. Your account shows the membership end date.'],
    termsCase: ['Paraqitni kërkesën nga llogaria. Për veprime ndaj një pale të tretë, zyra ju njofton çfarë autorizimi nevojitet.', 'Поднесете барање преку сметката. За постапување кон трета страна, канцеларијата ќе ве извести какво овластување е потребно.', 'Submit a request from your account. For action involving another party, the office tells you what authorization is needed.'],
    prototype: ['Radha (prototip)', 'Рада (прототип)', 'Radha (prototype)']
  };
  const guides = {
    car: ['carStep1', 'carStep2', 'carStep3'],
    greencard: ['diasporaIntro'],
    injury: ['injuryStep'],
    home: ['homeStep1', 'homeStep2'],
    flight: ['flightStep1', 'flightStep2'],
    other: ['otherStep']
  };
  const svcStates = (window.V135 && window.V135.serviceStates) || [];
  const states = ['entry', 'referral', 'demo', ...svcStates, 'guidance', 'help', 'privacy', 'terms', ...Object.keys(guides)];

  function resolveState(requested) {
    if (requested === 'referral' && !V.isReferral(new URLSearchParams(location.search))) return 'entry';
    return states.includes(requested) ? requested : 'entry';
  }

  function t(key) { return window.I18N[window.Radha.contentLocale()][key]; }
  function route(page, state) { return window.Radha.esc(A.href(page, state)); }
  function heading(key, type) { return '<h1 id="h" tabindex="-1" class="' + (type || 'page') + '">' + t(key) + '</h1>'; }
  function p(key) { return '<p>' + t(key) + '</p>'; }
  function button(href, key, primary) {
    return '<a class="btn' + (primary ? ' btn-pri' : '') + '" href="' + href + '">' + t(key) + '</a>';
  }
  function footer() {
    return '<nav class="pfoot" aria-label="' + t('links') + '"><a href="' + (window.V135 ? window.Radha.esc(A.href('member-join.html', 'price', { offer: 'synthetic' })) : route('member-join.html', 'price')) + '">' + t('pricing') +
      '</a><a href="#privacy">' + t('privacy') +
      '</a><a href="#terms">' + t('termsSummary') + '</a><a href="#help">' + t('office') + '</a></nav>';
  }
  function emergency() {
    return '<p class="note ng-sos-bottom"><span data-icon="sos"></span><span class="ng-sos-txt">' + t('emergency') + '</span><a class="ng-sos-112" href="tel:112">112</a></p>';
  }
  function serviceLink(id) {
    const source = new URLSearchParams(location.search);
    const params = new URLSearchParams({
      loc: window.Radha.contentLocale(),
      theme: 'light',
      palette: document.documentElement.dataset.palette || 'kobalt',
      from: 'public'
    });
    for (const key of ['pub', 'country']) for (const value of source.getAll(key)) params.append(key, value);
    return '../../../../../sherbimi-' + id + '/?' + params;
  }

  function entry(referral = false) {
    const params = new URLSearchParams(location.search);
    const offer = V.hasOffer(params);
    const published = V.isPublished(params);
    const showValue = published && V.isPilotLocale();
    const showResult = showValue && V.matches(params, 'incident', 'offer');
    const title = showValue ? V.text('sharedTitle') : t('title');
    const priceOptions = offer ? { offer: 'synthetic' } : {};
    const priceHref = V.localReleaseHref(A.href('member-join.html', 'price', priceOptions), params);
    const offerExampleUrl = new URL(location.href);
    offerExampleUrl.searchParams.set('incident', 'offer');
    offerExampleUrl.searchParams.delete('returnMoment');
    offerExampleUrl.searchParams.delete('offerSource');
    const offerHref = offerExampleUrl.pathname + offerExampleUrl.search + offerExampleUrl.hash;
    offerExampleUrl.searchParams.set('offerSource', 'case');
    const caseHref = offerExampleUrl.pathname + offerExampleUrl.search + offerExampleUrl.hash;
    const fromCase = V.matches(params, 'offerSource', 'case');
    const backChoicesUrl = new URL(location.href);
    backChoicesUrl.searchParams.delete('incident');
    backChoicesUrl.searchParams.delete('offerSource');
    backChoicesUrl.searchParams.set('returnMoment', fromCase ? 'case' : 'offer');

    const selector = showValue && !showResult
      ? '<section class="pilot-moments" aria-labelledby="pilot-moments-title">' +
        '<h2 id="pilot-moments-title">' + V.text('momentHeading') + '</h2>' +
        '<div class="pilot-moment-grid">' +
        '<a class="btn" id="pilot-moment-offer" href="' + window.Radha.esc(offerHref) + '">' + '<span>' + V.text('momentOffer') + '</span>' + (offer ? '<small>' + V.text('offerHint') + '</small>' : '') + '</a>' +
        '<a class="btn" id="pilot-moment-docs" href="' + window.Radha.esc(serviceLink('02')) + '">' + '<span>' + V.text('momentDocs') + '</span>' + (offer ? '<small>' + V.text('docsHint') + '</small>' : '') + '</a>' +
        '<a class="btn" id="pilot-moment-accident" href="' + window.Radha.esc(serviceLink('06')) + '">' + V.text('momentAccident') + '</a>' +
        '</div></section>'
      : '';

    const result = showResult
      ? '<section class="pilot-offer-result" id="pilot-a04-panel" aria-labelledby="pilot-a04-title">' +
        '<p class="pilot-question-label">' + V.text('firstQuestion') + ' <span class="tag">' + V.text('freeBadge') + '</span></p>' +
        '<h2 id="pilot-a04-title" tabindex="-1">' + V.text('a04Question') + '</h2>' +
        (offer ? '<p><strong>' + V.text('planFollowOffer') + '</strong></p>' + V.benefits() : '') +
        (offer ? V.planPrice(true) : '') +
        '<div class="pilot-value-actions">' +
        (offer ? V.link(priceHref, 'terms', true) : V.link(serviceLink('02'), 'continueFree', true)) +
        '<a class="btn" id="pilot-back-choices" href="' + window.Radha.esc(backChoicesUrl.pathname + backChoicesUrl.search + backChoicesUrl.hash) + '">' + V.text(fromCase ? 'backCase' : 'backChoices') + '</a>' +
        '</div></section>'
      : '';

    // #135 verdikti (GAZ135, 2026-12-09): ballina e pilotit me ftesa sipas verdict.md, mbi guaskën e Gemini-t.
    if (showValue && window.V135) {
      return '<div class="role-entry">' + (referral ? '<p class="pilot-value-eyebrow" data-pilot-referral>' + V.text('referred') + '</p>' : '') + window.V135.hero() +
        '<div class="goals">' +
        '<section class="card goal-office"><h2>' + t('officeTitle') + '</h2>' + p('officeIntro') + p('hours') + button('#help', 'office') + '</section>' +
        '<section class="card goal-triage"><h2>' + t('guidance') + '</h2>' + p('guidanceIntro') +
        '<nav class="pick" aria-label="' + t('guidance') + '">' + Object.keys(guides).filter(key => key !== 'flight' && !(key === 'home' && (new URLSearchParams(location.search).has('r5') || new URLSearchParams(location.search).has('r6') || new URLSearchParams(location.search).has('r7') || new URLSearchParams(location.search).has('r8') || new URLSearchParams(location.search).has('r9') || new URLSearchParams(location.search).has('r10') || new URLSearchParams(location.search).has('r11') || new URLSearchParams(location.search).has('r12') || new URLSearchParams(location.search).has('r13') || new URLSearchParams(location.search).has('r14') || new URLSearchParams(location.search).has('r15') || new URLSearchParams(location.search).has('r16') || new URLSearchParams(location.search).has('r17')))).map(key =>
          '<a href="' + (key === 'car' ? window.Radha.esc(serviceLink('06')) : key === 'greencard' ? 'green-card-shkup.html?loc=' + encodeURIComponent(window.Radha.contentLocale()) : '#' + key) + '"><span class="tile" data-icon="' + (key === 'greencard' ? 'card' : key) + '"></span><span>' + (key === 'greencard' ? window.V135.T.gcPublic : t(key)) + '</span><span data-icon="next"></span></a>').join('') +
        '</nav></section>' +
        '<section class="card goal-member"><h2>' + t('account') + '</h2>' +
        '<div class="pair">' + button(route('member-join.html', 'signin'), 'signin', true) + button(window.Radha.esc(A.href('member-join.html', 'price', { offer: 'synthetic' })), 'terms') + '</div></section>' +
        '</div>' + emergency() + '<img class="role-entry-photo" src="assets/rruga-prane-liqenit.webp" width="1160" height="773" alt=""></div>';
    }
    return '<div class="role-entry"><header class="public-intro pilot-value-hero" data-pilot-value-surface="' +
      (referral ? 'referral' : 'public') + '"><h1 id="h" tabindex="-1" class="display">' + title + '</h1>' +
      (!showValue ? p('lead') : '') +
      (showValue && !showResult ? V.caseCard({ offer, actionHref: caseHref }) : '') +
      (referral && showValue ? '<p class="pilot-value-eyebrow" data-pilot-referral>' + V.text('referred') + '</p>' : '') +
      result + selector + V.protection() +
      (showValue && !showResult ? '<div class="pilot-case-more">' + V.caseDetails() + '</div>' : '') +
      (offer && showValue && !showResult ? '<p class="pilot-readiness">' + V.text('readiness') + '</p>' : '') +
      '</header><div class="goals">' +
      '<section class="card goal-office"><h2>' + t('officeTitle') + '</h2>' + p('officeIntro') + p('hours') + button('#help', 'office') + '</section>' +
      '<section class="card goal-triage"><h2>' + t('guidance') + '</h2>' + p('guidanceIntro') +
      '<nav class="pick" aria-label="' + t('guidance') + '">' + Object.keys(guides).map(key =>
        '<a href="' + (key === 'car' && published ? window.Radha.esc(serviceLink('06')) : key === 'greencard' ? 'green-card-shkup.html?loc=' + encodeURIComponent(window.Radha.contentLocale()) : '#' + key) + '"><span class="tile" data-icon="' + (key === 'greencard' ? 'card' : key) + '"></span><span>' + t(key) + '</span><span data-icon="next"></span></a>').join('') +
      '</nav></section>' +
      '<section class="card goal-member"><h2>' + t('account') + '</h2>' +
      '<div class="pair">' + button(route('member-join.html', 'signin'), 'signin', true) + button(priceHref, 'pricing') + '</div></section>' +
      '</div>' + emergency() + '<img class="role-entry-photo" src="assets/rruga-prane-liqenit.webp" width="1160" height="773" alt=""></div>';
  }

  function guidance() {
    if (window.V135) return '<div class="v135">' + window.V135.shelf(false).replace('<h2 id="v135-shelf-t">', '<h1 id="h" tabindex="-1" class="page">').replace(/<\/h2>/, '</h1>') + '</div>';
    const published = V.isPublished(new URLSearchParams(location.search));
    const services = published ? [
      ['06', 'helpNow', 'sos'],
      ['01', 'guidance01', 'car'],
      ['02', 'guidance02', 'other']
    ] : [];
    const links = services.map(([id, label, icon]) =>
      '<a href="' + window.Radha.esc(serviceLink(id)) + '"><span class="tile" data-icon="' + icon +
      '"></span><span>' + t(label) + '</span><span data-icon="next"></span></a>');
    return heading('guidanceListTitle') + '<p>' + t('guidanceIntro') + '</p>' +
      '<nav class="pick" aria-label="' + t('guidanceListTitle') + '">' + links.join('') +
      '<a href="green-card-shkup.html?loc=' + encodeURIComponent(window.Radha.contentLocale()) +
      '"><span class="tile" data-icon="card"></span><span>' + t('greencard') + '</span><span data-icon="next"></span></a></nav>' +
      p('limits') + '<p>' + button('public-services.html?loc=' + encodeURIComponent(window.Radha.contentLocale()), 'partners', false) + '</p>';
  }

  const views = {
    entry: () => entry(),
    demo: () => window.V135 ? window.V135.demo() : entry(),
    ...Object.fromEntries(svcStates.map(st => [st, () => window.V135.sheet(st.slice(2), false)])),
    referral: () => entry(true),
    guidance,
    help: () => (window.V135 && window.V135.r17 && window.V135.r17() && window.V135.helpView)
      ? window.V135.helpView()
      : heading('office') + '<section class="card flow">' + p('officeIntro') + p('hours') +
        '<p class="hint">' + t('samplePhone') + '</p></section>',
    privacy: () => heading('privacy') + p('draft') + '<section class="card flow">' +
      p('privacyData') + p('privacySharing') + p('privacyRights') + '</section>',
    terms: () => heading('terms') + p('draft') + '<section class="card flow">' + p('termsService') + p('termsCase') + '</section>'
  };

  function mount(main) {
    const R = window.Radha;
    window.STATES = states.map(id => ({ id }));
    window.RADHA_TRANSLATED_VIEWS = states;
    window.I18N = {};
    ['sq', 'mk', 'en'].forEach((language, index) => {
      window.I18N[language] = Object.fromEntries(Object.entries(copy).map(([key, variants]) => [key, variants[index]]));
    });
    function render(focus) {
      const state = resolveState(location.hash.slice(1));
      document.body.dataset.localeView = state;
      document.body.dataset.view = state;
      const root = main.closest('.pub');
      const r17 = !!(window.V135 && window.V135.r17 && window.V135.r17());
      const r17Home = r17 && state === 'home'; /* R17: «Dëm në banesë» hap udhëzimin ekzistues #home, me kthimin e emërtuar sipas origjinës */
      const isEntry = state === 'entry' || state === 'referral' || state === 'demo' || svcStates.includes(state);
      root.classList.toggle('pub-entry', isEntry);
      root.classList.toggle('pub-guide', Object.hasOwn(guides, state));
      main.innerHTML = (views[state] ? views[state]() : '<article class="public-guide' + (r17Home ? ' v135' : '') + '">' + (r17Home ? window.V135.backLink() : '') + heading(state === 'greencard' ? 'diasporaTitle' : r17Home ? 'homeDwelling' : state) +
        (guides[state].length === 1 ? p(guides[state][0]) : '<ol class="do">' + guides[state].map(key => '<li>' + p(key) + '</li>').join('') + '</ol>') +
        p('limits') + (state === 'greencard' ? '<div class="pair">' + button('green-card-shkup.html?loc=' + encodeURIComponent(window.Radha.contentLocale()), 'diasporaCta', true) + button('#help', 'office') + '</div>' : button('#help', 'office', true)) + '</article>') +
        (isEntry || r17Home ? '' : '<p><a href="#entry">' + t('entry') + '</a></p>') + (state === 'demo' || svcStates.includes(state) ? '' : footer());
      const header = document.querySelector('.m-top');
      header.querySelector('.wordmark').href = '#entry';
      const login = header.querySelector('a[data-icon="person"]');
      login.href = A.href('member-join.html', 'signin');
      login.setAttribute('aria-label', t('signin'));
      let loginLabel = login.querySelector('.pilot-top-login-label');
      if (!loginLabel) {
        loginLabel = document.createElement('span');
        loginLabel.className = 'pilot-top-login-label';
        Array.from(login.childNodes).filter(node => node.nodeType === Node.TEXT_NODE).forEach(node => node.remove());
        login.append(loginLabel);
      }
      loginLabel.textContent = t('signin');
      R.hydrate(main);
      R.applyLocale();
      const helpNow = header.querySelector('[data-public-help-now]');
      const showHelp = V.isPublished(new URLSearchParams(location.search));
      helpNow.href = showHelp ? serviceLink('06') : '#help';
      const label = helpNow.querySelector('span');
      label.textContent = t(showHelp ? 'helpNow' : 'office');
      const dock = document.querySelector('nav.ng-pwa-dock');
      if (dock) {
        const activeView = svcStates.includes(state) || r17Home ? (window.__v135from === 'guidance' ? 'guidance' : 'entry') : isEntry ? 'entry' : state;
        dock.querySelectorAll('a').forEach(anchor => {
          if (new URL(anchor.href).hash === '#' + activeView) anchor.setAttribute('aria-current', 'page');
          else anchor.removeAttribute('aria-current');
        });
      }
      const title = main.querySelector('h1');
      R.title(title.textContent + ' · ' + t('prototype'), false);
      if (!focus) return;
      const params = new URLSearchParams(location.search);
      const returned = V.matches(params, 'returnMoment', 'offer') && main.querySelector('#pilot-moment-offer');
      const returnedCase = V.matches(params, 'returnMoment', 'case') && main.querySelector('.pilot-case-action a');
      const fromDemo = (render.lastState === 'demo' && main.querySelector('[data-v135-demo]')) ||
        ((svcStates.includes(render.lastState) || (r17 && render.lastState === 'home')) && (state === 'entry' || state === 'guidance') && main.querySelector('[data-v135-svc="' + (render.lastState === 'home' ? 'home' : render.lastState.slice(2)) + '"]'));
      const target = fromDemo || returnedCase || returned || main.querySelector('#pilot-a04-title') || title;
      target.focus();
    }
    const wrapped = render;
    render = function (focus) { const state = resolveState(location.hash.slice(1)); const sheetLike = svcStates.includes(state) || (state === 'home' && !!(window.V135 && window.V135.r17 && window.V135.r17())); if (state !== 'demo' && window.V135) window.V135.resetDemo(); if (sheetLike && (render.lastState === 'entry' || render.lastState === 'guidance')) window.__v135from = render.lastState; else if (!sheetLike) window.__v135from = null; wrapped(focus); render.lastState = state; };
    if (window.V135) window.V135.bindDemo(main, () => wrapped(false));
    window.addEventListener('hashchange', () => render(true));
    window.RadhaRerender = () => render(false);
    const entryParams = new URLSearchParams(location.search);
    render(V.matches(entryParams, 'incident', 'offer') || V.matches(entryParams, 'returnMoment', 'offer') || V.matches(entryParams, 'returnMoment', 'case'));
  }

  window.RadhaPilotPublic = { mount, resolveState };
})();
