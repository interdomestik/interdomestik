import { applyServiceTheme, fromMember, renderServiceNav, serviceFormat } from '../sherbimet-nav.mjs?v=fable1';
import { memberCase } from '../sherbimi-05/qasja.mjs';
import { languages, strings } from './teksti.mjs';

const byId = id => document.getElementById(id);
const surface = byId('surface');
const locale = byId('locale');
const trigger = byId('locale-trigger');
const mode = byId('mode');
const params = new URLSearchParams(location.search);
const codes = Object.keys(languages);
const palette = 'kobalt';
const requested = params.get('loc');
const preferred = requested === 'sr-Latn' ? 'sr' : requested;
let lang = codes.includes(preferred) ? preferred : 'sq';
let theme = 'light';
let flow;
let selected = 'ready';
let state = 'offer';
let consent = false;
let grant = null;
let expiryTimer;

const t = key => strings[key][codes.indexOf(lang)];
const p = key => '<p>' + t(key) + '</p>';
const action = (key, label = key, style = 'btn') => '<button type="button" class="' + style +
  '" data-action="' + key + '">' + t(label) + '</button>';
const buttons = (...items) => '<div class="expert-actions">' + items.join('') + '</div>';
const details = (key, body) => '<details class="svc-summary"><summary>' + t(key) + '</summary>' + body + '</details>';
const keyInfo = (key, body) => '<section class="expert-key"><h2>' + t(key) + '</h2>' + body + '</section>';

function pageURL(other = theme) {
  const next = new URLSearchParams(params);
  next.set('loc', lang);
  next.set('theme', other);
  next.set('palette', palette);
  if (fromMember) next.set('from', 'member');
  return '?' + next;
}

function updateChrome() {
  document.documentElement.lang = serviceFormat.LANG[lang];
  document.title = t('title') + ' · Interdomestik';
  trigger.textContent = languages[lang][0];
  trigger.setAttribute('aria-label', trigger.textContent + ' · ' + t('locale') + ' · ' + languages[lang][1]);
  for (const item of locale.querySelectorAll('[data-lang]')) {
    item.setAttribute('aria-pressed', String(item.dataset.lang === lang));
  }
  byId('skip').textContent = t('skip');
  byId('limited').textContent = t('limit');
  renderServiceNav('07', lang, theme, palette);
  mode.dataset.to = theme === 'dark' ? 'light' : 'dark';
  mode.href = pageURL(mode.dataset.to);
  mode.setAttribute('aria-label', t(mode.dataset.to));
  mode.innerHTML = '<span class="svc-theme-mark" aria-hidden="true"></span><span class="svc-theme-label">' + t(mode.dataset.to) + '</span>';
}

function costAmount() {
  const { amount, currency } = flow.offer;
  return serviceFormat.number(amount, lang, Number.isInteger(amount) ? 0 : 2) + '\u00a0' + currency;
}

function scenarios() {
  const options = Object.keys(flow.examples).map(key =>
    '<button class="btn" type="button" data-example="' + key + '" aria-pressed="' + String(key === selected) +
    '">' + t(key) + '</button>').join('');
  return details('cases', '<div class="expert-scenarios">' + options + '</div>');
}

function restricted() {
  const link = '../green-card-mobile/' + theme + '/' + palette + '/platforma/radha/member-join.html?' +
    new URLSearchParams({ pilot:'shkup', loc:lang }) + '#signin';
  return p('restrictedBody') + buttons('<a class="btn btn-pri" href="' + link + '">' + t('signIn') + '</a>');
}

function offer() {
  return keyInfo('purpose', '<p><strong>' + t('expertName') + '</strong></p>' +
    '<p>' + t('accessSummary') + '</p><p class="expert-fee" data-quoted-fee>' + costAmount() + '</p>') +
    buttons(action('consent', 'consent', 'btn btn-pri'), action('decline')) +
    details('ready', p('credentials')) + scenarios();
}

function cost() {
  const terms = ['payer','reimbursement','cancellation','net'].map(key =>
    '<div><dt>' + t(key) + '</dt><dd>' + t(key + 'Value') + '</dd></div>').join('');
  return p('costGiven') + '<p class="expert-fee" data-quoted-fee>' + costAmount() + '</p>' +
    '<dl class="expert-terms" aria-label="' + t('charges') + '">' + terms + '</dl>' +
    buttons(action('approve','approve','btn btn-pri'), action('denyCost'));
}

function active() {
  const expires = serviceFormat.el(new Date(grant.expiresAt).toISOString(), lang, 'dateTime');
  const docs = flow.documentClasses.filter(documentClass =>
    flow.canExpertRead(grant, {caseRef:grant.caseRef, expertId:grant.expertId, documentClass}, Date.now()));
  return p('activeBody') + '<ul class="expert-docs" data-expert-docs>' +
    docs.map(key => '<li data-doc-class="' + key + '">' + t(key) + '</li>').join('') +
    '</ul><p class="expert-expiry">' + t('expires') + ' ' + expires + '</p>' +
    buttons(action('revoke')) + details('audit', p('auditBody') + buttons(action('expire')));
}

function content(view, gate) {
  if (view === 'restricted') return restricted();
  if (view === 'blocked') return p('blockedBody') + keyInfo(gate, '') + scenarios();
  if (view === 'offer') return offer();
  if (view === 'cost') return cost();
  if (view === 'active') return active();
  return p(view + 'Body') + buttons(action('reset','revisit','btn btn-pri'));
}

function clear(next = 'offer') {
  clearTimeout(expiryTimer);
  state = next;
  consent = false;
  grant = null;
}

function render(focus = false) {
  const member = memberCase(params);
  if (!member || !flow) clear();
  if (state === 'active' && Date.now() >= grant.expiresAt) clear('expired');
  const gate = flow?.firstMissing(flow.examples[selected]);
  const view = !member || !flow ? 'restricted' : gate ? 'blocked' : state;
  const ref = view === 'restricted' ? '' : '<p class="expert-ref">' + t('caseRef') + ' · ' + member.ref + '</p>';
  surface.innerHTML = '<section class="svc-panel expert-panel" data-state="' + view +
    '" aria-labelledby="expert-heading"><h1 id="expert-heading" tabindex="-1">' + t(view === 'offer' ? 'title' : view) +
    '</h1>' + ref + content(view,gate) + '</section>';
  if (focus) {
    window.scrollTo(0,0);
    const heading = byId('expert-heading');
    heading.focus({preventScroll:heading.getBoundingClientRect().bottom <= innerHeight});
  }
}

surface.addEventListener('click', event => {
  const target = event.target.closest('button');
  if (!target) return;
  const member = memberCase(params);
  if (!member || !flow) { render(true); return; }
  const { action: control, example } = target.dataset;
  const checks = flow.examples[selected];
  if (Object.hasOwn(flow.examples,example) && state === 'offer') {
    selected = example;
    clear();
  } else if (control === 'consent' && state === 'offer' && !flow.firstMissing(checks)) {
    consent = true;
    state = 'cost';
  } else if (control === 'approve' && state === 'cost') {
    grant = flow.appoint({member, checks, consent, costApproved:true, now:Date.now()});
    if (!grant) { clear(); render(true); return; }
    state = 'active';
    expiryTimer = setTimeout(() => render(),flow.day + 100);
  } else if (control === 'decline' && state === 'offer' || control === 'denyCost' && state === 'cost') {
    clear('declined');
  } else if (control === 'revoke' && state === 'active') {
    clear('revoked');
  } else if (control === 'expire' && state === 'active') {
    clear('expired');
  } else if (control === 'reset' && ['declined','revoked','expired'].includes(state)) {
    clear();
  } else return;
  render(true);
});

locale.addEventListener('click', event => {
  const selection = event.target.closest('[data-lang]')?.dataset.lang;
  if (!codes.includes(selection)) return;
  lang = selection; locale.open = false;
  history.replaceState(null, '', pageURL());
  updateChrome();
  render();
  trigger.focus();
});
locale.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !locale.open) return;
  event.preventDefault(); locale.open = false; trigger.focus();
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
window.addEventListener('pagehide', () => { clear(); selected = 'ready'; render(); });
window.addEventListener('storage', () => { if (!memberCase(params)) { updateChrome(); render(); } });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && (!memberCase(params) || state === 'active' && Date.now() >= grant.expiresAt)) render();
});
updateChrome();
if (memberCase(params)) {
  try { flow = await import('./rrjedha.mjs'); } catch { /* Show the account entry if the demo cannot load. */ }
}
render();
