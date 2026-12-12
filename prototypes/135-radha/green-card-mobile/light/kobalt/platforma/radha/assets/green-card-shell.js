/* Connected prototype shell. A selected role is a reviewer fixture, never a login. */
window.GreenCardViews = window.GreenCardViews || {};
(function () {
  'use strict';

  const trial = window.GreenCardTrial;
  const R = window.Radha;
  const F = R.F;
  const esc = R.esc;
  const views = window.GreenCardViews;
  const main = document.getElementById('gc-main');
  const view = document.getElementById('gc-view');
  const feedback = document.getElementById('gc-feedback');
  const header = document.getElementById('gc-header');
  const workNavigation = document.getElementById('gc-work-nav');
  const query = new URLSearchParams(location.search);
  const hasExplicitRole = query.has('role');
  const requestedRole = query.get('role') || 'member';
  const role = Object.hasOwn(trial.actors, requestedRole) ? requestedRole : '';
  const defaults = { agent: trial.sourceRef, member: trial.caseRef, staff: '', admin: trial.caseRef, manager: '' };
  const ref = query.getAll('ref').length > 1 ? 'invalid' : query.get('ref') ?? defaults[role];
  let lang = locale(query.get('loc'));
  let busy = false;

  function locale(value) {
    if (!value) {
      const fallbackLoc = window.Radha && typeof window.Radha.contentLocale === 'function'
        ? window.Radha.contentLocale()
        : 'sq';
      return ['sq', 'mk', 'en', 'sr'].includes(fallbackLoc) ? fallbackLoc : 'sq';
    }
    return ['sq', 'mk', 'en', 'sr'].includes(value) ? value : 'en';
  }

  const translate = (sq, mk, en, sr) => ({ sq, mk, en, sr }[lang] || en);
  const labels = {
    agent: ['Agjenti', 'Агент', 'Agent', "Agent"],
    staff: ['Stafi', 'Канцеларија', 'Office staff', "Osoblje kancelarije"],
    member: ['Anëtari', 'Член', 'Member', "Član"],
    manager: ['Menaxheri i degës', 'Раководител', 'Branch manager', "Rukovodilac poslovnice"],
    admin: ['Administratori', 'Администратор', 'Administrator', "Administrator"]
  };
  const phases = {
    new: ['Në pritje të referimit', 'Се чека упатување', 'Awaiting referral', "Čeka se upućivanje"],
    referred: ['Referimi u mor nga zyra', 'Упатувањето е примено', 'Referral received by the office', "Kancelarija je primila upućeni predmet"],
    assigned: ['Në shqyrtim nga zyra', 'Канцеларијата го разгледува', 'Under office review', "Kancelarija razmatra predmet"],
    'awaiting-document': ['Në pritje të dokumenteve', 'Се чекаат документи', 'Awaiting documents', "Čekaju se dokumenti"],
    'awaiting-register': ['Dokumentet u morën', 'Документите се примени', 'Documents received', "Dokumenti su primljeni"],
    'waiting-reply': ['Në pritje të përgjigjes', 'Се чека одговор', 'Awaiting a reply', "Čeka se odgovor"],
    'follow-up': ['Përgjigjja erdhi · në ndjekje', 'Примен одговор · следење', 'Reply received · follow-up', "Odgovor je primljen · praćenje"],
    closed: ['Ndjekja u përfundua', 'Следењето е завршено', 'Follow-up complete', "Praćenje je završeno"]
  };
  const failures = {
    denied: ['Ky veprim është jashtë qasjes së këtij profili.', 'Ова дејство е надвор од пристапот на профилот.', 'This action is outside this profile’s access.', "Ovaj profil nema pristup toj radnji."],
    order: ['Kryeni hapin paraprak të rastit dhe provoni përsëri.', 'Завршете го претходниот чекор и обидете се повторно.', 'Complete the prior case step and try again.', "Završite prethodni korak u predmetu i pokušajte ponovo."],
    fields: ['Plotësoni fushat e kërkuara me të dhëna sintetike.', 'Пополнете ги задолжителните полиња со синтетички податоци.', 'Complete the required fields with synthetic data.', "Popunite obavezna polja sintetičkim podacima."],
    injury: ['Rastet me lëndime janë jashtë këtij ushtrimi të pilotit.', 'Предметите со повреди се надвор од оваа пилотска вежба.', 'Injury cases are outside this pilot rehearsal.', "Predmeti sa povredama su izvan ove pilot-probe."],
    date: ['Shënoni një datë të vlefshme për këtë hap.', 'Внесете важечки датум за овој чекор.', 'Enter a valid date for this step.', "Unesite važeći datum za ovaj korak."],
    document: ['Zgjidhni një dokument që zyra e ka marrë për këtë rast.', 'Изберете документ што канцеларијата го примила за овој предмет.', 'Choose a document the office received for this case.', "Izaberite dokument koji je kancelarija primila za ovaj predmet."],
    authority: ['Dërgesa kërkon marrëveshjen dhe autorizimin e vlefshëm të kontrolluar për këtë rast.', 'За испраќање се потребни важечки договор и проверено полномошно.', 'Outbound correspondence requires the checked, current agreement and authority for this case.', "Za odlaznu prepisku potrebni su provereni i važeći ugovor i punomoćje za ovaj predmet."],
    authorityChanged: ['Autorizimi ka ndryshuar. Rifreskoni regjistrin para se të vazhdoni.', 'Полномошното е променето. Освежете го регистарот пред да продолжите.', 'Authority changed. Refresh the register before continuing.', "Punomoćje se promenilo. Osvežite registar pre nastavka."],
    authorityDuplicate: ['Ky dokument dhe version janë në historik. Regjistroni dokumentin ose versionin e ri.', 'Овој документ и верзија се во историјата. Внесете го новиот документ или верзија.', 'This document and version are in the history. Record the new document or version.', "Ovaj dokument i njegova verzija već su u istoriji. Evidentirajte novi dokument ili novu verziju."],
    recipientDocument: ['Autorizimi i kësaj dosjeje nuk e lejon dokumentin e zgjedhur për këtë marrës.', 'Полномошното за овој предмет не го дозволува избраниот документ за овој примач.', 'The authority for this case does not permit the selected document for this recipient.', "Ovlašćenje za ovaj predmet ne dozvoljava izabrani dokument za ovog primaoca."],
    sharing: ['Për dokumentet duhet një bazë e vlefshme e ndarjes dhe konfirmimi i stafit.', 'За документите се потребни важечка основа за споделување и потврда од вработениот.', 'The documents require a current sharing basis and staff attestation.', "Za dokumente su potrebni važeći osnov za deljenje i potvrda osoblja."],
    read: ['Të dhënat lokale nuk u lexuan. Provojeni përsëri.', 'Локалните податоци не се вчитаа. Обидете се повторно.', 'Local records could not be read. Try again.', "Lokalni podaci nisu mogli da se učitaju. Pokušajte ponovo."]
  };
  const fallback = ['Ruajtja e provës nuk u konfirmua. Kontrolloni gjendjen para riprovës.',
    'Зачувувањето на пробата не е потврдено. Проверете ја состојбата пред повторување.',
    'The rehearsal save was not confirmed. Check the status before retrying.', "Čuvanje u probi nije potvrđeno. Proverite stanje pre nego što pokušate ponovo."];

  function href(nextRole, nextRef = defaults[nextRole]) {
    const params = new URLSearchParams({ role: nextRole, loc: lang });
    if (nextRef) params.set('ref', nextRef);
    return 'green-card-shkup.html?' + params;
  }

  function badge(wp) {
    const code = String(wp);
    return '<span class="gc-simulated">' + translate('E simuluar', 'Симулација', 'Simulated', "Simulacija") +
      ' · ' + esc(code.startsWith('WP') ? code : 'WP-' + code) + '</span>';
  }

  const helper = {
    translate, esc, href, badge,
    date: value => value ? F.el(value, lang) : '–',
    stamp: value => value ? F.el(value, lang, 'dateTime') : '–',
    status: key => translate(...(phases[key] || phases.new))
  };

  function drawHeader(open = false) {
    const language = translate('Gjuha', 'Јазик', 'Language', "Jezik");
    const more = translate('Më shumë', 'Повеќе', 'More', "Više");
    const pilot = translate('Piloti në Shkup', 'Пилотот во Скопје', 'Skopje pilot', "Pilot u Skoplju");
    const journey = translate('Green Card', 'Зелена карта', 'Green Card', "Zelena karta");
    const current = esc(hasExplicitRole ? href(role || 'member', ref) : 'green-card-shkup.html?loc=' + lang);
    const pilotHref = 'rishikimi-stage6.html?loc=' + lang;
    const roleName = role ? translate(...labels[role]) : translate('Prova e zyrës', 'Проба на канцеларијата', 'Office rehearsal', "Proba rada kancelarije");
    header.innerHTML = '<div class="gc-bar-inner"><div class="gc-bar-brand">' +
      '<nav aria-label="' + translate('Rrjedha e provës', 'Пробна постапка', 'Rehearsal journey', "Tok probe") +
      '"><a class="gc-pilot-breadcrumb" href="' + pilotHref + '">' + pilot +
      '</a><a aria-current="page" href="' + current + '">' + journey + '</a></nav>' +
      '<span>' + esc(roleName) + (role ? ' · ' + esc(trial.actors[role]) : '') + '</span></div>' +
      '<details id="gc-more"' + (open ? ' open' : '') + '><summary class="btn btn-s">' +
      '<span class="stage6-more-icon" aria-hidden="true"><span></span><span></span><span></span></span>' + more + '</summary>' +
      '<div class="gc-options flow"><a class="gc-pilot-menu-link" href="' + pilotHref + '">' + pilot + '</a>' +
      '<div class="field"><label for="gc-language">' + language +
      '</label><select class="input" id="gc-language">' +
      [['sq', 'Shqip'], ['mk', 'Македонски'], ['en', 'English'], ['sr', 'Srpski']].map(([code, name]) => '<option value="' + code + '" lang="' + F.LANG[code] +
        '"' + (lang === code ? ' selected' : '') + '>' + name + '</option>').join('') + '</select></div>' +
      (hasExplicitRole ? '<nav aria-label="' + translate('Profilet e provës', 'Пробни профили', 'Rehearsal profiles', "Probni profili") + '">' +
      Object.keys(labels).map(key => '<a href="' + esc(href(key)) + '" data-gc-role="' + key + '"' +
        (key === role ? ' aria-current="page"' : '') + '>' + translate(...labels[key]) + '</a>').join('') +
      '</nav>' : '') + '</div></details></div>';
    document.documentElement.lang = F.LANG[lang];
    document.title = journey + " · " + pilot;
  }

  function drawWorkNavigation(access) {
    workNavigation.hidden = !access || role === 'member';
    if (workNavigation.hidden) {
      workNavigation.replaceChildren();
      return;
    }
    const l = translate;
    const office = 'zyra-role-shkup.html?' + new URLSearchParams({ role, loc: lang });
    const queue = 'zyra-shkup.html?' + new URLSearchParams({ view: 'queue', profile: 'drita', loc: lang });
    const overview = [office + '#overview', 'house', l('Përmbledhje', 'Преглед', 'Overview', "Pregled")];
    const greenCard = ['#gc-main', 'cases', l('Green Card', 'Зелена карта', 'Green Card', "Zelena karta")];
    const routes = {
      agent: [
        ['rishikimi-stage6.html?loc=' + lang, 'house', l('Piloti', 'Пилотот', 'Pilot', "Pilot")],
        ['#gc-main', 'cases', l('Referimi', 'Упатување', 'Referral', "Upućivanje")],
        ['#gc-agent-details', 'card', l('Vlefshmëria', 'Важност', 'Validity', "Važenje")],
      ],
      admin: [
        overview,
        ['#gc-external-register', 'list', l('Regjistri', 'Регистар', 'Register', "Registar")],
        ['#gc-authority', 'shield', l('Autorizimi', 'Полномошно', 'Authority', "Punomoćje")],
        ['#gc-followup', 'calendar', l('Ndjekja', 'Следење', 'Follow-up', "Praćenje")],
      ],
      staff: [
        [queue, 'list', l('Radha ime', 'Моја редица', 'My queue', "Moj red")],
        greenCard,
        ['#gc-staff-documents', 'folder', l('Dokumente', 'Документи', 'Documents', "Dokumenti")],
        ['#gc-staff-messages', 'msg', l('Mesazhe', 'Пораки', 'Messages', "Poruke")],
      ],
      manager: [overview, greenCard],
    };
    const links = routes[role].filter(([url]) => !url.startsWith('#') || document.getElementById(url.slice(1)));
    if (!links.some(([url]) => url.startsWith('#'))) links.push(greenCard);
    workNavigation.setAttribute('aria-label', l('Navigimi i punës', 'Работна навигација', 'Work navigation', "Radna navigacija"));
    workNavigation.innerHTML = links.map(([url, icon, label]) =>
      '<a href="' + esc(url) + '"><span data-icon="' + icon + '" class="tab-icon" aria-hidden="true"></span>' +
      '<span class="tab-label">' + esc(label) + '</span></a>').join('');
    R.hydrate(workNavigation);
    updateWorkNavigation();
  }

  function updateWorkNavigation() {
    const localLinks = [...workNavigation.querySelectorAll('a[href^="#"]')];
    const active = localLinks.find(link => link.hash === location.hash) || localLinks[0];
    for (const link of localLinks) {
      if (link === active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  function updateDocumentChoices(form, clearAttachments = false) {
    const allocation = form.querySelector('[data-gc-document-allocation]');
    if (allocation) {
      allocation.hidden = form.elements.recipientScope.value !== 'bureau-and-insurer';
      allocation.disabled = allocation.hidden;
      return;
    }
    const party = form.elements.party.value;
    let hasAttachments = false;
    for (const fields of form.querySelectorAll('[data-gc-documents-for]')) {
      const allowed = fields.dataset.gcDocumentsFor === party;
      fields.hidden = !allowed;
      fields.disabled = !allowed;
      hasAttachments ||= allowed;
      if (clearAttachments) {
        for (const box of fields.querySelectorAll('input[name="documents"]')) box.checked = false;
      }
    }
    const hint = form.querySelector('[data-gc-no-attachments]');
    if (hint) hint.hidden = !party || hasAttachments;
  }

  function syncDocumentForms() {
    for (const form of view.querySelectorAll('[data-gc-action="setAuthority"], [data-gc-action="outbound"]')) {
      updateDocumentChoices(form);
    }
  }

  function render() {
    try {
      const historyOpen = Boolean(view.querySelector('[data-gc-authority-history][open]'));
      const state = trial.read(role, ref);
      const renderer = ['agent', 'member'].includes(role) ? views.public : views.office;
      view.innerHTML = renderer({ role, lang, ref, state, helper });
      syncDocumentForms();
      if (historyOpen) view.querySelector('[data-gc-authority-history]')?.setAttribute('open', '');
      if (location.hash === '#gc-agent-details') view.querySelector('#gc-agent-details')?.setAttribute('open', '');
      view.dataset.gcReady = 'true';
      R.hydrate(view);
      drawWorkNavigation(state.access);
      const heading = view.querySelector('h1');
      if (heading) document.title = heading.textContent + ' · Green Card';
    } catch (_) {
      drawWorkNavigation(false);
      view.innerHTML = '<h1>' + translate('Rasti Green Card', 'Предмет Зелена карта', 'Green Card case', "Predmet Zelene karte") +
        '</h1><p role="alert">' + translate(...failures.read) + '</p>';
    }
  }

  function announce(message, error) {
    feedback.setAttribute('role', error ? 'alert' : 'status');
    feedback.dataset.gcEvent = String(Number(feedback.dataset.gcEvent || 0) + 1);
    feedback.hidden = false;
    feedback.textContent = message;
    feedback.focus();
  }

  function payloadFor(form, submitter) {
    const data = new FormData(form, submitter);
    const payload = Object.fromEntries(data);
    payload.language = lang;
    if (data.has('documents')) payload.documents = data.getAll('documents');
    return payload;
  }

  header.addEventListener('change', event => {
    if (event.target.id !== 'gc-language') return;
    const selector = 'input[name], select[name], textarea[name]';
    const draft = Array.from(view.querySelectorAll(selector), control => ({
      name: control.name, type: control.type, value: control.value, checked: control.checked
    }));
    lang = locale(event.target.value);
    query.set('loc', lang);
    history.replaceState(history.state, '', location.pathname + '?' + query + location.hash);
    drawHeader(true);
    render();
    view.querySelectorAll(selector).forEach((control, index) => {
      const previous = draft[index];
      if (previous?.name !== control.name || previous.type !== control.type) return;
      if (control.type === 'checkbox' || control.type === 'radio') control.checked = previous.checked;
      else control.value = previous.value;
    });
    syncDocumentForms();
    feedback.hidden = true;
    document.getElementById('gc-language').focus();
  });

  header.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const menu = event.target.closest('#gc-more[open]');
    if (!menu) return;
    menu.open = false;
    menu.querySelector('summary').focus();
  });

  workNavigation.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (!link || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const target = document.getElementById(link.hash.slice(1));
    if (!target) return;
    event.preventDefault();
    if (location.hash !== link.hash) history.pushState(history.state, '', link.hash);
    if (target instanceof HTMLDetailsElement) target.open = true;
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start', behavior: 'instant' });
    updateWorkNavigation();
  });

  main.addEventListener('change', event => {
    const control = event.target;
    const action = control.form?.dataset.gcAction;
    if (action === 'setAuthority' && control.name === 'recipientScope') updateDocumentChoices(control.form);
    if (action === 'outbound' && control.name === 'party') updateDocumentChoices(control.form, true);
  });

  main.addEventListener('submit', async event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.matches('[data-gc-action]')) return;
    event.preventDefault();
    if (busy) return;
    const payload = payloadFor(form, event.submitter);
    busy = true;
    feedback.hidden = true;
    form.setAttribute('aria-busy', 'true');
    try {
      await trial.run(role, ref, form.dataset.gcAction, payload);
      render();
      const message = ({
        setAuthority: ['Autorizimi u ruajt në historik.', 'Полномошното е зачувано во историјата.', 'Authority was saved in the history.', "Punomoćje je sačuvano u istoriji."],
        revoke: ['Autorizimi u tërhoq. Regjistrimet e mëparshme mbeten në historik.', 'Полномошното е повлечено. Претходните записи остануваат во историјата.', 'Authority was revoked. Earlier records remain in the history.', "Punomoćje je opozvano. Raniji zapisi ostaju u istoriji."],
      })[form.dataset.gcAction] || ['Veprimi i provës u ruajt.', 'Пробното дејство е зачувано.', 'Rehearsal action recorded.', "Probna radnja je evidentirana."];
      announce(translate(...message), false);
    } catch (error) {
      announce(translate(...(failures[error.code] || fallback)), true);
    } finally {
      form.removeAttribute('aria-busy');
      busy = false;
    }
  });

  main.addEventListener('focusin', event => {
    const target = event.target;
    if (!workNavigation.offsetHeight) return;
    const reveal = () => {
      if (document.activeElement !== target) return;
      const bounds = target.getBoundingClientRect();
      const top = getComputedStyle(header).position === 'sticky' ? header.getBoundingClientRect().bottom : 0;
      if (bounds.top < top || bounds.bottom > workNavigation.getBoundingClientRect().top) {
        target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      }
    };
    reveal();
    requestAnimationFrame(reveal);
  });
  window.addEventListener('storage', event => {
    if (event.key === trial.KEY && !document.activeElement?.closest('form[data-gc-action]')) render();
  });
  window.addEventListener('hashchange', updateWorkNavigation);
  const chromeSize = new ResizeObserver(() => {
    document.documentElement.style.setProperty('--gc-header-height', header.offsetHeight + 'px');
    document.documentElement.style.setProperty('--gc-dock-height', workNavigation.offsetHeight + 'px');
  });
  chromeSize.observe(header);
  chromeSize.observe(workNavigation);

  drawHeader();
  render();
})();
