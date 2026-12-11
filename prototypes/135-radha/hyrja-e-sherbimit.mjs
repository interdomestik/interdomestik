import { applyServiceTheme, reason, releaseSettings, renderServiceNav, serviceFormat, statusCopy } from './sherbimet-nav.mjs';

const id = document.querySelector('script[data-service-id]').dataset.serviceId;
const query = new URLSearchParams(location.search);
const unavailable = reason(id, releaseSettings, query);
const palette = ['baza', 'kobalt', 'kumbull'].includes(query.get('palette')) ? query.get('palette') : 'kobalt';

if (unavailable) {
  const requested = query.get('loc');
  const preferred = requested === 'sr-Latn' ? 'sr' : requested;
  const lang = Object.hasOwn(statusCopy, preferred) ? preferred : 'sq';
  const theme = 'light';
  const copy = statusCopy[lang];
  const heading = copy.neutralUnavailable;
  document.documentElement.lang = serviceFormat.LANG[lang];
  document.title = heading + ' · Interdomestik';
  applyServiceTheme(theme, palette);
  renderServiceNav(id, lang, theme, palette);

  const options = document.querySelector('#locale .svc-languages');
  if (!options.querySelector('[data-lang="sr"]')) {
    const serbian = document.createElement('button');
    serbian.type = 'button';
    serbian.dataset.lang = 'sr';
    serbian.lang = serviceFormat.LANG.sr;
    serbian.textContent = 'Srpski';
    options.append(serbian);
  }
  for (const choice of options.querySelectorAll('button[data-lang]')) {
    const next = new URL(location.href);
    next.searchParams.set('loc', choice.dataset.lang);
    next.searchParams.delete('returnLoc');
    choice.setAttribute('aria-pressed', String(choice.dataset.lang === lang));
    choice.addEventListener('click', () => location.assign(next));
  }

  const trigger = document.getElementById('locale-trigger');
  const language = document.querySelector('button[data-lang="' + lang + '"]').textContent;
  trigger.textContent = lang.toUpperCase();
  trigger.setAttribute('aria-label', language);

  const mode = document.getElementById('mode');
  const nextTheme = theme === 'dark' ? 'light' : 'dark';
  const next = new URL(location.href);
  next.searchParams.set('theme', nextTheme);
  mode.href = next;
  mode.textContent = copy.themes[Number(theme === 'dark')];

  document.getElementById('skip').textContent = {
    sq: 'Kalo te përmbajtja', mk: 'Прескокнете до содржината', en: 'Skip to content', sr: 'Pređite na sadržaj',
  }[lang];
  document.getElementById('limited').textContent = copy.guidance;
  const intro = document.getElementById('intro');
  if (intro) intro.replaceChildren();
  const helpHeading = document.getElementById('help-heading');
  if (helpHeading) {
    helpHeading.textContent = heading;
    helpHeading.closest('section, header, div')?.setAttribute('hidden', '');
  }
  document.getElementById('main').hidden = false;
  document.getElementById('surface').innerHTML =
    '<section class="svc-panel" data-service-unavailable="' + unavailable + '"><h1>' + heading +
    '</h1><p><strong>' + copy.unavailable + '</strong></p><p>' + copy[unavailable] + '</p></section>';
} else {
  await import('./sherbimi-' + id + '/app.mjs?v=fable-sr');
}
