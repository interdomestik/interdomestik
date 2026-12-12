import { applyServiceTheme, fromMember, renderServiceNav, serviceFormat } from '../sherbimet-nav.mjs?v=fable1';
import { memberCase } from './qasja.mjs?v=11';
import { languages, strings } from './teksti.mjs';

const byId = id => document.getElementById(id);
const surface = byId('surface');
const locale = byId('locale');
const trigger = byId('locale-trigger');
const mode = byId('mode');
const query = new URLSearchParams(location.search);
const codes = Object.keys(languages);
const palette = 'kobalt';
const requested = query.get('loc');
const preferred = requested === 'sr-Latn' ? 'sr' : requested;
let lang = codes.includes(preferred) ? preferred : 'sq';
let theme = 'light';
let state = 'consent';
let consent = false;
let selected = null;
let outcome = null;
let sampleModule;
let revision = 0;
let message = '';

const t = key => strings[key][codes.indexOf(lang)];
const h = key => '<h1 id="invalidity-heading" tabindex="-1">' + t(key) + '</h1>';
const p = key => '<p>' + t(key) + '</p>';
const button = (key, style, extra = '') => '<button type="button" class="' + style +
  '" data-action="' + key + '"' + extra + '>' + t(key) + '</button>';
const list = keys => '<ul>' + keys.map(key => '<li>' + t(key) + '</li>').join('') + '</ul>';

function pageURL(other = theme) {
  const next = new URLSearchParams(query);
  next.set('loc', lang);
  next.set('theme', other);
  next.set('palette', palette);
  if (fromMember) next.set('from', 'member');
  return '?' + next;
}

function updateChrome() {
  document.documentElement.lang = serviceFormat.LANG[lang];
  document.title = t('title') + ' · Interdomestik';
  trigger.textContent = languages[lang].short;
  trigger.setAttribute('aria-label', trigger.textContent + ' · ' + t('locale') + ' · ' + languages[lang].name);
  for (const item of locale.querySelectorAll('[data-lang]')) {
    item.setAttribute('aria-pressed', String(item.dataset.lang === lang));
  }
  byId('skip').textContent = t('skip');
  byId('limited').textContent = t('limit');
  renderServiceNav('05', lang, theme, palette);
  const other = theme === 'dark' ? 'light' : 'dark';
  mode.dataset.to = other;
  mode.href = pageURL(other);
  mode.setAttribute('aria-label', t(other));
  mode.title = t(other);
  mode.innerHTML = '<span class="svc-theme-mark" aria-hidden="true"></span><span class="svc-theme-label">' + t(other) + '</span>';
}

function blockedPage() {
  const lab = '../green-card-mobile/?' + new URLSearchParams({ screen:'home', hapu:palette, viewport:'phone', theme, locale:lang });
  const signIn = '../green-card-mobile/' + theme + '/' + palette + '/platforma/radha/member-join.html?' +
    new URLSearchParams({ pilot: 'shkup', loc: lang }) + '#signin';
  return h('restricted') + p('restrictedBody') + '<div class="svc-actions">' +
    '<a class="btn btn-pri" href="' + signIn + '">' + t('signIn') + '</a>' +
    '<a class="btn" href="' + lab + '">' + t('example') + '</a></div>';
}

function consentPage() {
  return h('title') + '<h2>' + t('consent') + '</h2><p id="invalidity-purpose">' + t('consentPurpose') +
    '</p><p id="invalidity-scope">' + t('consentScope') + '</p>' +
    (message ? '<p role="status">' + t(message) + '</p>' : '') + '<div class="invalidity-choices">' +
    button('accept', 'btn', ' aria-describedby="invalidity-purpose invalidity-scope"') +
    button('decline', 'btn') + '</div>';
}

function declinedPage() {
  return h('denied') + p('deniedBody') + '<section class="invalidity-key"><h2>' + t('office') +
    '</h2>' + p('officeNumber') + '</section>' + button('retry', 'btn');
}

function actions(next) {
  return '<div class="svc-actions">' + button(next, next === 'use' ? 'btn btn-pri' : 'btn') +
    button('withdraw', 'invalidity-line') + '</div>';
}

function preparePage(context) {
  const buttons = Object.keys(sampleModule.cases).map(id => '<button type="button" data-example="' + id +
    '" aria-pressed="' + String(id === selected) + '">' + t(id) + '</button>').join('');
  return h('dossiers') + '<p class="invalidity-context" data-case-ref>' + t('caseRef') + ' · ' + context.ref + '</p>' +
    p('readyNote') + '<p><strong>' + t(selected) + '</strong></p>' + actions('use') +
    '<details class="svc-summary"><summary>' + t('cases') + '</summary><div class="invalidity-list">' + buttons + '</div></details>';
}

function reviewRecord(record) {
  return '<details class="svc-summary invalidity-record" data-review-record><summary>' + t('record') +
    '</summary><dl><div><dt>' + t('version') + '</dt><dd>' + (record.table ?? t('noVersion')) + '</dd></div>' +
    '<div><dt>' + t('evidence') + '</dt><dd>' + list(record.evidence) + '</dd></div>' +
    '<div><dt>' + t('outcome') + '</dt><dd>' + t(record.kind + 'Title') + '</dd></div>' +
    '<div><dt>' + t('rationale') + '</dt><dd>' + t(record.kind + 'Body') + '</dd></div></dl>' + p('source') + '</details>';
}

function resultPage(context) {
  const { kind, missing, reviewer } = outcome;
  const owner = kind === 'returned' ? 'memberStep' : reviewer ? reviewer : 'officeStep';
  const key = missing ? '<h2>' + t('gap') + '</h2>' + list(missing) : '<h2>' + t('next') + '</h2>' + p(owner);
  return h(kind + 'Title') + '<p class="invalidity-context" data-case-ref>' + t('caseRef') + ' · ' + context.ref +
    '</p>' + p(kind + 'Body') + '<section class="invalidity-key">' + key + '</section>' +
    actions('another') + reviewRecord(outcome);
}

function clear(next = 'consent', status = '') {
  revision++;
  consent = false;
  outcome = null;
  selected = null;
  state = next;
  message = status;
}

function render(focus = false) {
  const context = memberCase(query);
  if (!context && (consent || state !== 'consent')) clear();
  const visible = !context ? 'restricted' : state === 'result' ? outcome.kind : state;
  const content = !context ? blockedPage() : state === 'denied' ? declinedPage() :
    state === 'prepare' && consent ? preparePage(context) :
    state === 'result' && consent ? resultPage(context) : consentPage();
  surface.innerHTML = '<section class="svc-panel invalidity-panel" data-state="' + visible +
    '" aria-labelledby="invalidity-heading">' + content + '</section>';
  if (focus) {
    window.scrollTo(0, 0);
    byId('invalidity-heading').focus({ preventScroll: true });
  }
}

async function grant(control) {
  const attempt = ++revision;
  control.disabled = true;
  try {
    sampleModule ??= await import('./skenaret.mjs');
    if (attempt !== revision) return;
    if (!memberCase(query)) { render(true); return; }
    const desired = query.get('rast');
    selected = Object.hasOwn(sampleModule.cases, desired) ? desired : 'gati';
    consent = true;
    state = 'prepare';
    message = '';
  } catch {
    if (attempt !== revision) return;
    message = 'unavailable';
  }
  render(true);
}

surface.addEventListener('click', async event => {
  const item = event.target.closest('button');
  if (!item) return;
  const context = memberCase(query);
  if (!context) { render(true); return; }
  const { action, example } = item.dataset;
  if (action === 'accept' && state === 'consent') { await grant(item); return; }
  if (action === 'decline' && state === 'consent') clear('denied');
  else if (action === 'retry' && state === 'denied') clear();
  else if (action === 'withdraw' && consent) clear('consent', 'withdrawn');
  else if (action === 'another' && state === 'result' && consent) { outcome = null; state = 'prepare'; }
  else if (action === 'use' && state === 'prepare' && consent) {
    outcome = sampleModule.prepareReview(selected, Boolean(context), consent);
    state = 'result';
  } else if (state === 'prepare' && consent && Object.hasOwn(sampleModule.cases, example)) {
    selected = example;
  } else return;
  render(true);
});

locale.addEventListener('click', event => {
  const selectedLocale = event.target.closest('[data-lang]')?.dataset.lang;
  if (!codes.includes(selectedLocale)) return;
  lang = selectedLocale;
  locale.open = false;
  history.replaceState(null, '', pageURL());
  updateChrome();
  render();
  trigger.focus({ preventScroll: true });
});

locale.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !locale.open) return;
  event.preventDefault();
  locale.open = false;
  trigger.focus({ preventScroll: true });
});
document.addEventListener('click', event => {
  if (locale.open && !locale.contains(event.target)) locale.open = false;
});
mode.addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  theme = mode.dataset.to;
  applyServiceTheme(theme, palette);
  history.replaceState(null, '', pageURL());
  updateChrome();
  render();
});
window.addEventListener('pagehide', () => { clear(); render(); });
window.addEventListener('storage', () => { if (!memberCase(query)) { updateChrome(); render(); } });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !memberCase(query)) render();
});

updateChrome();
render();
