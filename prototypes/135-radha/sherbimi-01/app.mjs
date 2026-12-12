import { applyServiceTheme, renderServiceNav, serviceFormat, serviceHref } from '../sherbimet-nav.mjs?v=fable-sr';
import { languages, strings } from './teksti.mjs';
import { blank, documentKeys, fixtures, outcome, packVersion, parseIncidentDate, scopeIssue } from './skenaret.mjs';

const query = new URLSearchParams(location.search);
const localeControl = document.getElementById('locale');
const localeTrigger = document.getElementById('locale-trigger');
const localeLabels = { sq: ['SQ', 'Shqip'], mk: ['МК', 'Македонски'], en: ['EN', 'English'], sr: ['SR', 'Srpski'] };
const desktopLayout = matchMedia('(min-width: 930px)');
const surface = document.getElementById('surface');
const examples = document.getElementById('examples');
const themeControl = document.getElementById('mode');
const intro = document.getElementById('intro');
const palette = 'kobalt';
const fixtureNames = [...Object.keys(fixtures), 'blank'];
const countryOptions = [['MK', 'mkCountry'], ['ZZ', 'otherCountry']];
const yesNo = [['yes', 'yes'], ['no', 'no'], ['unknown', 'unknown']];
const labelKeys = { country: 'country', injury: 'injury', incidentDate: 'date', connection: 'connection',
  responsibility: 'responsibility', coverage: 'coverage' };
const reasonKeys = {
  country: 'reasonCountry', injury: 'reasonInjury', unknownInjury: 'reasonUnknownInjury',
  disputed: 'reasonDisputed', ruleUnavailable: 'reasonRuleUnavailable', dateMissing: 'reasonDateMissing',
  linkUnclear: 'reasonLinkUnclear', responsibilityUnknown: 'reasonResponsibilityUnknown',
  coverageUnknown: 'reasonCoverageUnknown',
};
const firstFields = ['country', 'injury', 'incidentDate', 'connection'];
const secondFields = ['responsibility', 'coverage'];
const requested = query.get('loc');
const preferred = requested === 'sr-Latn' ? 'sr' : requested;
let lang = languages.includes(preferred) ? preferred : requested ? 'en' : 'sq';
let theme = 'light';
let fixture = fixtureNames.includes(query.get('rast')) ? query.get('rast') : 'plote';
let data = structuredClone(fixture === 'blank' ? blank : fixtures[fixture]);
let stage = 'incident';

const t = key => strings[key][languages.indexOf(lang)];
const setText = (id, key) => { document.getElementById(id).textContent = t(key); };
const linkPublic = hash => '../green-card-mobile/' + theme + '/' + palette +
  '/platforma/radha/public.html?pilot=shkup&loc=' + lang + '#' + hash;

function updateURL(mode) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries({ rast: fixture, loc: lang, theme, palette })) url.searchParams.set(key, value);
  url.hash = stage === 'incident' ? '' : stage;
  history[mode]({ svc01: stage }, '', url);
}

function linkTheme() {
  const other = theme === 'dark' ? 'light' : 'dark';
  const to = new URL(location.href);
  to.searchParams.set('theme', other);
  themeControl.dataset.to = other;
  themeControl.setAttribute('aria-label', t(other));
  themeControl.title = t(other);
  themeControl.innerHTML = '<span class="svc-theme-mark" aria-hidden="true"></span><span class="svc-theme-label">' + t(other) + '</span>';
  themeControl.href = to;
}

function chrome() {
  document.documentElement.lang = serviceFormat.LANG[lang];
  document.title = t('title') + ' · Interdomestik';
  const [short, name] = localeLabels[lang];
  localeTrigger.textContent = short;
  localeTrigger.setAttribute('aria-label', localeTrigger.textContent + ' · ' + t('locale') + ' · ' + name);
  localeTrigger.title = t('locale') + ' · ' + name;
  for (const button of localeControl.querySelectorAll('button[data-lang]')) {
    button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
  }
  setText('skip', 'skip');
  setText('limited', 'limit');
  linkTheme();
  renderServiceNav('01', lang, theme, palette);
  const guide = document.getElementById('public-guide');
  guide.href = linkPublic('car');
  guide.textContent = t('incidentGuide');
  intro.innerHTML = '<h1>' + t('title') + '</h1><p>' + t('lead') + '</p>';
}

function arrange() {
  const starting = stage === 'incident';
  intro.hidden = !starting;
  const content = surface.parentElement;
  if (desktopLayout.matches) {
    if (examples.nextElementSibling !== content) content.before(examples);
  } else if (content.nextElementSibling !== examples) {
    content.after(examples);
  }
}

function renderFixtures(keepOpen) {
  examples.setAttribute('aria-label', t('practice'));
  examples.innerHTML = '<details class="svc-fixtures"' + (keepOpen ? ' open' : '') + '>' +
    '<summary>' + t('practice') + '</summary><div><p class="svc-step">' + t('casesHint') + '</p>' +
    fixtureNames.map(name => '<button type="button" data-fixture="' + name +
      '" aria-pressed="' + (fixture === name) + '">' + t(name) + '</button>').join('') +
    '</div></details>';
}

function field(key, control, hint = '') {
  const id = 's-' + key;
  return '<div class="field"><label for="' + id + '">' + t(labelKeys[key]) + '</label>' + control +
    (hint ? '<p class="hint" id="' + id + '-hint">' + t(hint) + '</p>' : '') +
    '<p class="svc-error" id="' + id + '-error" hidden></p></div>';
}

function select(key, options) {
  return field(key, '<select id="s-' + key + '" name="' + key + '" class="input svc-compact-select" required aria-describedby="s-' + key +
    '-error"><option value="">' + t('choose') + '</option>' +
    options.map(([value, caption]) => '<option value="' + value + '"' + (data[key] === value ? ' selected' : '') +
      '>' + t(caption) + '</option>').join('') + '</select>');
}

function countryField() {
  return '<fieldset aria-describedby="s-country-error"><legend>' + t('country') +
    '</legend><div class="svc-country-options">' + countryOptions.map(([value,caption], index) =>
      '<label class="svc-check"><input type="radio" name="country" id="' + (index ? 's-country-other' : 's-country') +
      '" value="' + value + '" required' + (data.country === value ? ' checked' : '') + '><span>' + t(caption) + '</span></label>').join('') +
    '</div><p class="svc-error" id="s-country-error" hidden></p></fieldset>';
}

function stepHead(number, title) {
  const tag = stage === 'incident' ? 'h2' : 'h1';
  return '<p class="svc-step">' + t(number) +
    '</p><' + tag + ' tabindex="-1" id="step-heading">' + t(title) + '</' + tag + '>';
}
function editButton(key, target) {
  return '<button type="button" class="btn" data-to="' + target + '">' + t(key) + '</button>';
}

function incidentForm() {
  return '<form class="svc-panel" novalidate aria-labelledby="step-heading">' + stepHead('step1', 'incident') +
    '<div class="svc-fields">' + countryField() + select('injury', yesNo) +
    field('incidentDate', '<input id="s-incidentDate" name="incidentDate" type="text" inputmode="numeric" class="input" maxlength="10" autocomplete="off" aria-describedby="s-incidentDate-hint s-incidentDate-error">', 'dateHint') +
    select('connection', yesNo) + '</div><div class="svc-actions">' +
    '<button type="submit" class="btn btn-pri" id="next">' + t('next') + '</button></div></form>';
}

function documentsForm() {
  const responsibilityChoices = [['known', 'known'], ['disputed', 'disputedChoice'], ['unknown', 'unknown']];
  const coverageChoices = [['known', 'yes'], ['unknown', 'unknown']];
  return '<form class="svc-panel" novalidate aria-labelledby="step-heading">' + stepHead('step2', 'material') +
    '<fieldset><legend>' + t('docs') + '</legend><p class="hint">' + t('docsHint') + '</p><div class="svc-checks">' +
    documentKeys.map(key => '<label class="svc-check"><input type="checkbox" name="docs" value="' + key + '"' +
      (data.docs.includes(key) ? ' checked' : '') + '><span>' + t(key) + '</span></label>').join('') +
    '</div></fieldset><div class="svc-fields">' + select('responsibility', responsibilityChoices) +
    select('coverage', coverageChoices) + '</div><div class="svc-actions">' +
    '<button type="submit" class="btn btn-pri">' + t('result') + '</button>' +
    editButton('back', 'incident') + '</div></form>';
}

function summary() {
  const country = data.country === 'MK' ? t('mkCountry') : t('otherCountry');
  const report = data.docs.length ? data.docs.map(t).join(', ') : t('noDocs');
  const parsedDate = parseIncidentDate(data.incidentDate);
  const date = parsedDate ? serviceFormat.el(parsedDate, lang) : t('unknown');
  return '<details class="svc-summary"><summary>' + t('summary') + '</summary><dl><div><dt>' + t('country') +
    '</dt><dd>' + country + '</dd></div><div><dt>' + t('date') + '</dt><dd>' + date +
    '</dd></div><div><dt>' + t('docs') + '</dt><dd>' + report +
    '</dd></div></dl><p class="hint">' + t('summaryHint') + '</p><small>' +
    t('pack') + ' · ' + packVersion + '</small></details>';
}

function resultView() {
  const result = outcome(data);
  const issueRows = [...result.reasons.map(key => t(reasonKeys[key])), ...result.missing.map(t)];
  const issues = issueRows.length ? '<ul>' + issueRows.map(label => '<li>' + label + '</li>').join('') + '</ul>' : '';
  const help = '<a class="btn btn-pri" href="' + (result.reasons.includes('injury')
    ? serviceHref('03', lang, theme, palette) + '">' + t('injuryHelp')
    : linkPublic('help') + '">' + t('office')) + '</a>';
  const procedure = '<a class="btn" href="' + serviceHref('02', lang, theme, palette) + '">' + t('procedure') + '</a>';
  const officeAction = result.kind === 'missing'
    ? '<button class="btn btn-pri" type="button" data-to="' +
      (result.reasons.includes('dateMissing') ? 'incident">' + t('editIncident') : 'documents">' + t('editDocs')) + '</button>'
    : help;
  return '<section class="svc-panel svc-result" data-kind="' + result.kind + '" aria-labelledby="step-heading">' +
    '<h1 id="step-heading" tabindex="-1">' + t(result.kind + 'Title') + '</h1>' +
    (result.kind === 'missing' ? '' : '<p>' + t(result.kind + 'Body') + '</p>') + issues +
    '<div class="svc-actions">' + officeAction +
    (result.kind === 'missing' ? '' : editButton('back', scopeIssue(data) ? 'incident' : 'documents')) +
    (result.kind === 'ready' ? procedure : '') + '</div>' + (result.kind === 'outside'
      ? '<small>' + t('pack') + ' · ' + packVersion + '</small>' : summary()) + '</section>';
}

function render(focus = false) {
  arrange();
  surface.innerHTML = stage === 'incident' ? incidentForm() : stage === 'documents' ? documentsForm() : resultView();
  if (stage === 'incident') document.getElementById('s-incidentDate').value = data.incidentDate;
  if (focus) {
    window.scrollTo(0, 0);
    document.getElementById('step-heading').focus({preventScroll: true});
  }
}

function go(target) {
  stage = target;
  updateURL('pushState');
  render(true);
}

function read(form) {
  const values = new FormData(form);
  for (const key of stage === 'incident' ? firstFields : secondFields) {
    if (!values.has(key)) continue;
    data[key] = String(values.get(key));
  }
  if (stage === 'documents') data.docs = values.getAll('docs').filter(key => documentKeys.includes(key));
}

surface.addEventListener('input', event => {
  const form = event.target.closest('form');
  if (!form) return;
  read(form);
  const error = document.getElementById('s-' + event.target.name + '-error');
  if (error && event.target.validity.valid) {
    error.hidden = true;
    for (const entry of form.querySelectorAll('[aria-invalid]')) if (entry.name === event.target.name) entry.removeAttribute('aria-invalid');
  }
});
surface.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  read(form);
  const earlyStop = stage === 'incident' && data.country && data.injury && scopeIssue(data);
  const invalid = [...form.elements].filter(control =>
    (!control.validity.valid || (control.name === 'incidentDate' && control.value.trim() && !parseIncidentDate(control.value))) &&
    !(earlyStop && ['connection', 'incidentDate'].includes(control.name)));
  if (invalid.length) {
    for (const control of invalid) {
      control.setAttribute('aria-invalid', 'true');
      const error = document.getElementById('s-' + control.name + '-error');
      error.hidden = false;
      error.textContent = t(control.name === 'incidentDate' ? 'invalidDate' : 'required');
    }
    invalid[0].focus();
    return;
  }
  go(stage === 'incident' && !scopeIssue(data) ? 'documents' : 'result');
});
surface.addEventListener('click', event => {
  const target = event.target.closest('button[data-to]')?.dataset.to;
  if (target) go(target);
});

examples.addEventListener('click', event => {
  const choice = event.target.closest('button[data-fixture]')?.dataset.fixture;
  if (!fixtureNames.includes(choice)) return;
  fixture = choice;
  data = structuredClone(fixture === 'blank' ? blank : fixtures[fixture]);
  stage = 'incident';
  updateURL('replaceState');
  renderFixtures(false);
  render(true);
});
localeControl.addEventListener('click', event => {
  const choice = event.target.closest('button[data-lang]')?.dataset.lang;
  if (!languages.includes(choice)) return;
  lang = choice;
  localeControl.open = false;
  updateURL('replaceState');
  chrome();
  renderFixtures(examples.querySelector('details')?.open);
  render();
  localeTrigger.focus({preventScroll: true});
});
localeControl.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !localeControl.open) return;
  event.preventDefault();
  localeControl.open = false;
  localeTrigger.focus({preventScroll: true});
});
document.addEventListener('click', event => {
  if (localeControl.open && !localeControl.contains(event.target)) localeControl.open = false;
});
desktopLayout.addEventListener('change', arrange);
themeControl.addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  theme = theme === 'dark' ? 'light' : 'dark';
  applyServiceTheme(theme, palette);
  updateURL('replaceState');
  chrome();
  render();
});
window.addEventListener('popstate', event => {
  stage = ['incident', 'documents', 'result'].includes(event.state?.svc01) ? event.state.svc01 : 'incident';
  if (stage === 'documents' && scopeIssue(data)) stage = 'incident';
  render(true);
});

chrome();
renderFixtures(matchMedia('(min-width: 930px)').matches);
updateURL('replaceState');
render();
document.getElementById('main').hidden = false;
