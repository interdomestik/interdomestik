/* Shared by the two working design variants of the member's Asistenca screen. */
(function () {
  'use strict';

  const { labels, statusCopy, hasSerbian, release, reason, carry } = window.RadhaServiceCatalogue;
  const prototypeRoot = new URL('.', document.currentScript.src);

  const uiCopy = {
    sq: {
      introTitle: 'Jemi pranë jush në çdo hap',
      introBody: 'Zgjidhni situatën tuaj më poshtë për udhëzime të qarta dhe asistim të drejtpërdrejtë nga ekipi — pa hapur rast pa miratimin tuaj.',
      urgentTag: 'Prioritet · 24h e para',
      gClaim: 'Kërkesa & Dëmi në veturë',
      gHealth: 'Shëndeti, Ekspertiza & Përfitimet',
      gLegal: 'Përfaqësimi & Rruga ligjore',
      srNote: '',
      sub: {
        '06': 'Siguria në vendngjarje, fotot e para dhe kontakti me zyrën.',
        '01': 'Shihni cilat prova mund t’ju duhen dhe orientimin fillestar për bazën.',
        '02': 'Çfarë ndodh hap pas hapi dhe cilat janë afatet.',
        '04': 'Vlerësimi i dëmit të automjetit dhe si ta lexoni ofertën.',
        '03': 'Si t’i ruani raportet mjekësore me pëlqimin tuaj.',
        '05': 'Vlerësimi dhe dokumentimi për pasoja afatgjata.',
        '07': 'Kur nevojitet vlerësim teknik ose mjekësor i pavarur.',
        '08': 'Përfitimet dhe zbritjet aktive me kartelën tuaj digjitale.',
        '09': 'Si ju asistojmë nëse çështja shkon në procedurë gjyqësore.',
        '10': 'Kalimi i koordinuar i dosjes te avokati partner.'
      }
    },
    mk: {
      introTitle: 'Тука сме со вас на секој чекор',
      introBody: 'Изберете ја вашата ситуација подолу за јасни насоки и директна асистенција од тимот — без да се отвора предмет без ваша согласност.',
      urgentTag: 'Приоритет · први 24 часа',
      gClaim: 'Барање и штета на возило',
      gHealth: 'Здравје, вештачење и попусти',
      gLegal: 'Правна поддршка',
      srNote: '',
      sub: {
        '06': 'Безбедност на местото, први фотографии и контакт со канцеларијата.',
        '01': 'Проверете кои докази може да ви бидат потребни и почетните насоки за основата.',
        '02': 'Што следува чекор по чекор и кои се роковите.',
        '04': 'Проценка на штетата на возилото и преглед на понудата.',
        '03': 'Како да ги чувате медицинските извештаи со ваша согласност.',
        '05': 'Документирање и проценка за трајни последици.',
        '07': 'Кога е потребно независно техничко или медицинско вештачење.',
        '08': 'Активни попусти и придобивки со вашата дигитална картичка.',
        '09': 'Како ви помагаме ако предметот оди на судска постапка.',
        '10': 'Координирано предавање на предметот кај партнер адвокат.'
      }
    },
    en: {
      introTitle: 'We are with you at every step',
      introBody: 'Choose your situation below for clear guidance and direct team assistance — without opening a case unless you approve.',
      urgentTag: 'Priority · first 24h',
      gClaim: 'Claims & Vehicle Damage',
      gHealth: 'Health, Experts & Benefits',
      gLegal: 'Court & Legal Support',
      srNote: '',
      sub: {
        '06': 'Scene safety, first photos and reaching the office.',
        '01': 'See what evidence you may need and initial guidance on the basis.',
        '02': 'What happens step by step and what deadlines apply.',
        '04': 'Vehicle damage assessment and how to read the offer.',
        '03': 'How to keep medical reports with your explicit consent.',
        '05': 'Documentation and assessment for lasting injuries.',
        '07': 'When an independent technical or medical expert is needed.',
        '08': 'Active member discounts with your digital card.',
        '09': 'How we assist if the case moves to court review.',
        '10': 'Coordinated handoff of your file to partner counsel.'
      }
    },
    sr: {
      introTitle: 'Tu smo uz vas na svakom koraku',
      introBody: 'Izaberite situaciju ispod za jasna uputstva i direktnu asistenciju tima — bez otvaranja predmeta bez vašeg odobrenja.',
      urgentTag: 'Prioritet · prva 24h',
      gClaim: 'Zahtevi i šteta na vozilu',
      gHealth: 'Zdravlje, veštaci i pogodnosti',
      gLegal: 'Sudska i pravna podrška',
      srNote: '<p class="hint">Usluge bez srpskog prevoda otvaraju se na engleskom.</p>',
      sub: {
        '06': 'Bezbednost na mestu nezgode, prve fotografije i kontakt sa kancelarijom.',
        '01': 'Pogledajte koji dokazi vam mogu zatrebati i početne smernice o osnovu.',
        '02': 'Šta sledi korak po korak i koji su rokovi.',
        '04': 'Procena štete na vozilu i kako da pročitate ponudu.',
        '03': 'Kako da čuvate medicinske izveštaje uz vašu saglasnost.',
        '05': 'Dokumentovanje i procena za trajne posledice.',
        '07': 'Kada je potreban nezavisan tehnički ili medicinski veštak.',
        '08': 'Aktivni popusti i pogodnosti uz vašu digitalnu karticu.',
        '09': 'Kako asistencijom pomažemo ako predmet ide na sudski pregled.',
        '10': 'Koordinisana predaja predmeta partnerskom advokatu.'
      }
    }
  };

  window.renderMemberServiceCards = function (preferredLanguage) {
    const lang = Object.hasOwn(labels, preferredLanguage) ? preferredLanguage : 'en';
    const theme = 'light';
    const selected = document.documentElement.dataset.palette;
    const palette = 'kobalt';
    const words = labels[lang];
    const ui = uiCopy[lang] || uiCopy.en;
    const settings = release(new URLSearchParams(location.search));
    const params = carry(new URLSearchParams({ loc: lang, theme, palette, from: 'member' }), settings);
    if (window.RadhaVonesa?.enabled()) params.set('vonesa', '1');

    function renderCard(id, icon, urgent) {
      const unavailable = reason(id, settings);
      if (unavailable) return '';
      const serviceParams = new URLSearchParams(params);
      if (lang === 'sr' && !hasSerbian(id)) {
        serviceParams.set('loc', 'en');
        serviceParams.set('returnLoc', 'sr');
      }
      const subText = ui.sub[id] || '';
      const badge = urgent ? '<span class="svc-assist-badge">' + Radha.esc(ui.urgentTag) + '</span>' : '';
      return '<a class="card crow svc-member-entry' + (urgent ? ' svc-assist-urgent' : '') + '" data-member-service="' + id + '" data-service-state="available" href="' + Radha.esc(new URL('sherbimi-' + id + '/?' + serviceParams, prototypeRoot).href) +
        '"><span class="svc-assist-ico" data-icon="' + icon + '" aria-hidden="true"></span><span class="svc-assist-body">' +
        badge + '<b>' + Radha.esc(words[Number(id)]) + '</b>' +
        (subText ? '<span class="svc-assist-sub">' + Radha.esc(subText) + '</span>' : '') +
        '</span><span data-icon="next" aria-hidden="true"></span></a>';
    }

    const urgentHtml = renderCard('06', 'sos', true);
    const claimHtml = [['01', 'shield'], ['02', 'list'], ['04', 'car']].map(([id, icon]) => renderCard(id, icon, false)).join('');
    const healthHtml = [['03', 'injury'], ['05', 'perm'], ['07', 'expert'], ['08', 'discount']].map(([id, icon]) => renderCard(id, icon, false)).join('');
    const legalHtml = [['09', 'court'], ['10', 'briefcase']].map(([id, icon]) => renderCard(id, icon, false)).join('');

    const language = lang === preferredLanguage ? '' : ' lang="en"';
    return '<section class="svc-assist-wrap" aria-labelledby="svc-member-services"' + language + '>' +
      '<div class="card svc-assist-intro">' +
        '<h2 id="svc-member-services">' + Radha.esc(ui.introTitle) + '</h2>' +
        '<p class="muted">' + Radha.esc(ui.introBody) + '</p>' +
      '</div>' +
      ui.srNote +
      (urgentHtml ? '<div class="svc-assist-group">' + urgentHtml + '</div>' : '') +
      (claimHtml ? '<div class="svc-assist-group"><h3 class="svc-assist-group-title">' + Radha.esc(ui.gClaim) + '</h3><div class="stack-s">' + claimHtml + '</div></div>' : '') +
      (healthHtml ? '<div class="svc-assist-group"><h3 class="svc-assist-group-title">' + Radha.esc(ui.gHealth) + '</h3><div class="stack-s">' + healthHtml + '</div></div>' : '') +
      (legalHtml ? '<div class="svc-assist-group"><h3 class="svc-assist-group-title">' + Radha.esc(ui.gLegal) + '</h3><div class="stack-s">' + legalHtml + '</div></div>' : '') +
    '</section>';
  };
})();
