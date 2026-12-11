import { applyServiceTheme, fromMember, renderServiceNav, serviceFormat } from '../sherbimet-nav.mjs?v=fable1';
import { cases, packVersion, reviewSample } from './skenaret.mjs';
import { languages, strings } from './teksti.mjs';

const query = new URLSearchParams(location.search);
const byId = id => document.getElementById(id);
const surface = byId('surface');
const locale = byId('locale');
const localeTrigger = byId('locale-trigger');
const mode = byId('mode');
const codes = Object.keys(languages);
const palette = 'kobalt';
const initialSample = Object.hasOwn(cases, query.get('rast')) ? query.get('rast') : '01';

const requested = query.get('loc');
const preferred = requested === 'sr-Latn' ? 'sr' : requested;
let lang = codes.includes(preferred) ? preferred : 'sq';
let theme = 'light';
let sample = initialSample;
let stage = 'consent';
let consent = false;
let outcome = null;
let withdrawn = false;

const t = key => strings[key][codes.indexOf(lang)];
const sampleName = id => t(cases[id] ?? 'baseline');
const note = (key, className = '') => '<p class="' + className + '">' + t(key) + '</p>';
const heading = key => '<h1 id="injury-heading" tabindex="-1">' + t(key) + '</h1>';
const button = (key, style, extra = '') =>
  '<button type="button" class="' + style + '" data-action="' + key + '"' + extra + '>' + t(key) + '</button>';

function consentPage() {
  return heading('page') + '<h2 id="purpose">' + t('consentTitle') + '</h2>' +
    '<p id="consent-purpose">' + t('consentPurpose') + '</p><p id="consent-scope" class="injury-intro">' +
    t('consentScope') + '</p>' + (withdrawn ? '<p role="status">' + t('withdrawn') + '</p>' : '') +
    '<div class="injury-decisions">' +
    button('accept', 'btn', ' aria-describedby="consent-purpose consent-scope"') +
    button('decline', 'btn') + '</div>';
}

function samplePicker() {
  return '<details class="svc-summary"><summary>' + t('cases') + '</summary><div class="injury-switcher">' +
    Object.keys(cases).map(id => '<button type="button" data-sample="' + id + '" aria-pressed="' +
      String(sample === id) + '">' + sampleName(id) + '</button>').join('') + '</div></details>';
}

function documentsPage() {
  return heading('documentTitle') + note('accepted', 'injury-compact') + note('documentIntro') +
    '<div class="injury-key"><h2>' + t('currentSample') + '</h2><p id="injury-sample" aria-live="polite">' +
    sampleName(sample) + '</p></div><div class="svc-actions">' + button('use', 'btn btn-pri') + '</div>' +
    samplePicker() + button('withdraw', 'injury-tertiary');
}

function office() {
  return '<section class="injury-key"><h2>' + t('office') + '</h2><p><strong>' + t('officeName') +
    '</strong><br>' + t('officeNumber') + '</p></section>';
}

function outcomePage() {
  const body = outcome.kind === 'review'
    ? heading('review') + note(outcome.reason, 'injury-compact') + note('reviewCopy') + office()
    : heading('orientation') + note('orientationCopy') + '<section class="injury-key"><h2>' + t('keep') +
      '</h2><ul><li>' + t('incident') + '</li><li>' + t('records') + '</li></ul></section>';
  return body + '<div class="svc-actions">' + button('chooseAnother', 'btn') + button('withdraw', 'injury-tertiary') +
    '</div><details class="svc-summary"><summary>' + t('provenance') + '</summary><p>' + t('source') + ' ' +
    packVersion + '</p></details>';
}

function render(moveFocus = false) {
  const kind = stage === 'result' && consent ? outcome.kind : stage;
  const content = stage === 'documents' && consent ? documentsPage() :
    stage === 'result' && consent ? outcomePage() :
    stage === 'denied' ? heading('deniedTitle') + note('deniedCopy') + office() + button('retry', 'btn') : consentPage();
  surface.innerHTML = '<section class="svc-panel injury-panel' + (stage === 'consent' ? ' injury-consent' : '') +
    '" data-kind="' + kind + '" aria-labelledby="injury-heading">' + content + '</section>';
  if (moveFocus) {
    window.scrollTo(0, 0);
    byId('injury-heading').focus({ preventScroll: true });
  }
}

function reset(showWithdrawal = false) {
  consent = false;
  outcome = null;
  sample = initialSample;
  stage = 'consent';
  withdrawn = showWithdrawal;
}

function updateChrome() {
  document.documentElement.lang = serviceFormat.LANG[lang];
  document.title = t('page') + ' · Interdomestik';
  localeTrigger.textContent = languages[lang].short;
  localeTrigger.setAttribute('aria-label', localeTrigger.textContent + ' · ' + t('locale') + ' · ' + languages[lang].name);
  for (const entry of locale.querySelectorAll('[data-lang]')) {
    entry.setAttribute('aria-pressed', String(entry.dataset.lang === lang));
  }
  byId('skip').textContent = t('skip');
  byId('limited').textContent = t('limit');
  renderServiceNav('03', lang, theme, palette);
  const to = theme === 'dark' ? 'light' : 'dark';
  mode.dataset.to = to;
  mode.href = '?' + new URLSearchParams({ ...Object.fromEntries(query), rast: initialSample, loc: lang, palette, theme: to, ...(fromMember ? { from: 'member' } : {}) });
  mode.setAttribute('aria-label', t(to));
  mode.innerHTML = '<span class="svc-theme-mark" aria-hidden="true"></span><span class="svc-theme-label">' + t(to) + '</span>';
}

surface.addEventListener('click', event => {
  const item = event.target.closest('button');
  if (!item) return;
  if (consent && stage === 'documents' && Object.hasOwn(cases, item.dataset.sample)) {
    sample = item.dataset.sample;
    byId('injury-sample').textContent = sampleName(sample);
    for (const option of surface.querySelectorAll('[data-sample]')) {
      option.setAttribute('aria-pressed', String(option === item));
    }
    return;
  }

  const action = item.dataset.action;
  if (action === 'accept' && stage === 'consent') {
    consent = true;
    withdrawn = false;
    stage = 'documents';
  } else if (action === 'decline' && stage === 'consent') {
    reset();
    stage = 'denied';
  } else if (action === 'use' && stage === 'documents' && consent) {
    outcome = reviewSample(sample, consent);
    stage = 'result';
  } else if (action === 'withdraw' && consent) {
    reset(true);
  } else if (action === 'chooseAnother' && stage === 'result' && consent) {
    outcome = null;
    stage = 'documents';
  } else if (action === 'retry' && stage === 'denied') {
    reset();
  } else {
    return;
  }
  render(true);
});

function savePreferences() {
  history.replaceState(null, '', '?' + new URLSearchParams({ ...Object.fromEntries(query), rast: initialSample, loc: lang, theme, palette, ...(fromMember ? { from: 'member' } : {}) }));
  updateChrome();
  render();
}

locale.addEventListener('click', event => {
  const selected = event.target.closest('[data-lang]')?.dataset.lang;
  if (!codes.includes(selected)) return;
  lang = selected;
  locale.open = false;
  savePreferences();
  localeTrigger.focus({ preventScroll: true });
});

function closeLanguage() {
  locale.open = false;
  localeTrigger.focus({ preventScroll: true });
}
locale.addEventListener('keydown', event => {
  if (event.key === 'Escape' && locale.open) {
    event.preventDefault();
    closeLanguage();
  }
});
document.addEventListener('click', event => {
  if (locale.open && !locale.contains(event.target)) locale.open = false;
});

mode.addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  theme = mode.dataset.to;
  applyServiceTheme(theme, palette);
  savePreferences();
});

window.addEventListener('pagehide', () => {
  reset();
  render();
});

updateChrome();
render();
