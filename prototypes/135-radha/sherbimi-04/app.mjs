import { applyServiceTheme, fromMember, renderServiceNav, serviceFormat } from '../sherbimet-nav.mjs?v=fable-sr';
import { evaluateFixture, fixtures, packVersion, phaseDefault } from './skenaret.mjs';
import { languages, strings } from './teksti.mjs';

const byId = id => document.getElementById(id);
const surface = byId('surface');
const examples = byId('examples');
const locale = byId('locale');
const localeTrigger = byId('locale-trigger');
const mode = byId('mode');
const query = new URLSearchParams(location.search);
const codes = Object.keys(languages);
const palette = 'kobalt';
const requested = query.get('loc');
const preferred = requested === 'sr-Latn' ? 'sr' : requested;
let lang = codes.includes(preferred) ? preferred : requested ? 'en' : 'sq';
let theme = 'light';
let fixture = Object.hasOwn(fixtures, query.get('rast')) ? query.get('rast') : 'para';
let showing = query.get('pamja') === 'udhezimi';

const t = key => strings[key][codes.indexOf(lang)];
const heading = key => '<h1 id="vehicle-heading" tabindex="-1">' + t(key) + '</h1>';
const number = value => serviceFormat.number(value, lang, Number.isInteger(value) ? 0 : 2);

function url(nextTheme = theme) {
  const next = new URLSearchParams({ ...Object.fromEntries(query), rast: fixture, loc: lang, theme: nextTheme, palette });
  if (fromMember) next.set('from', 'member');
  if (showing) next.set('pamja', 'udhezimi');
  else next.delete('pamja');
  return '?' + next;
}

function save(method = 'replaceState') {
  history[method]({ fixture, showing }, '', url());
}

function updateChrome() {
  document.documentElement.lang = serviceFormat.LANG[lang];
  document.title = t('title') + ' · Interdomestik';
  localeTrigger.textContent = languages[lang].short;
  localeTrigger.setAttribute('aria-label', localeTrigger.textContent + ' · ' + t('locale') + ' · ' + languages[lang].name);
  for (const choice of locale.querySelectorAll('[data-lang]')) {
    choice.setAttribute('aria-pressed', String(choice.dataset.lang === lang));
  }
  byId('skip').textContent = t('skip');
  byId('limited').textContent = t('limit');
  renderServiceNav('04', lang, theme, palette);
  const other = theme === 'dark' ? 'light' : 'dark';
  mode.dataset.to = other;
  mode.href = url(other);
  mode.setAttribute('aria-label', t(other));
  mode.title = t(other);
  mode.innerHTML = '<span class="svc-theme-mark" aria-hidden="true"></span><span class="svc-theme-label">' + t(other) + '</span>';
}

function examplePicker() {
  const buttons = Object.keys(fixtures).map(id => '<button type="button" data-example="' + id +
    '" aria-pressed="' + String(id === fixture) + '">' + t(id) + '</button>').join('');
  examples.setAttribute('aria-label', t('cases'));
  examples.innerHTML = '<details class="svc-fixtures"><summary>' + t('cases') + '</summary><div>' + buttons + '</div></details>';
}

function pickPhase() {
  const active = fixtures[fixture].phase;
  const options = Object.keys(phaseDefault).map(phase =>
    '<label class="svc-check"><input type="radio" name="phase" value="' + phase + '"' +
    (active === phase ? ' checked' : '') + '><span>' + t(phase) + '</span></label>').join('');
  return '<form class="svc-panel" aria-labelledby="vehicle-heading">' + heading('title') +
    '<fieldset><legend>' + t('question') + '</legend><div class="vehicle-radio">' + options + '</div></fieldset>' +
    '<p id="vehicle-sample" class="vehicle-eyebrow">' + t('alreadyPicked') + ' · ' + t(fixture) + '</p>' +
    '<div class="svc-actions"><button type="submit" class="btn btn-pri">' + t('show') + '</button></div></form>';
}

function section(label, content) {
  return '<section class="vehicle-key"><h2>' + t(label) + '</h2>' + content + '</section>';
}

function detail(label, content) {
  return '<details class="svc-summary"><summary>' + t(label) + '</summary><div class="vehicle-detail">' + content + '</div></details>';
}

function list(keys) {
  return '<ul>' + keys.map(key => '<li>' + t(key) + '</li>').join('') + '</ul>';
}

function values(estimate, offer, currency) {
  return '<dl class="vehicle-data"><div><dt>' + t('repair') + '</dt><dd>' + number(estimate) + ' ' + currency +
    '</dd></div><div><dt>' + t('insurerOffer') + '</dt><dd>' + number(offer) + ' ' + currency + '</dd></div></dl>';
}

function difference(data) {
  return section('difference', '<p class="vehicle-difference" data-difference="' + data.difference + '">' +
    number(data.difference) + ' <span>' + data.currency + '</span></p>' +
    values(data.estimateTotal, data.offerTotal, data.currency) + '<p class="vehicle-excluded">' + t('excluded') + '</p>');
}

function basis(data) {
  const rows = data.lines.map(({ key, estimate, offer }) => '<div class="vehicle-row" data-comparison-line="' + key +
    '"><h3>' + t(key) + '</h3>' + values(estimate, offer, data.currency) + '</div>').join('');
  return detail('breakdown', '<p>' + t('formula') + '</p>' + rows);
}

function result() {
  const outcome = evaluateFixture(fixture);
  const { kind, phase, evidence, missing, reason, compared } = outcome;
  const office = section('office', '<p><strong>' + t('officeName') + '</strong><br>' + t('officeNumber') + '</p>');
  const content = {
    prepare: () => section('nextEvidence', list(evidence)),
    inspect: () => section('nextEvidence', list(evidence)),
    missing: () => section('missingDocs', list(missing)),
    comparison: () => difference(compared),
    incomparable: () => '<p class="vehicle-key">' + t('noDelta') + '</p>',
    review: () => '<p class="vehicle-eyebrow">' + t(reason) + '</p>' + office,
  };
  const source = detail('source', '<p>' + t('sampleSource') + '</p><p>' + packVersion +
    ' · SRS §22.1.18–20</p>' + (compared ? '<p>' + t('uncertainty') + '</p>' : '') +
    (phase === 'offer' ? '<p data-negotiation="blocked">' + t('negotiation') + '</p>' : ''));
  const showEvidence = !['prepare','inspect'].includes(kind);
  return '<section class="svc-panel vehicle-result" data-kind="' + kind + '" aria-labelledby="vehicle-heading">' +
    '<p class="vehicle-eyebrow">' + t(phase) + '</p>' + heading(kind + 'Title') + '<p>' + t(kind + 'Body') + '</p>' +
    content[kind]() + (compared ? basis(compared) : '') + (showEvidence ? detail('evidence', list(evidence)) : '') +
    source + '<button type="button" class="vehicle-link" data-action="back">' + t('back') + '</button></section>';
}

function render(focus = false) {
  surface.innerHTML = showing ? result() : pickPhase();
  examplePicker();
  if (focus) {
    window.scrollTo(0, 0);
    byId('vehicle-heading').focus({ preventScroll: true });
  }
}

function navigate(next) {
  showing = next;
  save('pushState');
  updateChrome();
  render(true);
}

surface.addEventListener('change', event => {
  if (event.target.name !== 'phase') return;
  fixture = phaseDefault[event.target.value];
  byId('vehicle-sample').textContent = t('alreadyPicked') + ' · ' + t(fixture);
  examplePicker();
  save();
  mode.href = url(mode.dataset.to);
});

surface.addEventListener('submit', event => {
  event.preventDefault();
  navigate(true);
});

surface.addEventListener('click', event => {
  if (event.target.closest('[data-action=back]')) navigate(false);
});

examples.addEventListener('click', event => {
  const id = event.target.closest('[data-example]')?.dataset.example;
  if (!Object.hasOwn(fixtures, id)) return;
  fixture = id;
  navigate(false);
});

locale.addEventListener('click', event => {
  const id = event.target.closest('[data-lang]')?.dataset.lang;
  if (!codes.includes(id)) return;
  lang = id;
  locale.open = false;
  save();
  updateChrome();
  render();
  localeTrigger.focus({ preventScroll: true });
});
locale.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !locale.open) return;
  event.preventDefault();
  locale.open = false;
  localeTrigger.focus({ preventScroll: true });
});
document.addEventListener('click', event => {
  if (locale.open && !locale.contains(event.target)) locale.open = false;
});

mode.addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  theme = mode.dataset.to;
  applyServiceTheme(theme, palette);
  save();
  updateChrome();
});

window.addEventListener('popstate', () => {
  const current = new URLSearchParams(location.search);
  fixture = Object.hasOwn(fixtures, current.get('rast')) ? current.get('rast') : 'para';
  showing = current.get('pamja') === 'udhezimi';
  save();
  updateChrome();
  render(true);
});

save();
updateChrome();
render();
