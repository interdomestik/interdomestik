import { applyServiceTheme, fromMember, hasPilotMemberSession, renderServiceNav, serviceFormat, serviceHref } from '../sherbimet-nav.mjs?v=fable-sr';
import { fixtures, getOutcome, getPublicExample, pack, publicPack } from './skenaret.mjs';
import { languages, strings } from './teksti.mjs';

const query = new URLSearchParams(location.search);
const memberView = fromMember && hasPilotMemberSession();
const sampleRequested = query.getAll('demo02').length === 1 && query.get('demo02') === '1';
const exampleModes = ['known', 'dateOnly', 'channelOnly', 'unknown'];
const publicNotice = exampleModes.includes(query.get('noticeDemo')) ? query.get('noticeDemo') : 'unknown';
const byId = id => document.getElementById(id);
const surface = byId('surface');
const locale = byId('locale');
const localeTrigger = byId('locale-trigger');
const mode = byId('mode');
const examples = byId('examples');
const palette = 'kobalt';
const languageCodes = Object.keys(languages);
const countries = ['MK', 'KS', 'AL', 'ZZ'];
const claimTypes = ['vehicle', 'injury', 'other'];
const phases = ['prepare', 'submitted', 'supplement', 'refused'];
const extraFields = {
  submitted: ['proof', 'proof', [['receipt', 'receiptChoice'], ['missing', 'missingChoice']]],
  supplement: ['notice', 'noticeField', [['known', 'knownChoice'], ['unknown', 'unknownChoice'], ['conflict', 'conflictChoice']]],
};

const requested = query.get('loc');
const preferred = requested === 'sr-Latn' ? 'sr' : requested;
let lang = languageCodes.includes(preferred) ? preferred : requested ? 'en' : 'sq';
let theme = 'light';
let scenario = Object.hasOwn(fixtures, query.get('rast')) ? query.get('rast') : 'pergatit';
let data = { ...fixtures[scenario] };
let showingResult = query.get('pamja') === 'udhezimi';

const t = key => strings[key][languageCodes.indexOf(lang)];
const publicLocale = () => ['sq', 'mk'].includes(lang);
const publicExample = () => !memberView && sampleRequested && publicLocale();
function updateURL(method) {
  const params = new URLSearchParams({ ...Object.fromEntries(query), rast: scenario, loc: lang, theme, palette });
  if (showingResult) params.set('pamja', 'udhezimi');
  else params.delete('pamja');
  if (memberView) params.set('from', 'member');
  history[method]({ showingResult, data: { ...data }, scenario }, '', '?' + params);
}

function updateChrome() {
  document.documentElement.lang = serviceFormat.LANG[lang];
  document.title = t('title') + ' · Interdomestik';
  localeTrigger.textContent = languages[lang].short;
  localeTrigger.setAttribute('aria-label', localeTrigger.textContent + ' · ' + t('locale') + ' · ' + languages[lang].name);
  for (const button of locale.querySelectorAll('[data-lang]')) {
    button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
  }
  byId('skip').textContent = t('skip');
  renderServiceNav('02', lang, theme, palette);
  byId('limited').textContent = t('limit');

  const to = theme === 'dark' ? 'light' : 'dark';
  mode.dataset.to = to;
  mode.href = '?' + new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(location.search)), theme: to });
  mode.setAttribute('aria-label', t(to));
  mode.title = t(to);
  mode.innerHTML = '<span class="svc-theme-mark" aria-hidden="true"></span><span class="svc-theme-label">' + t(to) + '</span>';

  examples.setAttribute('aria-label', t('cases'));
  examples.innerHTML = memberView ? '<details class="svc-fixtures"><summary>' + t('cases') + '</summary><div>' +
    Object.keys(fixtures).map(key => '<button type="button" data-fixture="' + key + '">' + t(key) + '</button>').join('') +
    '</div></details>' : '';
}

function choice(name, label, options) {
  const entries = options.map(option => Array.isArray(option) ? option : [option, option]);
  const radios = entries.map(([value, key]) => '<label class="svc-check"><input type="radio" name="' +
    name + '" value="' + value + '"' + (value === data[name] ? ' checked' : '') +
    '><span>' + t(key) + '</span></label>').join('');
  return '<fieldset id="proc-' + name + '"><legend>' + t(label) +
    '</legend><div class="proc-radios">' + radios + '</div></fieldset>';
}

function extraField() {
  const field = extraFields[data.phase];
  return field && data.claim === 'vehicle' && data.country === 'MK' ? choice(...field) : '';
}

function form() {
  return '<form class="svc-panel" aria-labelledby="proc-heading"><h1 id="proc-heading" tabindex="-1">' + t('title') +
    '</h1><div class="svc-fields">' +
    choice('country', 'country', countries) + choice('claim', 'type', claimTypes) + choice('phase', 'phase', phases) +
    '<div id="extra-field">' + extraField() + '</div></div><div class="svc-actions"><button class="btn btn-pri" type="submit">' +
    t('show') + '</button></div></form>';
}

function detail(key, contents) {
  return '<details class="svc-summary" id="info-' + key + '"><summary>' + t(key) + '</summary>' + contents + '</details>';
}

function provenance(activePack = pack, publicResult = false) {
  const rows = [['packVersion', activePack.version], ['source', activePack.source], ['reviewer', t('reviewPending')],
    ['effective', serviceFormat.el(activePack.effective, lang)], ['limits', t('scope')]];
  if (publicResult) rows.unshift(['country', activePack.jurisdiction]);
  return detail('provenance', '<dl>' + rows.map(([key, value]) =>
    '<div><dt>' + t(key) + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>');
}

function documents(outcome) {
  return '<ul>' + outcome.documents.map(key => '<li>' + t(key) + '</li>').join('') + '</ul>';
}

function information(outcome, showsProof) {
  const steps = ['Step1', 'Step2'].map(suffix => '<li>' + t(outcome.phase + suffix) + '</li>').join('');
  const other = showsProof
    ? detail('documents', documents(outcome))
    : detail('proofHeading', '<p>' + t(outcome.proof) + '</p>');
  return detail('steps', '<ol>' + steps + '</ol>') + other + detail('escalation', '<p>' + t(outcome.escalation) + '</p>');
}

function essentials(key, content) {
  return '<section class="proc-key" aria-labelledby="result-content-title"><h2 id="result-content-title">' +
    t(key) + '</h2>' + content + '</section>';
}

function deadline(outcome) {
  if (!outcome.deadline) {
    return '<p class="proc-deadline"><b>' + t('deadline') + '</b><span>' + t('deadlineUnverified') + '</span></p>';
  }
  return '<p class="proc-deadline" data-kind="notice"><b>' + t('deadlineExample') +
    '</b>' + serviceFormat.el(outcome.deadline, lang) + '<span>' +
    t('deadlineNote') + '</span></p>';
}

function result() {
  const outcome = getOutcome(data);
  const hasGuide = outcome.kind === 'guide' || outcome.kind === 'missing';
  const tag = { guide: 'nextStep', missing: 'missingProof', review: 'needsReview', outside: 'outside' }[outcome.kind];
  const heading = outcome.kind === 'guide' ? outcome.phase + 'Title' : outcome.kind === 'missing' ? 'proofTitle' : 'reviewTitle';
  const lead = outcome.kind === 'guide' ? outcome.phase + 'Body' : outcome.kind === 'missing' ? 'proofBody' : outcome.reason;
  const showsProof = outcome.phase === 'submitted';
  const contact = data.claim === 'injury'
    ? '<a class="svc-route" href="' + serviceHref('03', lang, theme, palette) + '">' + t('injuryHelp') + '</a>'
    : '<p><strong>' + t('officeName') + '</strong><br>' + t('officeNumber') + '</p>';
  const details = hasGuide ? information(outcome, showsProof) :
    data.claim === 'injury' ? '' : detail('officeDetails', '<p>' + t('officeBring') + '</p>');
  const next = !hasGuide ? essentials(data.claim === 'injury' ? 'injuryRoute' : 'office', contact) :
    showsProof ? essentials('proofHeading', '<p>' + t(outcome.proof) + '</p>') :
      essentials('documents', documents(outcome));

  return '<section class="svc-panel proc-card" data-kind="' + outcome.kind + '" aria-labelledby="proc-heading">' +
    '<p class="proc-tag">' + t(tag) + '</p><h1 id="proc-heading" tabindex="-1">' + t(heading) + '</h1><p class="proc-lead">' +
    t(lead) + '</p>' + next + (hasGuide ? deadline(outcome) : '') +
    '<div class="proc-information">' + details + provenance() + '</div>' +
    '<button class="proc-back" type="button" data-back>' + t('change') + '</button></section>';

}

function publicLanding() {
  const demo = new URL(location.href);
  demo.searchParams.set('demo02', '1');
  demo.searchParams.delete('pamja');
  return '<section class="svc-panel" data-procedure-public-closed><h1 id="proc-heading" tabindex="-1">' + t('title') + '</h1>' +
    '<p>' + (publicLocale() ? t('publicPending') : t('limit')) + '</p>' +
    '<div class="svc-actions"><a class="btn btn-pri" href="' + serviceHref('01', lang, theme, palette) + '">' + t('publicBasis') + '</a>' +
    (publicLocale() ? '<a class="btn" data-procedure-demo href="' + demo.pathname + '?' + demo.searchParams + '">' + t('publicDemoLink') + '</a>' : '') +
    '</div></section>';
}

function publicForm() {
  return '<form class="svc-panel" aria-labelledby="proc-heading" data-procedure-synthetic><h1 id="proc-heading" tabindex="-1">' +
    t('publicDemoLink') + '</h1><p>' + t('limit') + '</p><div class="svc-fields">' +
    choice('claim', 'type', ['vehicle', 'other']) + choice('phase', 'phase', ['prepare', 'submitted', 'supplement', 'refused']) +
    '</div><div class="svc-actions"><button class="btn btn-pri" type="submit">' + t('show') + '</button></div></form>';
}

function publicResult() {
  const step = getPublicExample({ ...data, notice: publicNotice });
  const next = step
    ? essentials('documents', documents(step)) + '<p>' + t(step.proof) + '</p>' +
      (step.date ? '<p class="proc-deadline">' + t('deadlineExample') + ' ' + serviceFormat.el(step.date, lang) + '</p>' : '<p>' + t('verifyDate') + '</p>') +
      (step.channel ? '<p>' + t(step.channel) + '</p>' : '<p>' + t('verifyChannel') + '</p>')
    : '<p>' + t('publicNoExample') + '</p>';
  return '<section class="svc-panel proc-card" data-procedure-synthetic aria-labelledby="proc-heading">' +
    '<h1 id="proc-heading" tabindex="-1">' + t('publicDemoLink') + '</h1><p>' + t('limit') + '</p>' +
    next + provenance(publicPack, true) +
    '<button class="proc-back" type="button" data-back>' + t('change') + '</button></section>';
}

function render(moveFocus = false) {
  surface.dataset.stage = showingResult ? 'result' : 'form';
  surface.innerHTML = memberView ? (showingResult ? result() : form()) :
    publicExample() ? (showingResult ? publicResult() : publicForm()) : publicLanding();
  if (moveFocus) {
    window.scrollTo(0, 0);
    byId('proc-heading').focus({ preventScroll: true });
  }
}

function go(next) {
  showingResult = next;
  updateURL('pushState');
  render(true);
}

surface.addEventListener('change', event => {
  const radio = event.target;
  if (radio.type !== 'radio' || !radio.checked) return;
  const { name, value } = radio;
  if (name === 'phase' && value !== data.phase) {
    data.proof = 'missing';
    data.notice = 'unknown';
  }
  data[name] = value;
  if (memberView && ['claim', 'country', 'phase'].includes(name)) byId('extra-field').innerHTML = extraField();
  updateURL('replaceState');
});

surface.addEventListener('submit', event => {
  event.preventDefault();
  go(true);
});

surface.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button?.hasAttribute('data-back')) go(false);
});

examples.addEventListener('click', event => {
  const name = event.target.closest('[data-fixture]')?.dataset.fixture;
  if (!Object.hasOwn(fixtures, name)) return;
  scenario = name;
  data = { ...fixtures[name] };
  examples.querySelector('details').open = false;
  go(false);
});

locale.addEventListener('click', event => {
  const chosen = event.target.closest('[data-lang]')?.dataset.lang;
  if (!languageCodes.includes(chosen)) return;
  lang = chosen;
  locale.open = false;
  updateURL('replaceState');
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
  updateURL('replaceState');
  updateChrome();
  render();
});

window.addEventListener('popstate', event => {
  if (!event.state?.data) return;
  ({ data, scenario, showingResult } = event.state);
  updateChrome();
  render(true);
});

if (history.state?.scenario === scenario && history.state.showingResult === showingResult) {
  data = history.state.data;
}
updateURL('replaceState');
updateChrome();
render();
