import { applyServiceTheme, fromMember, renderServiceNav, serviceFormat } from '../sherbimet-nav.mjs?v=fable-sr';
import { choices, countryPack, nextStep, sources } from './rrjedha.mjs?v=13';
import { languages, strings } from './teksti.mjs?v=fable-sr';

const byId = id => document.getElementById(id);
const surface = byId('surface');
const locale = byId('locale');
const trigger = byId('locale-trigger');
const mode = byId('mode');
const query = new URLSearchParams(location.search);
const codes = Object.keys(languages);
const palette = 'kobalt';
const fromPublic = query.get('from') === 'public';
const steps = ['danger'];
const requested = query.get('loc');
const preferred = requested === 'sr-Latn' ? 'sr' : requested;
let lang = codes.includes(preferred) ? preferred : requested ? 'en' : 'sq';
let theme = 'light';

const t = key => strings[key][codes.indexOf(lang)];
const paragraph = key => '<p>' + t(key) + '</p>';
const list = keys => '<ul>' + keys.map(key => '<li>' + t(key) + '</li>').join('') + '</ul>';
const controls = content => '<div class="help-actions">' + content + '</div>';
const action = key => '<button class="help-secondary" type="button" data-action="' + key + '">' + t(key) + '</button>';

function pageURL(nextTheme = theme) {
  const params = new URLSearchParams({ ...Object.fromEntries(query), loc: lang, theme: nextTheme, palette });
  if (fromMember || fromPublic) params.set('from', fromMember ? 'member' : 'public');
  return '?' + params;
}

function updateChrome() {
  document.documentElement.lang = serviceFormat.LANG[lang];
  document.title = t('title') + ' · Interdomestik';
  byId('skip').textContent = t('skip');
  byId('limited').textContent = t('limit');
  byId('help-heading').textContent = t('title');
  byId('emergency-copy').textContent = t('emergency');
  byId('call-emergency').textContent = t('call112');
  byId('call-emergency').href = 'tel:' + sources.emergencies.phone;
  trigger.textContent = languages[lang][0];
  trigger.setAttribute('aria-label', trigger.textContent + ' · ' + t('locale') + ' · ' + languages[lang][1]);
  for (const button of locale.querySelectorAll('[data-lang]')) {
    button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
  }
  if (fromPublic) {
    byId('brand').href = '../green-card-mobile/' + theme + '/' + palette + '/platforma/radha/public.html?' +
      new URLSearchParams({ pilot: 'shkup', loc: lang }) + '#entry';
    byId('brand').setAttribute('aria-label', t('publicHome') + ' · Interdomestik');
  }
  mode.dataset.to = theme === 'dark' ? 'light' : 'dark';
  mode.href = pageURL(mode.dataset.to);
  mode.setAttribute('aria-label', t(mode.dataset.to));
  mode.title = t(mode.dataset.to);
  mode.innerHTML = '<span class="svc-theme-mark" aria-hidden="true"></span><span class="svc-theme-label">' +
    t(mode.dataset.to) + '</span>';
  renderServiceNav('06', lang, theme, palette);
}

function sourceLinks(links) {
  return links.map(([key, label]) => {
    const source = sources[key];
    return '<a href="' + source.url + '" hreflang="' + source.language + '">' + t(label) + '</a>';
  }).join('');
}

function sourceNote() {
  const checked = countryPack.sourcesCheckedOn;
  const roles = countryPack.ownerRoles.map(role => t('packOwner' + role)).join(', ');
  return '<p class="help-meta">' + t('packVersion') + ' <code>' + countryPack.version + '</code>. ' +
    t('packOwnerRoles') + ' ' + roles + '.</p>' +
    '<p class="help-meta">' + t('sourcesChecked') + ' <time datetime="' + checked + '">' +
    serviceFormat.date(checked, lang) + '</time></p>' +
    '<p class="help-meta">' + t('approvalPending') + '</p>';
}

function sourceNotes(links) {
  return '<details class="svc-summary help-sources"><summary>' + t('sources') + '</summary><div>' +
    sourceLinks(links) + sourceNote() + '</div></details>';
}

function question(stage) {
  const intro = stage === 'vehicle' ? paragraph('vehicleIntro') :
    stage === 'triggers' ? list(['plates', 'licence', 'disputed']) : '';
  return intro + controls(Object.keys(choices[stage]).map(key =>
    '<button class="btn" type="button" data-choice="' + key + '">' + t(key) + '</button>').join(''));
}

function guidance(stage) {
  if (stage === 'urgent') return paragraph('urgentBody');
  if (stage === 'unsafeVehicle') return paragraph('unsafeBody');
  if (stage === 'outside') return paragraph('outsideBody');
  if (stage === 'police' || stage === 'confirm') {
    return controls('<a class="btn btn-pri" id="call-police" href="tel:' + sources.police.phone + '">' + t('call192') + '</a>') +
      '<p class="help-meta">' + t('policeRegion') + '</p>' + paragraph(stage + 'Body') +
      sourceNotes([['police', 'policeSource'], ['incidentLaw', 'incidentLaw']]);
  }
  return paragraph('verifyBody') + paragraph('verifyLimit') +
    '<details class="svc-summary"><summary>' + t('evidence') + '</summary>' +
    list(['evidencePhotos', 'evidencePlace', 'evidenceOwn']) + '</details>' +
    sourceNotes([['incidentLaw', 'incidentLaw'], ['incident', 'incident']]);
}

function render(moveFocus = false) {
  const stage = steps.at(-1);
  const isQuestion = Object.hasOwn(choices, stage);
  const emergency = byId('call-emergency');
  emergency.hidden = stage === 'outside';
  const officialSource = byId('help-emergency-source');
  officialSource.hidden = stage === 'outside';
  officialSource.querySelector('summary').textContent = t('sources');
  officialSource.querySelector('div').innerHTML = sourceLinks([['emergencies', 'emergencies']]) + sourceNote();
  emergency.classList.toggle('btn-pri', !['police', 'confirm'].includes(stage));
  byId('emergency-region').textContent = t(stage === 'outside' ? 'localEmergency' : 'region');
  const followUp = steps.length === 1 ? '' : '<div class="help-follow-up">' + action('back') +
    (isQuestion ? '' : action('restart')) + '</div>';
  surface.innerHTML = '<section class="svc-panel help-stage" data-step="' + stage +
    '" aria-labelledby="help-stage-heading"><h2 id="help-stage-heading" tabindex="-1">' + t(stage) + '</h2>' +
    (isQuestion ? question(stage) : guidance(stage)) + followUp + '</section>';
  if (moveFocus) {
    window.scrollTo(0, 0);
    const heading = byId('help-stage-heading');
    const visible = heading.getBoundingClientRect().bottom <= window.innerHeight;
    heading.focus({ preventScroll: visible });
  }
}

surface.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { choice, action: control } = button.dataset;
  const next = nextStep(steps.at(-1), choice);
  if (next) steps.push(next);
  else if (control === 'back' && steps.length > 1) steps.pop();
  else if (control === 'restart') steps.splice(1);
  else return;
  render(true);
});

locale.addEventListener('click', event => {
  const selection = event.target.closest('[data-lang]')?.dataset.lang;
  if (!codes.includes(selection)) return;
  lang = selection;
  locale.open = false;
  history.replaceState(null, '', pageURL());
  updateChrome();
  render();
  trigger.focus();
});

locale.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !locale.open) return;
  event.preventDefault();
  locale.open = false;
  trigger.focus();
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
});

window.addEventListener('pagehide', () => {
  steps.splice(1);
  render();
});

updateChrome();
render();
