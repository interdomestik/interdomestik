import './sherbimet-gjendja.js?v=fable-sr';
import './green-card-mobile/light/kobalt/platforma/radha/assets/format.js';

export const serviceFormat = window.RadhaFormat;

const languages = ['sq', 'mk', 'en', 'sr'];
const { names, release, reason, carry, statusCopy, hasSerbian } = window.RadhaServiceCatalogue;

const query = new URLSearchParams(location.search);
const entry = query.get('from');
const returnTo = ['turn', 'first', 'help'].includes(query.get('returnTo')) ? query.get('returnTo') : 'help';
export const releaseSettings = release(query);
export { reason, statusCopy };
export const fromMember = entry === 'member';
const showMemberDock = fromMember && hasPilotMemberSession();
const trialFlags = query.getAll('vonesa');
const keepVonesa = showMemberDock && trialFlags.length === 1 && trialFlags[0] === '1';
if (showMemberDock) {
  await Promise.all([
    import('./green-card-mobile/light/kobalt/platforma/radha/assets/icons.js'),
    import('./green-card-mobile/light/kobalt/platforma/radha/assets/member-shkup-copy.js'),
  ]);
}

const memberTabs = [
  ['home', 'member-home', 'turn', 'house'],
  ['cases', 'member-home', 'cases', 'cases'],
  ['documents', 'member-documents', 'case', 'folder'],
  ['help', 'member-home', 'help', 'help'],
  ['membership', 'member-account', 'membership', 'card'],
];

export function serviceHref(id, lang, theme, palette) {
  const preferred = lang === 'en' && query.get('returnLoc') === 'sr' ? 'sr' : lang;
  const hasLocalizedView = reason(id, releaseSettings) || hasSerbian(id);
  const serviceLocale = preferred === 'sr' && !hasLocalizedView ? 'en' : preferred;
  const params = new URLSearchParams({ loc: serviceLocale, theme, palette });
  if (serviceLocale !== preferred) params.set('returnLoc', preferred);
  if (fromMember || entry === 'public') params.set('from', entry);
  if (query.get('returnTo')) params.set('returnTo', returnTo);
  if (keepVonesa) params.set('vonesa', '1');
  return '../sherbimi-' + id + '/?' + carry(params, releaseSettings);
}

export function hasPilotMemberSession() {
  try {
    return ['activated', 'signed-in'].includes(sessionStorage.getItem('radha-shkup-fable-import-session'));
  } catch {
    return false;
  }
}

export function applyServiceTheme(theme, palette) {
  const assets = '../green-card-mobile/' + theme + '/' + palette + '/platforma/radha/assets/';
  for (const link of document.querySelectorAll('link[data-svc-theme]')) {
    link.href = assets + link.dataset.svcTheme + '.css';
  }
}

function memberHref(page, section, lang, theme, palette, focusId) {
  const memberLocale = lang === 'en' && query.get('returnLoc') === 'sr' ? 'sr' : lang;
  const target = showMemberDock ? { pilot: 'shkup', loc: memberLocale } : { loc: memberLocale };
  const params = carry(new URLSearchParams(target), releaseSettings);
  if (keepVonesa) params.set('vonesa', '1');
  if (focusId) params.set('focus', focusId);
  return '../green-card-mobile/' + theme + '/' + palette + '/platforma/radha/' +
    page + '.html?' + params + '#' + section;
}

function renderMemberDock(current, index, lang, theme, palette) {
  const copy = window.RadhaShkupMemberCopy;
  let dock = document.querySelector('[data-svc-member-dock]');
  if (!dock) {
    document.body.insertAdjacentHTML('afterbegin', window.RadhaIcons.sprite());
    dock = document.createElement('nav');
    dock.className = 'm-nav';
    dock.setAttribute('data-pilot-member-nav', '');
    dock.setAttribute('data-svc-member-dock', '');
    document.body.append(dock);
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--svc-dock-height', dock.offsetHeight + 'px');
      document.body.style.paddingBottom = (dock.offsetHeight + 28) + 'px';
    }).observe(dock);
    document.querySelector('main').addEventListener('focusin', event => {
      const control = event.target;
      requestAnimationFrame(() => {
        if (document.activeElement !== control) return;
        const edge = dock.getBoundingClientRect().top - 8;
        const bounds = control.getBoundingClientRect();
        if (bounds.bottom > edge) {
          const movement = bounds.height < edge - 8 ? bounds.bottom - edge : bounds.top - 8;
          window.scrollBy({ top: movement, behavior: 'instant' });
        }
      });
    });
  }
  const activeTab = returnTo === 'help' ? 'help' : 'home';
  dock.setAttribute('aria-label', copy.navLabel[index] ?? copy.navLabel[2]);
  dock.replaceChildren(...memberTabs.map(([key, page, section, icon]) => {
    const link = document.createElement('a');
    link.href = memberHref(page, key === 'home' && returnTo === 'first' ? 'first' : section, lang, theme, palette);
    if (key === activeTab) {
      link.setAttribute('aria-current', 'page');
    }
    const mark = document.createElement('span');
    mark.className = 'tab-icon';
    mark.dataset.icon = icon;
    mark.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'tab-label';
    label.textContent = copy[key][index] ?? copy[key][2];
    link.append(mark, label);
    return link;
  }));
  window.RadhaIcons.hydrate(dock);
}

const serviceIcons = {
  '01': '<svg class="svc-nav-ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-opacity="0.16" d="M12 2.5 4.5 5.5v6c0 4.8 3.2 8.4 7.5 9.8 4.3-1.4 7.5-5 7.5-9.8v-6Z"/><path fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" d="M12 2.5 4.5 5.5v6c0 4.8 3.2 8.4 7.5 9.8 4.3-1.4 7.5-5 7.5-9.8v-6Z"/><path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="m9 12 2 2 4-4.2"/></svg>',
  '02': '<svg class="svc-nav-ico" viewBox="0 0 24 24" aria-hidden="true"><rect fill="currentColor" fill-opacity="0.16" x="4" y="3.5" width="16" height="17" rx="3"/><rect fill="none" stroke="currentColor" stroke-width="1.85" x="4" y="3.5" width="16" height="17" rx="3"/><path fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" d="M8.5 9h7M8.5 12.5h7M8.5 16h4.5"/></svg>',
  '03': '<svg class="svc-nav-ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M12 2.5 4.5 5.6v5.8c0 5.1 3.2 9.4 7.5 10.8 4.3-1.4 7.5-5.7 7.5-10.8V5.6Z"/><path fill="#e11d48" d="M10.5 7.5h3v3h3v3h-3v3h-3v-3h-3v-3h3Z"/></svg>',
  '04': '<svg class="svc-nav-ico" viewBox="0 0 24 24" aria-hidden="true"><g fill="none"><path fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" d="M1.2 15.2 2.6 11.4a1.6 1.6 0 0 1 1.5-1.1h2.4a1.6 1.6 0 0 1 1.4.8l1.6 2.8v3.1H1.2Z"/><circle fill="currentColor" cx="3.3" cy="17.8" r="1.5"/><circle fill="currentColor" cx="7.8" cy="17.8" r="1.5"/><path fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" d="M22.8 15.2 21.4 11.4a1.6 1.6 0 0 0-1.5-1.1h-2.4a1.6 1.6 0 0 0-1.4.8l-1.6 2.8v3.1h8.3Z"/><circle fill="currentColor" cx="20.7" cy="17.8" r="1.5"/><circle fill="currentColor" cx="16.2" cy="17.8" r="1.5"/><path fill="#ea580c" d="m12 3.2.85 2.45 2.45.85-2.45.85L12 9.8l-.85-2.45L8.7 6.5l2.45-.85Z"/><path stroke="#ea580c" stroke-width="1.6" stroke-linecap="round" d="M12 10.6v1.9M9.6 9.3l1.1 1.4M14.4 9.3l-1.1 1.4"/></g></svg>',
  '05': '<svg class="svc-nav-ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-opacity="0.16" d="M12 20.5s-7.5-4.7-7.5-10.2A4.3 4.3 0 0 1 8.8 6c1.5 0 2.7.7 3.2 1.8C12.5 6.7 13.7 6 15.2 6a4.3 4.3 0 0 1 4.3 4.3c0 5.5-7.5 10.2-7.5 10.2Z"/><path fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" d="M12 20.5s-7.5-4.7-7.5-10.2A4.3 4.3 0 0 1 8.8 6c1.5 0 2.7.7 3.2 1.8C12.5 6.7 13.7 6 15.2 6a4.3 4.3 0 0 1 4.3 4.3c0 5.5-7.5 10.2-7.5 10.2Z"/><path fill="none" stroke="#e11d48" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M7.5 12h2.2l1.3-2.5 2 5 1.3-2.5h2.2"/></svg>',
  '06': '<svg class="svc-nav-ico" viewBox="0 0 24 24" aria-hidden="true"><circle fill="currentColor" fill-opacity="0.16" cx="12" cy="12" r="9.2"/><circle fill="none" stroke="currentColor" stroke-width="1.85" cx="12" cy="12" r="9.2"/><circle fill="none" stroke="currentColor" stroke-width="1.85" cx="12" cy="12" r="4"/><path fill="none" stroke="#ea580c" stroke-width="2" stroke-linecap="round" d="m5.5 5.5 3.6 3.6M18.5 5.5l-3.6 3.6M5.5 18.5l3.6-3.6M18.5 18.5l-3.6-3.6"/></svg>',
  '07': '<svg class="svc-nav-ico" viewBox="0 0 24 24" aria-hidden="true"><circle fill="currentColor" fill-opacity="0.16" cx="10.5" cy="10.5" r="6.5"/><circle fill="none" stroke="currentColor" stroke-width="1.9" cx="10.5" cy="10.5" r="6.5"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="m15.3 15.3 4.7 4.7"/></svg>',
  '08': '<svg class="svc-nav-ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-opacity="0.16" d="M4 12V5.5A1.5 1.5 0 0 1 5.5 4H12l8 8-6.5 6.5Z"/><path fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" d="M4 12V5.5A1.5 1.5 0 0 1 5.5 4H12l8 8-6.5 6.5Z"/><circle fill="currentColor" cx="8.5" cy="8.5" r="1.2"/></svg>',
  '09': '<svg class="svc-nav-ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-opacity="0.16" d="M3 8.5 12 4l9 4.5v2H3Z"/><path fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" d="M3 8.5 12 4l9 4.5M5.5 10.5v7.5M10 10.5v7.5M14 10.5v7.5M18.5 10.5v7.5M3.5 18h17M2.5 20.5h19"/></svg>',
  '10': '<svg class="svc-nav-ico" viewBox="0 0 24 24" aria-hidden="true"><rect fill="currentColor" fill-opacity="0.16" x="3.5" y="7" width="17" height="12.5" rx="2.5"/><rect fill="none" stroke="currentColor" stroke-width="1.85" x="3.5" y="7" width="17" height="12.5" rx="2.5"/><path fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" d="M9 7V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2V7M4 12.2h16"/></svg>'
};

export function renderServiceNav(current, lang, theme, palette) {
  const nav = document.getElementById('trail');
  const index = languages.indexOf(lang);
  const label = ['Shërbimet', 'Услуги', 'Services', 'Usluge'][index];
  nav.setAttribute('aria-label', label);
  const menu = document.createElement('details');
  menu.className = 'svc-service-menu';
  menu.open = nav.querySelector('details')?.open ?? false;
  const toggle = document.createElement('summary');
  const isClosedCurrent = !!reason(current, releaseSettings, query);
  toggle.innerHTML = (isClosedCurrent ? '' : (serviceIcons[current] || '')) + '<span>' + label +
    (isClosedCurrent ? '' : ' · <b>' + names.find(([id]) => id === current)[1][index] + '</b>') + '</span>';
  menu.append(toggle);
  menu.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menu.open) return;
    event.preventDefault();
    menu.open = false;
    toggle.focus({ preventScroll: true });
  });
  const available = names.filter(([id]) => !reason(id, releaseSettings, query));
  const list = document.createElement('ul');
  list.className = 'service-nav';
  list.append(...available.map(([id, labels]) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = serviceHref(id, lang, theme, palette);
    link.dataset.service = id;
    link.innerHTML = (serviceIcons[id] || '') + '<span class="svc-nav-label">' + labels[index] + '</span>';
    if (id === '06') link.setAttribute('aria-label', ['Ndihmë tani', 'Помош веднаш', 'Help now', 'Pomoć odmah'][index]);
    if (id === current) link.setAttribute('aria-current', 'page');
    item.append(link);
    return item;
  }));
  menu.append(list);
  nav.replaceChildren(menu);
  if (showMemberDock) {
    renderMemberDock(current, index, lang, theme, palette);
    let back = document.getElementById('svc-member-return');
    if (!back && !reason(current, releaseSettings)) {
      back = document.createElement('a');
      back.id = 'svc-member-return';
      back.className = 'svc-foot svc-guide';
      document.getElementById('limited').after(back);
    }
    if (back) {
      back.href = memberHref('member-home', returnTo, lang, theme, palette, 'svc-' + current);
      back.textContent = returnTo === 'help'
        ? statusCopy[lang].help
        : ['Kthehu te Ballina', 'Назад на Почетна', 'Back to Home', 'Nazad na Početnu'][index];
    }
  } else {
    renderPublicPwaDock(current, lang, theme, palette);
    if (fromMember) {
      let link = document.getElementById('svc-member-return');
      if (!link) {
        link = document.createElement('a');
        link.id = 'svc-member-return';
        link.className = 'svc-foot svc-guide';
        document.getElementById('limited').after(link);
      }
      link.href = memberHref('member-home', 'help', lang, theme, palette);
      link.textContent = statusCopy[lang].help;
    }
  }
}

function renderPublicPwaDock(current, lang, theme, palette) {
  const index = Math.max(0, languages.indexOf(lang));
  const labels = {
    nav: ['Navigimi publik', 'Јавна навигација', 'Public navigation', 'Javna navigacija'][index],
    home: ['Ballina', 'Почетна', 'Home', 'Početna'][index],
    services: ['Shërbimet', 'Услуги', 'Services', 'Usluge'][index],
    help: ['Ndihmë', 'Помош', 'Help', 'Pomoć'][index],
    account: ['Llogaria', 'Сметка', 'Account', 'Nalog'][index],
  };
  let dock = document.querySelector('nav.m-nav.ng-pwa-dock');
  if (!dock) {
    dock = document.createElement('nav');
    dock.className = 'm-nav ng-pwa-dock';
    document.body.appendChild(dock);
  }
  const base = '../green-card-mobile/light/kobalt/platforma/radha/'; /* gaz/135-one: «Ballina» hap gjithmonë dizajnin me kartë (R17) */
  const pubParams = carry(new URLSearchParams({ pilot: 'shkup', loc: lang }), releaseSettings);
  const q = '?' + pubParams;
  const svc06Params = carry(new URLSearchParams({ from: 'public', loc: lang, theme, palette }), releaseSettings);
  const help = reason('06', releaseSettings, query) ? base + 'public.html' + q + '#help' : '../sherbimi-06/?' + svc06Params;
  dock.setAttribute('aria-label', labels.nav);
  const items = [
    { href: base + 'public.html' + q + '#entry', label: labels.home, cur: false, svg: '<path fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M3 10.5 12 3l9 7.5V20a1.5 1.5 0 0 1-1.5 1.5H4.5A1.5 1.5 0 0 1 3 20Z"/>' },
    { href: base + 'public.html' + q + '#guidance', label: labels.services, cur: current !== '06', svg: '<rect fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" x="4" y="3.5" width="16" height="17" rx="3"/><path stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M8.5 9h7M8.5 13h7M8.5 17h4"/>' },
    { href: help, label: labels.help, cur: current === '06' && !reason('06', releaseSettings, query), svg: '<circle fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8" cx="12" cy="12" r="9"/><circle fill="none" stroke="currentColor" stroke-width="1.6" cx="12" cy="12" r="4"/>' },
    { href: base + 'member-join.html' + q + '#signin', label: labels.account, cur: false, svg: '<circle fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" cx="12" cy="8" r="4"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M4.5 20a7.5 7.5 0 0 1 15 0"/>' }
  ];
  dock.innerHTML = items.map(it =>
    '<a href="' + it.href + '"' + (it.cur ? ' aria-current="page"' : '') + '>' +
      '<svg class="ng-pwa-ico" viewBox="0 0 24 24" aria-hidden="true">' + it.svg + '</svg>' +
      '<span class="tab-label">' + it.label + '</span></a>'
  ).join('');
}
