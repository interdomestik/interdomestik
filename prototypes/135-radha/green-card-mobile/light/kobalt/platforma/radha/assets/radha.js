/* Korniza e përbashkët e prototipit ("Drita Civile" · krejtësisht në shqip).
   Përfshin: shiritin e kontrolleve të provës, ndërrimin e gjuhës (aty ku ka I18N),
   listën e kujdesit me 12 pika, modelin e vlefshmërisë dhe modelin e pritjes së ndershme. */
(function () {
  var I = window.RadhaIcons, F = window.RadhaFormat;
  var KEY = 'radha-proto';
  /* Faza 5, Kalimi B: «mod» ndez ose fik mjetet e moderatorit (klasa .mod). «ph» është pamja e rishikuesit:
     ◇, çelësat e katalogut dhe shënimet e vendimeve (klasa .rv). Të dyja janë të ndezura në fillim. */
  var set = { yellow: 'full', nocolor: '0', ph: '0', mod: '0', locale: 'sq' };
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (saved.yellow === 'neutral') set.yellow = saved.yellow;
    if (saved.nocolor) set.nocolor = saved.nocolor;
    if (saved.ph) set.ph = saved.ph;
    if (saved.mod) set.mod = saved.mod;
    if (Object.hasOwn(F.LOCALE, saved.locale)) set.locale = saved.locale;
  } catch (e) { /* ruajtja mund të jetë e bllokuar */ }
  var Q = new URLSearchParams(location.search);
  var requestedLocale = Q.get('loc');
  var hasLocaleParameter = Object.hasOwn(F.LOCALE, requestedLocale);
  if (hasLocaleParameter) set.locale = requestedLocale;
  if (Q.get('kontroll')) { set.yellow = 'full'; set.nocolor = '0'; set.ph = '1'; set.mod = '1'; }
  function save() {
    if (Q.get('kontroll')) return;
    try { localStorage.setItem(KEY, JSON.stringify({ yellow: set.yellow, nocolor: set.nocolor, ph: set.ph, mod: set.mod, locale: set.locale })); } catch (e) { /* injoro */ }
  }
  function memberLanguageSurface() {
    var screen = document.body.dataset.screen || '';
    return /^member-|^public(?:-|$)|^sponsor-optout$/.test(screen) ||
      (screen === 'wp18-ekranet' && /^#aktiviz/.test(location.hash));
  }
  function contentLocale() {
    var view = document.body.dataset.localeView ||
      location.hash.slice(1) || (window.STATES && window.STATES[0].id);
    if (set.locale === 'sq') return 'sq';
    if (set.locale === 'sr' && document.body.dataset.screen === 'agent-workspace') return 'sr';
    if (window.RADHA_TRANSLATED_VIEWS?.includes(view)) {
      var preferred = window.I18N?.[set.locale];
      var english = window.I18N?.en;
      if (preferred && (!english || Object.keys(english).every(function (key) {
        return typeof preferred[key] === 'string' && preferred[key].trim();
      }))) return set.locale;
      if (english) return 'en';
    }
    var englishViews = window.RADHA_ENGLISH_VIEWS;
    return englishViews?.includes('*') || englishViews?.includes(view) ? 'en' : 'sq';
  }
  function communicationLocale() {
    if (set.locale === 'sr' && ['zyra-shkup', 'agent-workspace', 'staff-queue', 'staff-case', 'agjenti'].includes(document.body.dataset.screen)) return 'sr';
    return ['sq', 'mk', 'en'].includes(set.locale) ? set.locale : 'en';
  }
  function communicationLanguageSurface() {
    return ['agjenti', 'agent-workspace', 'admin-workspace', 'staff-case', 'staff-queue', 'briefing', 'kalimi-b', 'zyra-shkup'].includes(document.body.dataset.screen);
  }
  function communicationHref(href) {
    if (!hasLocaleParameter && set.locale === 'sq') return href;
    var url = new URL(href, location.href);
    if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return href;
    url.searchParams.set('loc', set.locale);
    return url.pathname.split('/').pop() + url.search + url.hash;
  }
  function apply() {
    var d = document.documentElement.dataset;
    d.yellow = set.yellow; d.nocolor = set.nocolor; d.ph = set.ph; d.mod = set.mod; d.variant = 'b';
    document.documentElement.lang = F.LANG[communicationLanguageSurface() ? communicationLocale() : contentLocale()] || 'sq';
  }
  apply();
  if (Q.get('capture') === '1') document.documentElement.dataset.capture = '1';

  var CARE_ITEMS = [
    'Anëtari nuk lihet kurrë të hamendësojë kush vepron dhe kur',
    '«U dorëzua / u dërgua / u pagua» shfaqet vetëm pas konfirmimit; rezultati i pasigurt quhet i panjohur',
    'Premtohet vetëm hapi ynë i radhës me afat; kurrë rezultati apo afati i palës së tretë',
    'Siguria vjen para çdo oferte (Ndihmë tani)',
    'Vështirësia pranohet para refuzimit; ofrohet gjithmonë një rrugë tjetër',
    'Një njeri është i arritshëm nga ky ekran («Ekipi i rastit»), në të njëjtin vend kudo',
    'Çdo premtim ndaj anëtarit ka një detyrë stafi me përgjegjës dhe afat',
    'Asnjë zbukurim pa vendim; asnjë premtim pa miratim (◇ = pret miratimin e pronarit)',
    'Ndjeshmëria ndaj traumës · siguria: asgjë nuk alarmon pa nevojë dhe asgjë e shkruar nuk humbet',
    'Ndjeshmëria ndaj traumës · besimi: ekrani thotë çfarë dimë, çfarë nuk dimë dhe kur kontrolluam së fundi',
    'Ndjeshmëria ndaj traumës · zgjedhja: anëtari mund të ndalet, të kapërcejë, të kthehet ose të zgjedhë rrugë tjetër',
    'Ndjeshmëria ndaj traumës · mos përsëritje: ajo që është dhënë nuk kërkohet përsëri'
  ];

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function baseUrl() {
    var sc = document.querySelector('script[src*="assets/radha.js"]');
    var s = sc ? sc.getAttribute('src') : '';
    return s.replace(/assets\/radha\.js.*$/, '');
  }

  function bar() {
    var B = baseUrl();
    var nStates = window.STATES ? window.STATES.length : 0;
    var pilotMemberScreen = ['member-home', 'member-case', 'member-documents', 'member-account'].includes(document.body.dataset.screen);
    var hideBar = pilotMemberScreen && Q.get('pilot') === 'shkup' && Q.get('controls') !== '1';
    var h = '<div class="proto" lang="sq" role="region" aria-label="Kontrollet e prototipit"' +
      (hideBar ? ' hidden' : '') + '>' +
      '<span class="proto-meta"><b data-proto-copy="0">PROTOTIP</b> · <a data-proto-copy="1" href="' + B + 'index.html">Të gjitha ekranet</a></span>' +
      '<details class="proto-box"><summary><span data-proto-copy="2">Rishikimi</span>' + (nStates ? ' (' + nStates + ')' : '') +
      (memberLanguageSurface() || communicationLanguageSurface() ? ' · <span data-proto-language>' + set.locale + '</span>' : '') + '</summary><div class="proto-panel" lang="sq">' +
      '<div class="proto-controls">' +
      '<fieldset><legend class="vh">Radha e anëtarit</legend><span>Radha e anëtarit:</span>' +
      ['full:E verdhë e zbehtë', 'neutral:Sfond neutral'].map(function (o) {
        var p = o.split(':');
        return '<label><input type="radio" name="proto-yellow" value="' + p[0] + '"' + (set.yellow === p[0] ? ' checked' : '') + '>' + p[1] + '</label>';
      }).join('') + '</fieldset>' +
      '<label><input type="checkbox" id="proto-nocolor"' + (set.nocolor === '1' ? ' checked' : '') + '>Pa ngjyrë</label>' +
      '<label><input type="checkbox" id="proto-ph"' + (set.ph === '1' ? ' checked' : '') + '>Shëno ◇ · pamja e rishikuesit</label>' +
      '<label><input type="checkbox" id="proto-mod"' + (set.mod === '1' ? ' checked' : '') + '>Mjetet e moderatorit</label>';
    if (memberLanguageSurface() || communicationLanguageSurface()) {
      var languages = { sq: 'Shqip', en: 'English', sr: 'Srpski', mk: 'Македонски', de: 'Deutsch' };
      h += '<label data-proto-language-control><span>Gjuha</span> <select id="proto-locale" aria-label="Gjuha e preferuar">' + Object.keys(languages).map(function (l) {
        return '<option value="' + l + '" lang="' + F.LANG[l] + '"' + (set.locale === l ? ' selected' : '') + '>' + languages[l] + '</option>';
      }).join('') + '</select></label>';
    }
    h += '<button type="button" id="proto-size">Mat kontrollet</button></div>' + note() + '</div></details></div>';
    return h;
  }

  function measure(quiet) {
    var small = 0, under44 = 0, inline = 0, all = 0;
    document.querySelectorAll('.app a, .app button, .app input, .app select, .app textarea, .app [tabindex="0"]').forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      if (el.matches('input[type="checkbox"], input[type="radio"]') && el.closest('label')) r = el.closest('label').getBoundingClientRect();
      if (el.matches('input.vh[type="file"]') && el.closest('label.btn')) r = el.closest('label.btn').getBoundingClientRect();
      all++;
      el.removeAttribute('data-size-check');
      var inSentence = el.tagName === 'A' && getComputedStyle(el).display === 'inline';
      if (r.width < 24 || r.height < 24) {
        if (inSentence) { inline++; el.dataset.sizeCheck = 'inline'; } else { small++; el.dataset.sizeCheck = 'small'; }
      } else if (r.width < 44 || r.height < 44) {
        if (inSentence) inline++; else { under44++; el.dataset.sizeCheck = 'under44'; }
      }
    });
    if (quiet) document.querySelectorAll('[data-size-check]').forEach(function (el) { el.removeAttribute('data-size-check'); });
    else toast(all + ' kontrolle: ' + small + ' nën 24 px (vijë e plotë), ' + under44 + ' nën 44 px (vijë e ndërprerë), ' + inline + ' lidhje brenda fjalisë (të përjashtuara).');
    return { all: all, small: small, under44: under44, inline: inline };
  }

  function note() {
    var h = '<aside class="proto-note" lang="sq" aria-label="Shënime të prototipit">';
    if (window.STATES) {
      h += '<h2>Gjendjet e këtij ekrani</h2><div class="states" id="proto-states">' + window.STATES.map(function (s) {
        return '<a href="#' + s.id + '">' + esc(s.label) + '</a>';
      }).join('') + '</div>';
    }
    h += '<h2>Kontrolli i tokenëve në këtë ekran</h2><p><button type="button" id="proto-audit">Kryej kontrollin e tokenëve</button> <span id="proto-audit-out" role="status">Nuk është kryer ende. Kontrolli i plotë bëhet te kontroll.html.</span></p>';
    if (window.CARE) {
      h += '<details class="proto-care"><summary>Lista e kujdesit (12 pikat)</summary><table><tbody>';
      CARE_ITEMS.forEach(function (t, n) {
        var v = window.CARE[n + 1];
        h += '<tr><td><b>' + (n + 1) + '</b></td><td>' + t + '</td><td>' + (v ? '<b>E shfaqur.</b> ' + v : 'Nuk zbatohet në këtë ekran.') + '</td></tr>';
      });
      h += '</tbody></table></details>';
    }
    return h + '</aside>';
  }

  var memberNav = document.querySelector('[data-member-nav]');
  var memberTabs = [
    ['home', 'member-home.html', 'house'],
    ['cases', 'member-home.html#cases', 'briefcase'],
    ['help', 'member-home.html#help', 'question'],
    ['intake', 'member-intake.html#type', 'file-text'],
    ['membership', 'member-home.html#membership', 'card']
  ];
  var memberNavText = {
    sq: ['Navigimi kryesor', 'Ballina', 'Dosjet', 'Asistenca', 'Kërkesë', 'Llogaria'],
    mk: ['Главна навигација', 'Почетна', 'Случаи', 'Помош', 'Барање', 'Сметка'],
    sr: ['Glavna navigacija', 'Početna', 'Predmeti', 'Pomoć', 'Zahtev', 'Nalog'],
    en: ['Main navigation', 'Home', 'Cases', 'Help', 'Claim', 'Account'],
    de: ['Hauptnavigation', 'Start', 'Fälle', 'Hilfe', 'Antrag', 'Konto']
  };

  function mountMemberNav() {
    if (!memberNav) return;
    memberNav.innerHTML = memberTabs.map(function (tab) {
      var icon = 'assets/nav-icons.svg#' + tab[2];
      var glyph = tab[2] === 'card' ? I.icon(tab[2])
        : '<svg viewBox="0 0 256 256" class="tab-outline" focusable="false"><use href="' + icon + '-regular"></use></svg>' +
          '<svg viewBox="0 0 256 256" class="tab-fill" focusable="false"><use href="' + icon + '-fill"></use></svg>';
      return '<a href="' + tab[1] + '" data-member-tab="' + tab[0] + '"' + (tab[0] === 'help' ? ' class="m-nav-help"' : '') + '>' +
        '<span class="tab-icon" aria-hidden="true">' + glyph + '</span><span class="tab-label"></span></a>';
    }).join('');
  }

  function updateMemberNav() {
    if (!memberNav) return;
    var active = memberNav.dataset.memberNav;
    var hash = location.hash.slice(1);
    if (active === 'home') {
      if (['cases', 'help', 'membership'].includes(hash)) active = hash;
      if (hash === 'services' || /^guide(?:-|$)/.test(hash)) active = 'help';
    }
    if (active === 'extras') active = hash === 'diaspora' ? 'help' : 'membership';
    if (active === 'documents') active = (hash === 'proof' || hash === 'karta') ? 'membership' : 'cases';
    memberNav.querySelectorAll('[data-member-tab]').forEach(function (link) {
      if (link.dataset.memberTab === active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  function applyMemberNavLocale() {
    if (!memberNav) return;
    var locale = contentLocale(), labels = memberNavText[locale] || memberNavText.sq;
    memberNav.lang = F.LANG[locale] || 'sq';
    memberNav.setAttribute('aria-label', labels[0]);
    memberNav.querySelectorAll('[data-member-tab]').forEach(function (link, index) {
      link.querySelector('.tab-label').textContent = labels[index + 1];
      if (hasLocaleParameter) {
        var destination = new URL(memberTabs[index][1], location.href);
        destination.searchParams.set('loc', set.locale);
        link.href = destination.href;
      }
    });
  }

  var officeTabs = {
    agent: [
      ['queue', 'agjenti.html#sherbim', 'list', ["Radha ime", "Листа", "My queue", "Moj red"]],
      ['people', 'agent-workspace.html#klientet', 'people', ["Klientët", "Клиенти", "Clients", "Klijenti"]],
      ['cases', 'agent-workspace.html#dosjet', 'cases', ["Dosjet", "Досиеја", "Cases", "Predmeti"]],
      ['work', 'agent-workspace.html#cilesimet', 'sliders', ["Më shumë", "Повеќе", "More", "Više"]]
    ],
    staff: [
      ['queue', 'staff-queue.html', 'list', ["Radha", "Редица", "Queue", "Red"]],
      ['intake', 'staff-intake.html', 'folder', ["Pranimet", "Прием", "Intake", "Prijem"]],
      ['support', 'staff-workspace.html#support', 'help', ["Asistenca", "Помош", "Assistance", "Pomoć"]],
      ['work', 'staff-workspace.html#crm', 'people', ["Zyra", "Служба", "Office", "Kancelarija"]]
    ],
    branch_manager: [
      ['work', 'briefing.html', 'sun', ["Përmbledhja", "Преглед", "Overview", "Pregled"]],
      ['support', 'staff-workspace.html#support', 'help', ["Asistenca", "Помош", "Assistance", "Pomoć"]],
      ['shift', 'wp18-shift.html#close', 'calendar', ["Turni", "Смена", "Shift", "Smena"]]
    ],
    admin: [
      ['work', 'administratori.html#pune', 'list', ["Puna", "Работа", "Work", "Rad"]],
      ['cases', 'admin-workspace.html#claims', 'cases', ["Dosjet", "Досиеја", "Cases", "Predmeti"]],
      ['people', 'admin-users.html#list', 'people', ["Përdoruesit", "Корисници", "Users", "Korisnici"]],
      ['branches', 'admin-branches.html#list', 'building', ["Degët", "Филијали", "Branches", "Filijale"]]
    ],
    super_admin: [
      ['work', 'admin-workspace.html#configuration', 'sliders', ["Konfigurimi", "Поставки", "Configuration", "Podešavanja"]],
      ['environment', 'wp18-setup.html#env', 'lock', ["Mjedisi", "Околина", "Environment", "Okruženje"]]
    ],
    profiles: [['profiles', 'kalimi-b.html', 'people', ["Profilet e provës", "Пробни профили", "Test profiles", "Probni profili"]]]
  };
  var officeNav;
  var activeOfficeRole;

  function officeContext() {
    try {
      var stored = JSON.parse(sessionStorage.getItem('radha-matrix-ctx') || 'null');
      return stored && (window.RadhaMatrix ? window.RadhaMatrix.getCtx() : stored);
    } catch (_) { return null; }
  }

  function officeLocation() {
    var screen = document.body.dataset.screen;
    var section = location.hash.slice(1).split(/[/?]/, 1)[0];
    var profile = officeContext();
    var selected = profile && profile.role;
    var isAdmin = ['admin', 'tenant_admin', 'super_admin'];
    var office = ['staff', 'branch_manager'].concat(isAdmin);
    function navigation(fallback, active, allowed) {
      var role = selected || fallback;
      var menuRole = role === 'tenant_admin' ? 'admin' : role;
      if (!allowed.includes(role) || !Object.hasOwn(officeTabs, menuRole)) {
        return ['profiles', 'profiles'];
      }
      if (role === 'agent' && profile && !profile.agentLinkActive) return ['profiles', 'profiles'];
      var tabs = officeTabs[menuRole];
      return [menuRole, tabs.some(function (tab) { return tab[0] === active; }) ? active : tabs[0][0], role];
    }

    if (screen === 'agjenti') return navigation('agent', section === 'shitje' ? 'work' : 'queue', ['agent']);
    if (screen === 'agent-workspace') {
      var agentSection = /^dosj/.test(section) ? 'cases'
        : /^(anetar|klient|kontakt)/.test(section) ? 'people' : /^(komision|cilesim)/.test(section) ? 'work' : 'queue';
      return navigation('agent', agentSection, ['agent']);
    }
    if (screen === 'admin-workspace' && section === 'configuration') {
      return navigation('super_admin', 'work', ['super_admin']);
    }
    if (screen === 'admin-users' || screen === 'admin-branches' || screen === 'administratori' || screen === 'admin-workspace') {
      var adminSection = screen === 'admin-users' ? 'people'
        : screen === 'admin-branches' ? 'branches' : /^claims?($|-)/.test(section) ? 'cases' : 'work';
      return navigation('admin', adminSection, ['admin-users', 'administratori'].includes(screen) ? isAdmin.slice(0, 2) : isAdmin);
    }
    if (screen === 'staff-queue' || screen === 'staff-case') {
      return navigation('staff', isAdmin.includes(selected) ? 'cases' : 'queue', office);
    }
    if (screen === 'staff-intake') return navigation('staff', 'intake', ['staff']);
    if (screen === 'staff-workspace') {
      var support = section === 'support' || section === 'support-detail';
      return navigation('staff', support ? 'support' : 'work', support ? ['staff', 'branch_manager'] : ['staff']);
    }
    if (screen === 'briefing') return navigation('branch_manager', 'work', office);
    if (screen === 'sponsor-management') {
      var sponsorRoles = { agjent: ['agent'], staf: ['staff'], admin: ['admin', 'tenant_admin', 'branch_manager'] };
      var sponsor = sponsorRoles[Q.get('rol') || 'admin'];
      return sponsor ? navigation(sponsor[0], 'work', sponsor) : ['profiles', 'profiles'];
    }
    if (screen === 'wp18-shift') return navigation('branch_manager', 'shift', ['branch_manager'].concat(isAdmin));
    if (screen === 'wp18-case' || screen === 'wp18-queue') return navigation('staff', isAdmin.includes(selected) ? 'cases' : 'queue', office);
    if (screen === 'wp18-find') return navigation('staff', isAdmin.includes(selected) ? 'cases' : 'work', office);
    if (screen === 'wp18-setup') {
      if (/^env/.test(section)) return navigation('super_admin', 'environment', ['super_admin']);
      if (/^roles/.test(section)) return navigation('admin', 'people', isAdmin.slice(0, 2));
      if (/^(shift|ready)/.test(section)) return navigation('branch_manager', 'shift', ['branch_manager'].concat(isAdmin));
      return navigation('admin', 'work', office);
    }
    if (screen === 'wp18-ekranet') {
      if (/^aktivizi/.test(section)) return null;
      if (section === 'korrespondenca-menaxheri' || /^mbyllja/.test(section)) return navigation('branch_manager', 'work', ['branch_manager'].concat(isAdmin));
      if (/^korrespondenca/.test(section)) return navigation('staff', 'work', office);
      if (/^importi/.test(section)) return navigation('admin', 'work', isAdmin);
      if (/^arka/.test(section)) return navigation('staff', 'work', ['agent'].concat(office));
      return navigation('staff', 'work', office);
    }
    if (screen === 'wp18') return navigation('staff', 'work', office);
    return null;
  }

  function updateOfficeNav() {
    var current = officeLocation();
    if (!current) {
      if (officeNav) officeNav.remove();
      officeNav = null;
      activeOfficeRole = null;
      return;
    }
    var role = current[0];
    if (!officeNav) {
      officeNav = document.createElement('nav');
      officeNav.className = 'm-nav';
      document.body.append(officeNav);
    }
    var locale = communicationLocale(), languageIndex = ['sq', 'mk', 'en', 'sr'].indexOf(locale);
    if (languageIndex < 0) languageIndex = 2;
    officeNav.lang = F.LANG[locale] || 'en';
    officeNav.setAttribute('aria-label', ['Navigimi i punës', 'Работна навигација', 'Work navigation', 'Radna navigacija'][languageIndex]);
    officeNav.dataset.officeNav = current[2] || role;
    if (activeOfficeRole !== role) {
      activeOfficeRole = role;
      officeNav.innerHTML = officeTabs[role].map(function (tab) {
        return '<a href="' + tab[1] + '" data-office-tab="' + tab[0] + '"><span class="tab-icon" aria-hidden="true">' +
          I.icon(tab[2], 'i-s') + '</span><span class="tab-label"></span></a>';
      }).join('');
    }
    officeNav.querySelectorAll('[data-office-tab]').forEach(function (tab, index) {
      var destination = officeTabs[role][index];
      tab.setAttribute('href', communicationHref(destination[1]));
      tab.querySelector('.tab-label').textContent = destination[3][languageIndex];
      if (tab.dataset.officeTab === current[1]) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
  }

  function applyMemberLinkLocale(scope) {
    if (!memberLanguageSurface() || (!hasLocaleParameter && set.locale === 'sq')) return;
    scope.querySelectorAll('a[href^="member-"], a[href^="public"], a[href^="wp18-ekranet.html"], a[href^="sponsor-optout.html"]').forEach(function (link) {
      var destination = new URL(link.href);
      if (destination.searchParams.get('loc') === set.locale) return;
      destination.searchParams.set('loc', set.locale);
      link.setAttribute('href', destination.pathname.split('/').pop() + destination.search + destination.hash);
    });
  }

  var headerWords = {
    'Ballina': ['Home','Почетна','Početna','Start'],
    'Dosjet': ['Cases','Предмети','Predmeti','Fälle'],
    'Dokumente': ['Documents','Документи','Dokumenti','Dokumente'],
    'Ndihmë': ['Help','Помош','Pomoć','Hilfe'],
    'Asistenca': ['Assistance','Асистенција','Asistencija','Unterstützung'],
    'Llogaria': ['Account','Сметка','Nalog','Konto'],
    'Hyr': ['Sign in','Најавете се','Prijavite se','Anmelden'],
    'Rastet e mia': ['My cases','Мои предмети','Moji predmeti','Meine Fälle']
  };
  var headerCopy = new WeakMap();
  function localizeHeader(locale) {
    var index = ['en','mk','sr','de'].indexOf(locale);
    document.querySelectorAll('header.m-top a:not(.wordmark)').forEach(function (link) {
      if (link.querySelector('[data-i18n]')) return;
      Array.from(link.childNodes).filter(function (part) { return part.nodeType === Node.TEXT_NODE; }).forEach(function (part) {
        var original = headerCopy.get(part) || part.nodeValue.trim();
        if (!Object.hasOwn(headerWords, original)) return;
        headerCopy.set(part, original);
        part.nodeValue = index < 0 ? original : headerWords[original][index];
      });
    });
  }

  var reviewCopy = {
    sq: ['PROTOTIP', 'Të gjitha ekranet', 'Rishikimi', 'Kontrollet e prototipit'],
    mk: ['ПРОТОТИП', 'Сите екрани', 'Преглед', 'Контроли на прототипот'],
    sr: ['PROTOTIP', 'Svi ekrani', 'Pregled', 'Kontrole prototipa'],
    en: ['PROTOTYPE', 'All screens', 'Review', 'Prototype controls'],
    de: ['PROTOTYP', 'Alle Ansichten', 'Prüfung', 'Prototyp-Steuerelemente']
  };
  function localizePrototype(locale) {
    var panel = document.querySelector('.proto');
    if (!panel) return;
    panel.lang = F.LANG[locale] || 'sq';
    panel.setAttribute('aria-label', reviewCopy[locale][3]);
    panel.querySelectorAll('[data-proto-copy]').forEach(function (item) {
      item.textContent = reviewCopy[locale][Number(item.dataset.protoCopy)];
    });
    var status = panel.querySelector('[data-proto-language]');
    if (status) status.textContent = set.locale;
  }

  function localeNotice(locale) {
    var main = document.querySelector('.app main') || document.getElementById('surface');
    if (!main || !memberLanguageSurface()) return;
    var notice = document.getElementById('radha-language-status');
    if (Q.get('pilot') === 'shkup' &&
        ['member-home', 'member-case', 'member-documents', 'member-account'].includes(document.body.dataset.screen)) {
      if (notice) notice.remove();
      return;
    }
    if (locale !== set.locale) {
      if (!notice) {
        notice = document.createElement('p');
        notice.className = 'radha-language-status';
        notice.id = 'radha-language-status';
        notice.setAttribute('role', 'status');
        main.before(notice);
      }
      notice.lang = F.LANG[locale];
      var copy = locale === 'en'
        ? 'This screen is shown in English. Your preferred language is saved.'
        : locale === 'mk'
        ? 'Овој екран е прикажан на македонски. Вашиот претпочитан јазик е зачуван.'
        : 'Ky ekran është në shqip. Gjuha juaj e preferuar mbetet e ruajtur.';
      if (notice.textContent !== copy) notice.textContent = copy;
    } else if (notice) notice.remove();
  }

  function keyedCopy(key, locale) {
    var dictionaries = window.I18N;
    var language = [locale, 'en', 'sq'].find(function (language) {
      var value = dictionaries[language]?.[key];
      return typeof value === 'string' && value.trim();
    });
    if (!language) return null;
    return {
      language: language,
      text: dictionaries[language][key].replace(/\{(\w+)\}/g, function (token, name) {
        return window.I18N_VARS?.[name] ? window.I18N_VARS[name](language) : token;
      })
    };
  }

  function applyLocale() {
    var locale = contentLocale();
    document.documentElement.lang = F.LANG[communicationLanguageSurface() ? communicationLocale() : locale] || 'sq';
    document.documentElement.dataset.uiLocale = locale;
    document.documentElement.dataset.preferredLocale = set.locale;
    localizeHeader(locale);
    var legacyStaff = ['staff-case', 'staff-queue'].includes(document.body.dataset.screen);
    localizePrototype(legacyStaff ? communicationLocale() : locale);
    if (legacyStaff) {
      var controlsLocale = communicationLocale();
      var control = document.querySelector('[data-proto-language-control]');
      var label = { sq: 'Gjuha', mk: 'Јазик', en: 'Language', sr: 'Jezik' }[controlsLocale] || 'Language';
      control.lang = F.LANG[controlsLocale];
      control.querySelector('span').textContent = label;
      control.querySelector('select').setAttribute('aria-label', label);
      var screens = document.querySelector('[data-proto-copy="1"]');
      screens.setAttribute('href', communicationHref(screens.getAttribute('href')));
    }
    localeNotice(locale);
    applyMemberNavLocale();
    applyMemberLinkLocale(document);
    if (!window.I18N) return;
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var copy = keyedCopy(el.dataset.i18n, locale);
      if (!copy) return;
      el.textContent = copy.text;
      if (copy.language !== locale) el.lang = F.LANG[copy.language]; else el.removeAttribute('lang');
    });
    document.querySelectorAll('[data-i18n-req]').forEach(function (el) {
      var copy = keyedCopy(el.dataset.i18nReq, locale);
      if (!copy) return;
      el.dataset.req = copy.text;
      if (copy.language !== locale) el.dataset.reqLang = F.LANG[copy.language]; else delete el.dataset.reqLang;
    });
    document.querySelectorAll('[data-i18n-aria]').forEach(function (el) {
      var copy = keyedCopy(el.dataset.i18nAria, locale);
      if (!copy) return;
      el.setAttribute('aria-label', copy.text);
      if (!el.hasAttribute('data-i18n')) {
        if (copy.language !== locale) el.lang = F.LANG[copy.language]; else el.removeAttribute('lang');
      }
    });
  }

  document.addEventListener('focusin', function (event) {
    var control = event.target;
    if (!control.closest('.app main')) return;
    var nav = document.querySelector('.m-nav:not([hidden])');
    if (!nav || !nav.getClientRects().length || !['sticky', 'fixed'].includes(getComputedStyle(nav).position)) return;
    var target = control.matches('input[type=file]') ? control.closest('label') || control : control;
    var uploadChoice = control.matches('#pilot-upload-scenario input, #pilot-file');
    function reveal() {
      if (document.activeElement !== control) return;
      var bounds = target.getBoundingClientRect(), barEl = nav.getBoundingClientRect();
      var covered = bounds.bottom > barEl.top && (uploadChoice || bounds.top < barEl.bottom);
      if (covered || (uploadChoice && bounds.top < 0)) {
        target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      }
    }
    reveal();
    requestAnimationFrame(reveal);
  });

  var ERR = {
    sq: ['Gabim', 'Ka një problem', 'Gabimet u rregulluan. Mund të vazhdoni.'],
    en: ['Error', 'There is a problem', 'The errors are fixed. You can continue.'],
    sr: ['Greška', 'Postoji problem', 'Greške su ispravljene. Možete da nastavite.'],
    mk: ['Грешка', 'Има проблем', 'Грешките се поправени. Можете да продолжите.'],
    de: ['Fehler', 'Es gibt ein Problem', 'Die Fehler wurden behoben. Sie können fortfahren.']
  };
  function err() { return ERR[contentLocale()] || ERR.sq; }

  function markStates() {
    var cur = location.hash.slice(1) || (window.STATES && window.STATES[0].id);
    document.querySelectorAll('#proto-states a').forEach(function (a) {
      if (a.getAttribute('href') === '#' + cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
  }

  var toastTimer;
  function toast(msg) {
    var t = document.getElementById('proto-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'proto-toast'; t.className = 'toast'; t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 6000);
  }

  var baseTitle = document.title;
  function title(text, isError) {
    if (text) baseTitle = text;
    document.title = (isError ? err()[0] + ': ' : '') + baseTitle;
  }

  function fieldOk(el) {
    if (el.type === 'checkbox') return el.checked;
    if (el.type === 'radio') return !!document.querySelector('input[name="' + el.name + '"]:checked');
    var v = el.value.trim();
    if (!v) return false;
    if (el.dataset.pattern) return new RegExp(el.dataset.pattern).test(v);
    return true;
  }
  function box(el) { return el.closest('.field') || el.closest('.choice') || el.parentNode; }
  function clearError(el) {
    var b = box(el), m = document.getElementById('e-' + el.id);
    if (m) m.remove();
    b.classList.remove('bad');
    el.removeAttribute('aria-invalid');
    if (el.getAttribute('aria-describedby') === 'e-' + el.id) el.removeAttribute('aria-describedby');
  }
  function requirementCopy(el) {
    var message = esc(el.dataset.req);
    return el.dataset.reqLang ? '<span lang="' + esc(el.dataset.reqLang) + '">' + message + '</span>' : message;
  }
  function validate(form) {
    var sum = form.querySelector('[data-errsum]'), bad = [];
    var locale = form.hasAttribute('data-communication-form') ? communicationLocale() : contentLocale();
    var feedback = ERR[locale] || ERR.sq;
    var validationLanguage = locale !== 'sq' ? ' lang="' + F.LANG[locale] + '"' : '';
    form.querySelectorAll('[data-req]').forEach(function (el) {
      clearError(el);
      if (fieldOk(el)) return;
      bad.push(el);
      var b = box(el);
      b.classList.add('bad');
      el.setAttribute('aria-invalid', 'true');
      el.setAttribute('aria-describedby', 'e-' + el.id);
      var p = document.createElement('p');
      p.className = 'err'; p.id = 'e-' + el.id;
      p.innerHTML = '<span class="vh"' + validationLanguage + '>' + feedback[0] + ': </span>' + requirementCopy(el);
      if (b.classList.contains('field')) b.insertBefore(p, el); else b.appendChild(p);
    });
    if (!bad.length) { sum.innerHTML = ''; title(null, false); return true; }
    sum.innerHTML = '<div class="errsum" role="alert" tabindex="-1" id="errsum"' + validationLanguage + '><h2>' + feedback[1] + '</h2><ul class="stack-s">' + bad.map(function (el) {
      return '<li data-for="' + el.id + '"><a href="#' + el.id + '">' + requirementCopy(el) + '</a></li>';
    }).join('') + '</ul></div>';
    title(null, true);
    document.getElementById('errsum').focus();
    if (!form.dataset.live) {
      form.dataset.live = '1';
      var live = function (e) {
        var el = e.target;
        if (!el.dataset || !el.dataset.req || !box(el).classList.contains('bad') || !fieldOk(el)) return;
        clearError(el);
        var li = sum.querySelector('[data-for="' + el.id + '"]');
        if (li) li.remove();
        if (!sum.querySelector('li')) { sum.innerHTML = ''; title(null, false); toast(feedback[2] || 'Gabimet u rregulluan. Mund të vazhdoni.'); }
      };
      form.addEventListener('input', live);
      form.addEventListener('change', live);
      sum.addEventListener('click', function (e) {
        var a = e.target.closest('a');
        if (!a) return;
        e.preventDefault();
        var t = document.getElementById(a.getAttribute('href').slice(1));
        if (t) t.focus();
      });
    }
    return false;
  }

  function wait(el, ms, label, done) {
    var t1 = setTimeout(function () { el.innerHTML = '<p role="status">' + label + '</p>'; }, 1000);
    var t2 = setTimeout(function () { el.innerHTML = '<p role="status">' + label + ' Po zgjat më shumë se zakonisht. Mos e mbyllni faqen; nuk duhet ta bëni përsëri.</p><progress aria-label="' + label + '"></progress>'; }, 10000);
    setTimeout(function () { clearTimeout(t1); clearTimeout(t2); el.innerHTML = ''; done(); }, ms);
  }

  function hydrate(root) {
    I.hydrate(root);
    var scope = root || document;
    applyMemberLinkLocale(scope);
    var roles = { TABLE: 'table', THEAD: 'rowgroup', TBODY: 'rowgroup',
      TR: 'row', TH: 'columnheader', TD: 'cell' };
    // Keep the native table structure available when narrow panels display rows as cards.
    scope.querySelectorAll('[data-reflow-table] table.q, [data-reflow-table] table.q :is(thead, tbody, tr, th, td)').forEach(function (part) {
      part.setAttribute('role', roles[part.tagName]);
    });
    scope.querySelectorAll('[data-reflow-table] table.q td[data-l]').forEach(function (cell) {
      if (cell.firstElementChild?.classList.contains('queue-field-label')) return;
      var label = document.createElement('span');
      label.className = 'queue-field-label';
      label.setAttribute('aria-hidden', 'true');
      label.textContent = cell.dataset.l;
      cell.prepend(label);
    });
  }

  function times(root) {
    (root || document).querySelectorAll('time[data-f]').forEach(function (el) {
      if (F[el.dataset.f]) el.textContent = F[el.dataset.f](el.getAttribute('datetime'), 'sq');
    });
  }

  document.body.insertAdjacentHTML('afterbegin', I.sprite() + bar());
  mountMemberNav();
  updateMemberNav();
  if (memberNav) window.addEventListener('hashchange', updateMemberNav);
  window.addEventListener('hashchange', function () { requestAnimationFrame(applyLocale); });
  hydrate();
  times();
  applyLocale();
  markStates();
  window.addEventListener('hashchange', markStates);
  document.addEventListener('DOMContentLoaded', updateOfficeNav);
  window.addEventListener('hashchange', updateOfficeNav);
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted || !officeLocation()) return;
    window.RadhaMatrix?.syncProfile();
    updateOfficeNav();
  });

  document.querySelectorAll('input[name="proto-yellow"]').forEach(function (r) {
    r.addEventListener('change', function () { set.yellow = r.value; apply(); save(); });
  });
  document.getElementById('proto-nocolor').addEventListener('change', function (e) { set.nocolor = e.target.checked ? '1' : '0'; apply(); save(); });
  document.getElementById('proto-ph').addEventListener('change', function (e) { set.ph = e.target.checked ? '1' : '0'; apply(); save(); });
  document.getElementById('proto-mod').addEventListener('change', function (e) { set.mod = e.target.checked ? '1' : '0'; apply(); save(); });
  document.getElementById('proto-size').addEventListener('click', function () { measure(false); });
  var loc = document.getElementById('proto-locale');
  if (loc) loc.addEventListener('change', function () {
    if (!Object.hasOwn(F.LOCALE, loc.value)) return;
    set.locale = loc.value;
    var preferred = new URL(location.href);
    preferred.searchParams.set('loc', set.locale);
    history.replaceState(history.state, '', preferred);
    hasLocaleParameter = true;
    apply(); save();
    if (window.RadhaRerender) window.RadhaRerender();
    applyLocale();
    updateOfficeNav();
    document.dispatchEvent(new Event('radha:communication-locale'));
  });
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-demo]');
    if (!el) return;
    e.preventDefault();
    toast(el.dataset.demo || 'Prototip: ky veprim nuk ruhet.');
  });

  // The dossier viewers authorize the scoped read before calling this browser-only store.
  // Each message has its own key so two tabs can append without overwriting each other.
  var caseMessages = {
    prepare: function (previous, from, text) {
      if (previous && previous.from === from && previous.text === text) return previous;
      return { id: caseMessageId(), from: from, text: text, at: new Date().toISOString() };
    },
    prefix: function (dossier, ref) {
      if (!dossier || dossier.state === 'draft' || !dossier.tenantId || !dossier.memberId || !ref ||
          (dossier.ref && dossier.ref !== ref)) return '';
      return ['radha-case-message-v2', dossier.tenantId, dossier.memberId, ref, ''].map(encodeURIComponent).join(':');
    },
    changed: function (prefix, event) {
      return prefix && event.key && event.key.startsWith(prefix) && event.storageArea === localStorage;
    },
    read: function (prefix, legacy) {
      return caseMessages.readResult(prefix, legacy).messages;
    },
    readResult: function (prefix, legacy) {
      var messages = new Map();
      var unavailable = false;
      var occurrences = new Map();
      legacy.forEach(function (message) {
        if (!message || typeof message.text !== 'string') return;
        var signature = JSON.stringify([
          message.from === 'Ekipi i rastit' ? message.from : 'Ju', message.text, message.at || '', !!message.demoRetry
        ]);
        var occurrence = (occurrences.get(signature) || 0) + 1;
        occurrences.set(signature, occurrence);
        var id = message.demoRetry ? 'retry' : 'legacy-' + legacyFingerprint(signature) + '-' + occurrence;
        var key = prefix + id;
        messages.set(key, message);
        try {
          if (localStorage.getItem(key) === null) {
            try { localStorage.setItem(key, JSON.stringify(message)); } catch (error) { /* legacy text remains readable */ }
          }
        } catch (error) { unavailable = true; }
      });
      try {
        Object.keys(localStorage).forEach(function (key) {
          if (!key.startsWith(prefix)) return;
          try {
            var value = localStorage.getItem(key);
            if (value === null) return;
            var message = JSON.parse(value);
            if (message && typeof message.text === 'string') messages.set(key, message);
            else unavailable = true;
          } catch (error) { unavailable = true; }
        });
      } catch (error) { unavailable = true; }
      return {
        messages: Array.from(messages.values()).sort(function (a, b) { return caseMessageOrder(a) - caseMessageOrder(b); }),
        unavailable: unavailable
      };
    },
    save: function (prefix, legacy, message) {
      if (legacy.length) caseMessages.read(prefix, legacy);
      var id = message.demoRetry ? 'retry' : message.id || caseMessageId();
      var key = prefix + id;
      var value = JSON.stringify(message);
      var previous = localStorage.getItem(key);
      if (previous !== null) {
        if (message.demoRetry || previous === value) return;
        throw new Error('Mesazhi i ruajtur nuk përputhet me riprovën.');
      }
      localStorage.setItem(key, value);
      if (localStorage.getItem(key) !== value) throw new Error('Ruajtja nuk u konfirmua.');
    }
  };
  function legacyFingerprint(signature) {
    var hash = 14695981039346656037n;
    for (var i = 0; i < signature.length; i++) {
      hash = BigInt.asUintN(64, (hash ^ BigInt(signature.charCodeAt(i))) * 1099511628211n);
    }
    return hash.toString(16);
  }
  function caseMessageId() {
    var bytes = window.crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
  }
  function caseMessageOrder(message) {
    var at = Date.parse(message.at);
    if (Number.isFinite(at)) return at;
    var legacy = /^(\d{1,2}) ([^ ]+) (\d{4}) në (\d{2}):(\d{2})$/.exec(message.at);
    if (!legacy) return 0;
    var month = 'janar shkurt mars prill maj qershor korrik gusht shtator tetor nëntor dhjetor'.split(' ').indexOf(legacy[2]);
    if (month === -1) return 0;
    // The old rows stored local display times. Use the offset that reproduces that display.
    var nominal = Date.UTC(Number(legacy[3]), month, Number(legacy[1]), Number(legacy[4]), Number(legacy[5]));
    var winter = nominal - 3600000;
    return F.dateTime(new Date(winter), 'sq') === message.at ? winter : nominal - 7200000;
  }

  window.Radha = {
    icon: I.icon, mark: I.mark, hydrate: hydrate, esc: esc, toast: toast, applyLocale: applyLocale, measure: measure,
    validate: validate, wait: wait, title: title, F: F, caseMessages: caseMessages, contentLocale: contentLocale,
    communicationLocale: communicationLocale, communicationHref: communicationHref,
    state: function () { return location.hash.slice(1) || (window.STATES ? window.STATES[0].id : ''); },
    get locale() { return set.locale; }
  };
})();

/* === NEXTGEN UX SCRIPT (4206) === */
(function () {
  if (typeof window === 'undefined' || window.__ngUxMounted) return;
  window.__ngUxMounted = true;
  function mountNextGen() {
    var screen = document.body && document.body.dataset ? document.body.dataset.screen : '';
    // 1. Live Trust & Availability Pill on public entry
    // 3. Mobile touch polish: hide keyboard shortcuts button on any touch screen
    if (window.innerWidth <= 832) {
      document.querySelectorAll('button').forEach(function (b) {
        if (/Shkurtoret e tastierës/i.test(b.textContent)) b.style.display = 'none';
      });
    }
    // 4. Staff-case functional quick actions strip (right below .four)
    if (screen === 'staff-case') {
      var fourEl = document.querySelector('.four');
      if (fourEl && !document.querySelector('.ng-staff-quick')) {
        var q = document.createElement('div');
        q.className = 'ng-staff-quick';
        var ql = (window.Radha && window.Radha.communicationLocale) ? window.Radha.communicationLocale() : 'sq';
        var qt = {
          lbl: { sq: 'Veprim i shpejtë i stafit', mk: 'Брза акција на тимот', en: 'Quick staff action', sr: 'Brza radnja osoblja' }[ql] || 'Quick staff action',
          confirm: { sq: '✓ Konfirmo marrjen', mk: '✓ Потврди прием', en: '✓ Confirm receipt', sr: '✓ Potvrdi prijem' }[ql] || '✓ Confirm receipt',
          pass: { sq: '→ Kalo te anëtari', mk: '→ Префрли на членот', en: '→ Pass to member', sr: '→ Prebaci članu' }[ql] || '→ Pass to member',
          confirmed: { sq: '✓ Marrja u konfirmua', mk: '✓ Приемот е потврден', en: '✓ Receipt confirmed', sr: '✓ Prijem potvrđen' }[ql] || '✓ Receipt confirmed',
          passed: { sq: '✓ U kalua te anëtari', mk: '✓ Префрлено на членот', en: '✓ Passed to member', sr: '✓ Prebačeno članu' }[ql] || '✓ Passed to member'
        };
        q.innerHTML =
          '<span class="ng-staff-quick-lbl">' + qt.lbl + '</span>' +
          '<div class="ng-staff-quick-btns">' +
            '<button type="button" class="btn btn-pri btn-s" data-ng-confirm>' + qt.confirm + '</button>' +
            '<button type="button" class="btn btn-s" data-ng-pass>' + qt.pass + '</button>' +
          '</div>';
        fourEl.insertAdjacentElement('afterend', q);
        q.querySelector('[data-ng-confirm]').addEventListener('click', function () {
          this.textContent = qt.confirmed;
          this.disabled = true;
        });
        q.querySelector('[data-ng-pass]').addEventListener('click', function () {
          var memberTab = document.querySelector('.seg button, .party button, [data-party="member"]');
          if (memberTab) memberTab.click();
          this.textContent = qt.passed;
        });
      }
    }
    // 5. Member-intake 4-segment visual progress bar (tracks "pjesa X nga 4")
    if (screen === 'member-intake') {
      var eye = document.querySelector('p.eyebrow');
      if (eye && !document.querySelector('.ng-intake-bar')) {
        var m = (eye.textContent || '').match(/(d+)s+ngas+4/i);
        var cur = m ? Math.min(4, Math.max(1, parseInt(m[1], 10))) : 1;
        var bar = document.createElement('div');
        bar.className = 'ng-intake-bar';
        bar.setAttribute('aria-hidden', 'true');
        bar.innerHTML = [1, 2, 3, 4].map(function (i) {
          return '<span class="ng-intake-seg" data-on="' + (i <= cur ? '1' : '0') + '"></span>';
        }).join('');
        eye.insertAdjacentElement('afterend', bar);
      }
    }
    // 6. Always-On Bottom Dock (localized sq/mk/en, no jargon, unified #help link)
    var loc = (window.Radha && window.Radha.contentLocale && window.Radha.contentLocale()) || 'sq';
    if (loc !== 'sq' && loc !== 'mk' && loc !== 'en') loc = 'en';
    var dockCopy = {
      sq: { nav: 'Navigimi kryesor', home: 'Ballina', svc: 'Shërbimet', help: 'Ndihmë', acc: 'Llogaria', sos: 'Urgjenca 112', open: 'Aktive', closed: 'Jashtë orarit' },
      mk: { nav: 'Главна навигација', home: 'Почетна', svc: 'Услуги', help: 'Помош', acc: 'Сметка', sos: 'Итна помош 112', open: 'Активна', closed: 'Надвор од работно време' },
      en: { nav: 'Main navigation', home: 'Home', svc: 'Services', help: 'Help', acc: 'Account', sos: 'Emergency 112', open: 'Active', closed: 'Outside hours' }
    }[loc];

    if (window.innerWidth <= 832) {
      var existingNav = document.querySelector('.m-nav:not(.ng-pwa-dock), [data-pilot-bottom-nav]:not(.ng-pwa-dock)');
      var hasVisibleNav = existingNav && existingNav.querySelectorAll('a').length > 0 &&
        !existingNav.hasAttribute('hidden') && getComputedStyle(existingNav).display !== 'none';
      if (hasVisibleNav) {
        var dup = document.querySelector('nav.m-nav.ng-pwa-dock');
        if (dup) dup.remove();
      } else {
        var oldDock = document.querySelector('nav.m-nav.ng-pwa-dock');
        if (oldDock && oldDock.dataset.loc !== loc) { oldDock.remove(); oldDock = null; }
        if (!oldDock) {
          var pageName = (location.pathname.split('/').pop() || 'index.html');
          var dock = document.createElement('nav');
          dock.className = 'm-nav ng-pwa-dock';
          dock.dataset.loc = loc;
          dock.setAttribute('aria-label', dockCopy.nav);
          var pilot = window.RadhaPilotAccess;
          var pilotDock = pilot?.isPilot(new URLSearchParams(location.search));
          var publicHref = function (view) {
            if (!pilotDock) return 'public.html#' + view;
            var source = new URLSearchParams(location.search);
            var url = new URL(pilot.href('public.html', view), location.href);
            ['pub', 'country', 'offer'].forEach(function (key) {
              source.getAll(key).forEach(function (value) { url.searchParams.append(key, value); });
            });
            return url.href;
          };
          var publicPage = pageName === 'public.html';
          var activePublicView = location.hash;
          var items = [
            { href: publicHref('entry'), label: dockCopy.home, cur: (publicPage && !['#guidance', '#help'].includes(activePublicView)) || pageName === 'index.html', svg: '<path fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M3.5 10.5 12 3.5l8.5 7V20a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 20Z"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M9.5 21.5V15a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v6.5"/>' },
            { href: pilotDock ? publicHref('guidance') : 'public-services.html', label: dockCopy.svc, cur: (publicPage && activePublicView === '#guidance') || (!pilotDock && ['public-services.html','public-tracking.html'].includes(pageName)), svg: '<rect fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" x="3.5" y="3.5" width="7" height="7" rx="2"/><rect fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" x="13.5" y="3.5" width="7" height="7" rx="2"/><rect fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" x="3.5" y="13.5" width="7" height="7" rx="2"/><rect fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" x="13.5" y="13.5" width="7" height="7" rx="2"/>' },
            { href: publicHref('help'), label: dockCopy.help, cur: publicPage && activePublicView === '#help', svg: '<circle fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8" cx="12" cy="12" r="9"/><circle fill="none" stroke="currentColor" stroke-width="1.8" cx="12" cy="12" r="3.8"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="m5.8 5.8 3.4 3.4m5.6 5.6 3.4 3.4m0-12.4-3.4 3.4m-5.6 5.6-3.4 3.4"/>' },
            { href: pilotDock ? pilot.href('member-join.html', 'signin') : 'member-join.html#signin', label: dockCopy.acc, cur: pageName.indexOf('member-') === 0 || pageName === 'kalimi-b.html' || pageName === 'prova-hyrja.html', svg: '<circle fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" cx="12" cy="8" r="3.8"/><path fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M4.5 20.5a7.5 7.5 0 0 1 15 0Z"/>' }
          ];
          dock.innerHTML = items.map(function (it) {
            return '<a href="' + it.href + '"' + (it.cur ? ' aria-current="page"' : '') + '>' +
              '<svg class="ng-pwa-ico" viewBox="0 0 24 24" aria-hidden="true">' + it.svg + '</svg>' +
              '<span class="tab-label">' + it.label + '</span></a>';
          }).join('');
          document.body.appendChild(dock);
        }
      }
    }
    if (screen === 'public') {
      var intro = document.querySelector('.public-intro');
      if (intro) {
        var oldPill = intro.querySelector('.ng-trust-pill');
        if (oldPill) oldPill.remove();
      }
      var topRow = document.querySelector('.m-top .row');
      if (topRow) {
        var sosTop = topRow.querySelector('.ng-sos-top');
        if (!sosTop) {
          sosTop = document.createElement('a');
          sosTop.className = 'ng-sos-top';
          sosTop.href = 'tel:112';
          sosTop.textContent = '112';
          topRow.appendChild(sosTop);
        }
        sosTop.setAttribute('aria-label', dockCopy.sos);
      }
      var officeH2 = document.querySelector('.goal-office h2');
      if (officeH2) {
        var parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Skopje', weekday: 'short', hour: 'numeric', hour12: false }).formatToParts(new Date());
        var wd = (parts.find(function (p) { return p.type === 'weekday'; }) || {}).value || '';
        var hr = parseInt((parts.find(function (p) { return p.type === 'hour'; }) || {}).value || '0', 10);
        var isOpen = /^(Mon|Tue|Wed|Thu|Fri)/.test(wd) && hr >= 8 && hr < 16;
        var badge = officeH2.querySelector('.ng-office-live');
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'ng-office-live';
          officeH2.appendChild(badge);
        }
        var wantOpen = isOpen ? '1' : '0';
        var wantTxt = isOpen ? dockCopy.open : dockCopy.closed;
        if (badge.dataset.open !== wantOpen || badge.dataset.loc !== loc) {
          badge.dataset.open = wantOpen;
          badge.dataset.loc = loc;
          badge.innerHTML = '<span class="ng-live-dot" aria-hidden="true"></span>' + wantTxt;
        }
      }
    }
  }
  function scheduleMount() {
    setTimeout(mountNextGen, 80);
    setTimeout(mountNextGen, 350);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scheduleMount);
  else scheduleMount();
  window.addEventListener('hashchange', scheduleMount);
  if (typeof MutationObserver !== 'undefined') {
    var obsTimer = 0; var obs = new MutationObserver(function () { clearTimeout(obsTimer); obsTimer = setTimeout(mountNextGen, 40); });
    if (document.body) obs.observe(document.body, { childList: true, subtree: true });
    else document.addEventListener('DOMContentLoaded', function () { obs.observe(document.body, { childList: true, subtree: true }); });
  }
})();

(function () {
  function syncDetailsExpanded(details) {
    if (!details || details.tagName !== 'DETAILS') return;
    var summary = details.querySelector(':scope > summary');
    if (summary) summary.setAttribute('aria-expanded', details.open ? 'true' : 'false');
  }
  document.addEventListener('toggle', function (event) {
    syncDetailsExpanded(event.target);
  }, true);
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    var openDetails = event.target && event.target.closest ? event.target.closest('details[open]') : document.querySelector('details.proto[open], details#gc-more[open]');
    if (!openDetails) return;
    openDetails.open = false;
    syncDetailsExpanded(openDetails);
    var summary = openDetails.querySelector(':scope > summary');
    if (summary) summary.focus();
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      document.querySelectorAll('details').forEach(syncDetailsExpanded);
    });
  } else {
    document.querySelectorAll('details').forEach(syncDetailsExpanded);
  }
})();
