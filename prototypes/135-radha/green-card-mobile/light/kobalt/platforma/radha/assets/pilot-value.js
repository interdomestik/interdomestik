/* Prototype only. SRS SVC-007/008, 012-014, 018-020 and CAS-002/006/007. */
(function () {
  'use strict';

  const copy = {
    sharedTitle: ['Një vlerësim i dytë mund të tregojë vlerën reale të dëmit tuaj.', 'Втора процена може да ја покаже вистинската вредност на вашата штета.'],
    referred: ['Keni ardhur nga një lidhje rekomandimi.', 'Дојдовте преку линк за препорака.'],
    v1Title: ['Vlerësim alternativ i dëmit', 'Алтернативна процена на штетата'],
    v2: ['Mësoni çfarë të dorëzoni para afatit.', 'Дознајте што да поднесете пред рокот.'],
    v3: ['Mbani provat dhe afatin e konfirmuar bashkë në dosje.', 'Во вашиот предмет ги имате и доказите и потврдениот рок.'],
    readiness: ['Nuk e dini kur do t’ju duhet. Me 20 € në vit jeni gati para se të nënshkruani.', 'Не знаете кога ќе ви затреба. Со 20 € годишно сте подготвени пред да потпишете.'],
    offerHint: ['Krahasojeni para se ta pranoni', 'Споредете ја пред да ја прифатите'],
    docsHint: ['Lista dhe afati në një vend', 'Списокот и рокот на едно место'],
    firstQuestion: ['Pyetja e parë për siguruesin', 'Првото прашање за осигурителот'],
    momentHeading: ['Zgjidhni situatën tuaj', 'Изберете ја вашата ситуација'],
    momentOffer: ['Më erdhi oferta', 'Добив понуда'],
    momentDocs: ['Nuk di çfarë të dorëzoj', 'Не знам што да поднесам'],
    momentAccident: ['Pata aksident · Ndihmë falas tani', 'Имав незгода · Бесплатна помош веднаш'],
    a04Question: ['A përfshihen të njëjtat pjesë dhe punë?', 'Дали се вклучени истите делови и истата работа?'],
    a04Title: ['Shihni rastin dhe një shembull', 'Видете го случајот и еден пример'],
    a04Detail: [
      'Shembull sintetik. Oferta 707,64 €. Tre preventiva fiktivë me të njëjtat pjesë, punë, monedhë dhe taksa: 821,46 €, 844,23 € dhe 870,24 €. Dallimet orientuese ndaj ofertës: 113,82 €, 136,59 € dhe 162,60 €. Pa dëme të fshehura. Vlerësim orientues, pa status zyrtar ose garanci pagese.',
      'Синтетички пример. Понуда 707,64 €. Три измислени предмер-пресметки со исти делови, работа, валута и даноци: 821,46 €, 844,23 € и 870,24 €. Ориентациски разлики во однос на понудата: 113,82 €, 136,59 € и 162,60 €. Без скриени оштетувања. Ориентациска процена, без официјален статус или гаранција за исплата.'
    ],
    caseTitle: ['Rast real nga Shkupi · kamion dhe gjysmërimorkio', 'Вистински случај од Скопје · камион и полуприколка'],
    caseHero: [
      'Siguruesi e vlerësoi gjysmërimorkion rreth 7.000 €. Pas vlerësimit alternativ, klienti raportohet se mori rreth 8.190 € për të dhe gjithsej rreth 25.870 € për kamionin dhe gjysmërimorkion.',
      'Осигурителот ја процени полуприколката на околу 7.000 €. По алтернативната процена, според податоците за случајот, клиентот добил околу 8.190 € за неа и вкупно околу 25.870 € за камионот и полуприколката.'
    ],
    caseRate: ['Shumat në euro janë të përafërta. Për prototipin u përdor kursi fiks 61,5 MKD për euro.', 'Износите во евра се приближни. За прототипот е користен фиксен курс од 61,5 МКД за евро.'],
    alternateProof: ['Vlerësim alternativ: ekspertizë e pavarur e dëmit nga provat tuaja, orientuese, jo vendim zyrtar.', 'Алтернативна процена: независно вештачење на штетата врз основа на вашите докази, ориентациско, без официјална одлука.'],
    caseAction: ['Kërko vlerësim alternativ', 'Побарај алтернативна процена'],
    membership: ['Anëtarësimi', 'Членство'],
    annual: ['20 € në vit', '20 € годишно'],
    annualDetail: ['Rreth 1,67 € në muaj. Paguhet një herë në vit.', 'Околу 1,67 € месечно. Се плаќа еднаш годишно.'],
    caseText: [
      'Vlerësimi alternativ ishte rreth 31.240 € për të gjithë rastin. Për kamionin ishte rreth 21.960 € dhe për gjysmërimorkion rreth 9.280 €. Regjistri fillestar i siguruesit për kamionin nuk kishte total.',
      'Алтернативната процена за целиот случај беше околу 31.240 €. За камионот беше околу 21.960 €, а за полуприколката околу 9.280 €. Првичниот запис на осигурителот за камионот немаше вкупен износ.'
    ],
    caseLabel: [
      'Sipas raportimit për rastin, pagesa shkoi në llogarinë e klientit. Interdomestik mori komisionin sipas marrëveshjes së atij rasti. Çdo rast është i ndryshëm.',
      'Според податоците за случајот, исплатата е на сметката на клиентот. Интердоместик ја доби провизијата според договорот за тој случај. Секој случај е различен.'
    ],
    a04Label: ['Shembull sintetik', 'Синтетички пример'],
    backChoices: ['Kthehu te zgjedhjet', 'Назад кон изборите'],
    backCase: ['Kthehu te rasti', 'Назад кон случајот'],
    planFollowOffer: ['Me këtë plan, merrni një vlerësim alternativ nga provat tuaja.', 'Со овој план, добијте алтернативна процена врз основа на вашите докази.'],
    p1: ['20 € në vit · rreth 1,67 € në muaj. Paguhet një herë në vit.', '20 € годишно · околу 1,67 € месечно. Се плаќа еднаш годишно.'],
    syntheticBadge: ['Regjistrim provë · pa pagesë', 'Пробна регистрација · без плаќање'],
    planScope: ['Kontroll orientues i ofertës dhe udhëzim për dokumentet e afatin.', 'Ориентациска проверка на понудата и упатство за документите и рокот.'],
    commissionTerms: ['Komisioni i përmendur i përket marrëveshjes së atij rasti. Prototipi i planit nuk përcakton normë apo rregulla komisioni.', 'Наведената провизија се однесува на договорот за тој случај. Планот во прототипот не утврдува стапка или правила за провизија.'],
    m1: ['Kontroll, udhëzim, dosje me prova.', 'Проверка, упатство, предмет со докази.'],
    a1: [
      'Krahasoni ofertën me dokumentet tuaja online, para se të vendosni nëse ju duhet takim.',
      'Споредете ја понудата со вашите документи онлајн, пред да одлучите дали ви треба средба.'
    ],
    p0: ['Për momentin oferta nuk është e konfirmuar.', 'Понудата во моментов не е потврдена.'],
    l1: ['Udhëzim orientues. Nuk garanton kompensim.', 'Ориентациско упатство. Не гарантира обесштетување.'],
    terms: ['Shihni planin dhe kushtet', 'Видете ги планот и условите'],
    continueFree: ['Vazhdoni me udhëzimin falas', 'Продолжете со бесплатното упатство'],
    freeBadge: ['Falas', 'Бесплатно'],
    planBadge: ['Me planin: kontrolloni ofertën tuaj me provat që keni.', 'Со планот: проверете ја понудата со доказите што ги имате.'],
  };

  // Copy from d0c3ac9 for the existing non-pilot locales.
  const otherCopy = {
    registrationTitle: ['What membership gives you.', 'Šta dobijate članstvom.'],
    terms: ['See the plan and terms', 'Pogledajte plan i uslove'],
    continueFree: ['See the free guidance', 'Pogledajte besplatno uputstvo'],
    p1: ['€20 a year for membership · synthetic example', '20 € godišnje za članstvo · sintetički primer'],
    l1: ['An indicative check. The guidance is not legal advice and does not guarantee compensation.', 'Orijentaciona provera. Uputstvo nije pravni savet i ne garantuje naknadu.'],
  };

  const language = () => window.Radha.contentLocale();
  const isPilotLocale = () => ['sq', 'mk'].includes(language());
  const text = key => isPilotLocale() ? copy[key][Number(language() === 'mk')] : otherCopy[key][Number(language() === 'sr')];
  const matches = (params, key, value) => params.getAll(key).length === 1 && params.get(key) === value;

  function isPublished(params) {
    const state = window.RadhaServiceCatalogue.release(params);
    return !state.pubInvalid && !state.wrongCountry &&
      (!params.has('pilot') || matches(params, 'pilot', 'shkup'));
  }

  // The synthetic plan is the only price fixture. It confers no membership or entitlement.
  function hasOffer(params) {
    if (!isPublished(params)) return false;
    return params.has('offer')
      ? matches(params, 'offer', 'synthetic')
      : matches(params, 'skenar', 'oferte-sintetike');
  }

  function isReferral(params) {
    return isPublished(params) && matches(params, 'ref', 'f14-synthetic-referral');
  }

  function link(href, label, primary = false) {
    return '<a class="btn' + (primary ? ' btn-pri' : '') + '" href="' + window.Radha.esc(href) + '">' + text(label) + '</a>';
  }

  function localReleaseHref(href, source) {
    const target = new URL(href, location.href);
    for (const key of ['country', 'pub']) {
      for (const value of source.getAll(key)) target.searchParams.append(key, value);
    }
    if (source.has('pilot') && !matches(source, 'pilot', 'shkup')) target.searchParams.set('pub', 'withdrawn');
    return target.pathname + target.search + target.hash;
  }

  function caseDetails() {
    return '<details data-pilot-a04><summary>' + text('a04Title') + '</summary>' +
      '<p data-r04-detail>' + text('caseText') + '</p><p>' + text('alternateProof') + '</p><p>' + text('caseRate') + '</p>' +
      '<h3>' + text('a04Label') + '</h3><p>' + text('a04Detail') + '</p></details>';
  }

  function caseCard({ offer, actionHref, plan = false }) {
    const price = offer ? '<p class="pilot-value-price">' + text('membership') + ' <strong>' +
      text('annual') + '</strong>' + (plan ? '<small>' + text('annualDetail') + '</small>' : '') + '</p>' +
      '<p class="pilot-price-demo">' + text('syntheticBadge') + '</p>' : '';
    return '<section class="pilot-case" data-value-fact="v1" aria-labelledby="pilot-case-heading">' +
      '<h2 id="pilot-case-heading">' + text('v1Title') + '</h2>' +
      '<p class="pilot-case-title">' + text('caseTitle') + '</p>' +
      '<div class="pilot-case-amount" aria-describedby="pilot-case-label">' +
      '<p class="pilot-case-delta">' + text('caseHero') + '</p>' + price +
      '<p class="pilot-case-label" id="pilot-case-label">' + text('caseLabel') + '</p></div>' +
      (offer ? '<p class="pilot-case-scope">' + text('planScope') + '</p>' : '') +
      (actionHref ? '<div class="pilot-case-action">' + link(actionHref, 'caseAction', true) + '</div>' : '') +
      (plan ? caseDetails() : '') + '</section>';
  }

  function benefits() {
    return '<ul class="pilot-value-facts"><li data-value-fact="v2">' + text('v2') +
      '</li><li data-value-fact="v3">' + text('v3') + '</li></ul>';
  }

  function planPrice(offer, { priceAlreadyShown = false } = {}) {
    if (!isPilotLocale()) return offer ? '<p class="pilot-value-price">' + text('p1') + '</p>' : '';
    if (!offer) return '<p class="pilot-value-price">' + text('p0') + '</p>';
    const price = priceAlreadyShown ? '' : '<p class="pilot-value-price"><strong>' + text('annual') + '</strong><small>' +
      text('annualDetail') + '</small></p><p class="pilot-price-demo">' + text('syntheticBadge') + '</p>';
    return '<div class="pilot-plan-value">' + price + '<p class="pilot-value-m1">' + text('m1') + '</p>' +
      '<p class="pilot-value-a1">' + text('a1') + '</p></div>';
  }

  function protection() {
    return '<p class="pilot-value-limit">' + text('l1') + '</p>';
  }

  window.RadhaPilotValue = {
    benefits, caseCard, caseDetails, hasOffer, isPilotLocale, isPublished, isReferral, link, localReleaseHref,
    matches, planPrice, protection, text
  };
})();
