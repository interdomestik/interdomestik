(function () {
  'use strict';

  const main = document.querySelector('main');
  const params = new URLSearchParams(location.search);
  const cookiesKey = 'radha:demo:cookie-preferences';
  const surveyKey = 'radha:demo:satisfaction-submitted';
  const businessKey = 'radha:demo:business-interest';
  const content = {
    terms: [
      'Kushtet e anëtarësisë',
      ['Çfarë përfshin anëtarësia', 'Shërbimi përfshin orientimin dhe asistencën sipas planit të regjistruar. Periudha dhe shërbimet e planit shfaqen te Anëtarësia.'],
      ['Si hapet një rast', 'Paraqitni kërkesën nga llogaria. Për veprime ndaj një pale të tretë, zyra ju njofton çfarë autorizimi nevojitet.'],
      ['Pagesa, afati dhe anulimi', 'Data e fillimit dhe përfundimit shfaqen pranë planit. Për pyetje rreth pagesës ose anulimit, kontaktoni zyrën.'],
      ['Ankesat dhe privatësia', 'Mund të paraqitni ankesë nga llogaria ose të kërkoni ndihmë te zyra. Njoftimi i privatësisë shpjegon përdorimin e të dhënave.']
    ],
    cookies: [
      'Cookies dhe zgjedhjet tuaja',
      ['Të domosdoshme', 'Mbajnë funksionimin bazë të faqes dhe zgjedhjen tuaj për cookies.'],
      ['Matja e përdorimit', 'Në këtë pamje prove mund të zgjidhni nëse dëshironi matje opsionale. Prototipi nuk dërgon të dhëna matjeje.'],
      ['Ndryshimi i zgjedhjes', 'Mund të ktheheni në këtë faqe dhe ta ndryshoni zgjedhjen për këtë shfletues.']
    ],
    refunds: [
      'Rimbursimet',
      ['Para kërkesës për rimbursim', 'Kontrolloni dëftesën dhe periudhën e regjistruar të anëtarësisë. Mbajeni gati referencën e pagesës.'],
      ['Paraqitja e kërkesës', 'Kontaktoni zyrën përmes kanalit të mbështetjes dhe tregoni referencën e pagesës. Mos dërgoni të dhënat e kartës.'],
      ['Çfarë ndodh më pas', 'Zyra ju njofton pasi ta shqyrtojë kërkesën dhe t’ju konfirmojë hapat e mëtejshëm. Anulimi i anëtarësisë dhe kërkesa për rimbursim trajtohen veçmas.']
    ]
  };
  const partners = [
    { category: 'automjete', title: 'Servisi i provës', label: 'Automjete', detail: 'Kontroll teknik me termin të rezervuar.' },
    { category: 'sigurime', title: 'Zyra e provës për sigurime', label: 'Sigurime', detail: 'Orientim për dokumentacionin e policave.' },
    { category: 'sherbime', title: 'Qendra e provës për shërbime', label: 'Shërbime', detail: 'Ndihmë me dokumentet dhe përgatitjen e kërkesës.' }
  ];
  const stats = {
    month: ['83', '71', '9 orë'],
    quarter: ['250', '217', '10 orë']
  };

  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function save(key, value) {
    localStorage.setItem(key, value);
  }

  function isOnlyValue(key, expected) {
    const values = params.getAll(key);
    return values.length === 1 && values[0] === expected;
  }

  function hasBusinessReceipt() {
    try {
      return sessionStorage.getItem(businessKey) === 'po';
    } catch {
      return false;
    }
  }

  function isSurveyScore(value) {
    return typeof value === 'string' && /^(?:[0-9]|10)$/.test(value);
  }

  function hasSurveyResponse(value) {
    return value === 'po' || isSurveyScore(value);
  }

  async function saveFirstSurveyAnswer(score) {
    function saveIfUnanswered() {
      if (!hasSurveyResponse(localStorage.getItem(surveyKey))) save(surveyKey, score);
    }
    if (navigator.locks) await navigator.locks.request(surveyKey, saveIfUnanswered);
    else saveIfUnanswered();
  }

  function heading(title, description) {
    document.title = title + ' · Radha';
    return '<h1 class="page" tabindex="-1">' + title + '</h1>' +
      '<p class="lead">' + description + '</p>';
  }

  function hint(text) {
    return '<p class="hint">' + text + '</p>';
  }

  function legal(view) {
    const [title, ...sections] = content[view];
    const selected = read(cookiesKey);
    return heading(title, 'Draft për shqyrtim në prototip.') +
      '<div class="stack">' + sections.map(function (section) {
        return '<section class="card"><h2>' + section[0] + '</h2><p>' + section[1] + '</p></section>';
      }).join('') + '</div>' +
      (view === 'cookies'
        ? '<form class="flow card" id="cookie-form"><fieldset><legend>Zgjedhja për matjen opsionale</legend>' +
          '<label class="choice"><input type="radio" name="cookies" value="minimum" ' + (selected !== 'analytics' ? 'checked' : '') + '> Vetëm të domosdoshmet</label>' +
          '<label class="choice"><input type="radio" name="cookies" value="analytics" ' + (selected === 'analytics' ? 'checked' : '') + '> Lejo edhe matjen opsionale</label></fieldset>' +
          '<div><button class="btn btn-pri" type="submit">Ruaj zgjedhjen</button></div><p id="cookie-result" role="status"></p></form>'
        : '<p><a href="public.html#help">Kontakto zyrën</a> · <a href="public.html#privacy">Privatësia</a></p>');
  }

  function partnerCards(category) {
    return partners.filter(function (partner) {
      return category === 'all' || partner.category === category;
    }).map(function (partner) {
      return '<article class="card"><h2>' + partner.title + '</h2>' + hint(partner.label) + '<p>' + partner.detail + '</p></article>';
    }).join('');
  }

  function partnerPage() {
    return heading('Partnerët', 'Shfletoni shembujt sipas kategorisë.') +
      '<div class="field"><label for="partner-category">Kategoria</label><select id="partner-category">' +
      '<option value="all">Të gjitha</option><option value="automjete">Automjete</option><option value="sigurime">Sigurime</option><option value="sherbime">Shërbime</option></select></div>' +
      '<div class="stack" id="partner-results" aria-live="polite">' + partnerCards('all') + '</div>' +
      hint('Partnerët dhe përfitimet e paraqitura janë shembuj sintetikë.');
  }

  function statCards(period) {
    const data = stats[period] || stats.month;
    return '<dl class="kv card"><dt>Kërkesa të marra</dt><dd>' + data[0] + '</dd>' +
      '<dt>Kërkesa me përgjigje</dt><dd>' + data[1] + '</dd>' +
      '<dt>Koha mediane deri te përgjigjja e parë</dt><dd>' + data[2] + '</dd></dl>';
  }

  function statPage() {
    return heading('Statistikat e shërbimit', 'Tregues ilustrues. Shifrat janë sintetike.') +
      '<div class="field"><label for="stats-period">Periudha</label><select id="stats-period">' +
      '<option value="month">30 ditët e fundit</option><option value="quarter">90 ditët e fundit</option></select></div>' +
      '<div id="stats-results" aria-live="polite">' + statCards('month') + '</div>';
  }

  function business() {
    if (!isOnlyValue('faza', 'me-vone')) {
      return heading('Anëtarësia për kompani', 'Gjatë fazës së shërbimit me ftesë, kompanitë kontaktohen nga zyra.') +
        '<div class="note"><span data-mark="info"></span><div><b>Formulari publik është i mbyllur.</b></div></div>' +
        '<p><a class="btn btn-pri" href="public.html#help">Kontakto zyrën</a></p>';
    }
    const previous = hasBusinessReceipt();
    return heading('Interes për anëtarësi të kompanisë', 'Pamje prove për fazën e mëvonshme.') +
      '<form id="business-form" class="card flow">' +
      '<div class="field"><label for="company">Emri i kompanisë</label><input id="company" name="company" autocomplete="organization" required></div>' +
      '<div class="field"><label for="company-contact">Personi i kontaktit</label><input id="company-contact" name="contact" autocomplete="name" required></div>' +
      '<div class="field"><label for="company-email">Emaili i punës</label><input type="email" id="company-email" name="email" autocomplete="email" required></div>' +
      '<div class="field"><label for="company-phone">Telefoni</label><input type="tel" id="company-phone" name="phone" autocomplete="tel" required></div>' +
      '<div><button class="btn btn-pri" type="submit">Dërgo interesin sintetik</button></div>' +
      '<p id="business-result" role="status"' + (previous ? ' data-confirmed' : '') + '>' +
      (previous ? 'Kërkesa e mëparshme u regjistrua në simulim.' : '') + '</p></form>';
  }

  function survey() {
    if (!isOnlyValue('lidhje', 'prove-anketa')) {
      return heading('Lidhja e anketës nuk është e vlefshme', 'Përdorni lidhjen e anketës që keni marrë.') +
        '<p><a href="public.html#help">Kontakto zyrën</a></p>';
    }
    const savedScore = read(surveyKey);
    if (hasSurveyResponse(savedScore)) {
      return heading('Faleminderit për përgjigjen', 'Kjo anketë prove është plotësuar.') +
        '<p><a href="public.html#entry">Kthehu te hyrja publike</a></p>';
    }
    return heading('Si ishte përvoja juaj?', 'Anketë sintetike për shërbimin.') +
      '<form id="survey-form" class="card flow"><div class="field"><label for="survey-score">Sa gjasa ka të na rekomandoni?</label>' +
      '<select id="survey-score" name="score" aria-describedby="survey-scale" required><option value="">Zgjidhni nga 0 deri në 10</option>' +
      Array.from({ length: 11 }, function (_, score) { return '<option>' + score + '</option>'; }).join('') +
      '</select><p class="hint" id="survey-scale">0 do të thotë aspak e mundshme dhe 10 shumë e mundshme.</p></div>' +
      '<div class="field"><label for="survey-comments">Çfarë mund të përmirësojmë? (opsionale)</label><textarea id="survey-comments" aria-describedby="survey-comments-hint" maxlength="500" rows="3"></textarea>' +
      '<p class="hint" id="survey-comments-hint">Në këtë provë ruhet vetëm vlerësimi. Komenti nuk ruhet dhe nuk dërgohet.</p></div>' +
      '<div><button class="btn btn-pri" type="submit">Dërgo përgjigjen</button></div><p id="survey-result" role="status"></p></form>';
  }

  const pages = { partners: partnerPage, stats: statPage, business, survey };
  const states = ['partners', 'stats', 'business', 'survey', 'terms', 'cookies', 'refunds'];
  window.STATES = states.map(function (id) { return { id }; });

  function render(focus) {
    const view = location.hash.slice(1) || 'partners';
    main.innerHTML = Object.hasOwn(content, view) ? legal(view) :
      (Object.hasOwn(pages, view) ? pages[view] : partnerPage)();
    Radha.hydrate(main);
    if (focus) main.querySelector('h1').focus();
  }

  main.addEventListener('change', function (event) {
    if (event.target.id === 'partner-category') {
      main.querySelector('#partner-results').innerHTML = partnerCards(event.target.value);
    }
    if (event.target.id === 'stats-period') {
      main.querySelector('#stats-results').innerHTML = statCards(event.target.value);
    }
  });

  main.addEventListener('input', function (event) {
    const form = event.target.form;
    if (form?.id !== 'business-form') return;
    const result = form.querySelector('#business-result[data-confirmed]');
    if (result) {
      result.removeAttribute('data-confirmed');
      result.textContent = '';
    }
  });

  main.addEventListener('submit', async function (event) {
    event.preventDefault();
    const form = event.target;
    if (form.id === 'cookie-form') {
      const result = main.querySelector('#cookie-result');
      try {
        save(cookiesKey, new FormData(form).get('cookies'));
        result.textContent = 'Zgjedhja u ruajt në këtë shfletues.';
      } catch {
        result.textContent = 'Zgjedhja nuk u ruajt. Provojeni përsëri.';
      }
    }
    if (form.id === 'business-form') {
      const result = main.querySelector('#business-result');
      try {
        sessionStorage.setItem(businessKey, 'po');
        form.reset();
        result.setAttribute('data-confirmed', '');
        result.textContent = 'Kërkesa u regjistrua në simulim.';
      } catch {
        result.removeAttribute('data-confirmed');
        result.textContent = 'Kërkesa nuk u ruajt. Të dhënat janë ende këtu. Provojeni përsëri.';
      }
    }
    if (form.id === 'survey-form') {
      const score = new FormData(form).get('score');
      const submit = form.querySelector('[type="submit"]');
      if (!isSurveyScore(score) || submit.disabled) return;
      submit.disabled = true;
      try {
        await saveFirstSurveyAnswer(score);
        if (form.isConnected) render(true);
      } catch {
        form.querySelector('#survey-result').textContent = 'Përgjigjja nuk u ruajt. Provojeni përsëri.';
      } finally {
        submit.disabled = false;
      }
    }
  });

  document.querySelector('#public-services-skip').addEventListener('click', function (event) {
    event.preventDefault();
    main.focus();
  });
  window.addEventListener('hashchange', function () { render(true); });
  window.addEventListener('storage', function (event) {
    const form = main.querySelector('#survey-form');
    if (form && event.key === surveyKey && hasSurveyResponse(read(surveyKey))) {
      render(form.contains(document.activeElement));
    }
  });
  render(false);
})();
