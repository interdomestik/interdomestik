import { applyServiceTheme, fromMember, renderServiceNav, serviceFormat } from '../sherbimet-nav.mjs?v=fable1';
import { memberCase } from '../sherbimi-05/qasja.mjs';
import { languages, strings } from './teksti.mjs?v=3';

const byId = id => document.getElementById(id);
const surface = byId('surface');
const locale = byId('locale');
const trigger = byId('locale-trigger');
const mode = byId('mode');
const params = new URLSearchParams(location.search);
const codes = Object.keys(languages);
const palette = 'kobalt';
let lang = codes.includes(params.get('loc')) ? params.get('loc') : 'sq';
let theme = 'light';
let flow;
let selected = 'ready';
let state = 'quote';
let acceptedKey = null;

const t = key => strings[key][codes.indexOf(lang)];
const p = key => '<p>' + t(key) + '</p>';
const action = (key, primary = false) => '<button class="btn' + (primary ? ' btn-pri' : '') +
  '" type="button" data-action="' + key + '">' + t(key) + '</button>';
const buttons = (...items) => '<div class="discount-actions">' + items.join('') + '</div>';
const details = (key, body) => '<details class="svc-summary"><summary>' + t(key) + '</summary>' + body + '</details>';
const item = (key, value) => '<div><dt>' + t(key) + '</dt><dd data-value="' + key + '">' + value + '</dd></div>';
const list = (key, content, style = '') => '<dl class="' + style + '" aria-label="' + t(key) + '">' + content + '</dl>';
const entityNames = { 'MK-MEMBER':'membershipName', 'MK-RECOVERY':'recoveryName' };
const entity = code => Object.hasOwn(entityNames,code) ? t(entityNames[code]) + ' · ' + code : code;
const decimal = () => lang === 'en' ? '.' : ',';
function percent(bps) {
  return String(bps / 100).replace('.',decimal()) + '%';
}
function money(minor) {
  return serviceFormat.number(minor / 100, lang, minor % 100 ? 2 : 0) + '\u00a0MKD';
}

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
  for (const option of locale.querySelectorAll('[data-lang]')) {
    option.setAttribute('aria-pressed', String(option.dataset.lang === lang));
  }
  byId('skip').textContent = t('skip');
  byId('limited').textContent = t('limit');
  renderServiceNav('08', lang, theme, palette);
  mode.dataset.to = theme === 'dark' ? 'light' : 'dark';
  mode.href = pageURL(mode.dataset.to);
  mode.setAttribute('aria-label', t(mode.dataset.to));
  mode.innerHTML = '<span class="svc-theme-mark" aria-hidden="true"></span><span class="svc-theme-label">' + t(mode.dataset.to) + '</span>';
}

function source(result) {
  const date = serviceFormat.el(result.date, lang);
  return details('trace',p('calculation') + list('trace',item('version',result.version) +
    item('agreementId',result.agreement) + item('quoteDate',date) +
    item('membershipEntity',entity(result.membershipEntity)) + item('recoveryEntity',entity(result.recoveryEntity)),'discount-facts'));
}

function provider(result) {
  return list('provider',item('billingEntity',entity(result.billingEntity)),'discount-provider') + p('illustration');
}

function scenarios() {
  return details('scenarios','<div class="discount-scenarios">' + Object.keys(flow.scenarios).map(key =>
    '<button type="button" class="btn" data-example="' + key + '" aria-pressed="' + (selected === key) +
    '">' + t(({base:'baseIssue',tax:'taxIssue'})[key] ?? key) + '</button>').join('') + '</div>');
}

function calculation(result) {
  const comparison = list('comparison', item('standard',money(result.standardTotal)) +
    item('member',money(result.amount)), 'discount-comparison');
  const facts = list('basis',item('base',money(result.base)) +
    item('discount',percent(result.discountBps) + ' · ' + money(result.discount)) +
    item('effective',money(result.effective)) + item('tax',percent(result.taxBps) + ' · ' + money(result.tax)), 'discount-facts');
  return comparison + facts + list('net',item('gross',money(result.gross)) + item('net',money(result.net)) +
    item('savings','+' + money(result.savings)), 'discount-net');
}

function content(view, result) {
  if (view === 'restricted') {
    const link = '../green-card-mobile/' + theme + '/' + palette + '/platforma/radha/member-join.html?' +
      new URLSearchParams({pilot:'shkup',loc:lang}) + '#signin';
    return p('restrictedBody') + buttons('<a class="btn btn-pri" href="' + link + '">' + t('signIn') + '</a>');
  }
  if (view === 'blocked') {
    const reason = ({ base:'baseIssue', tax:'taxIssue' })[result.reason] ?? result.reason;
    return p('blockedBody') + '<p class="discount-notice" data-reason="' + result.reason + '">' + t(reason) + '</p>' + scenarios();
  }
  if (view === 'accepted') return p('acceptedBody') + provider(result) +
    buttons(action('sign',true),action('reset')) + source(result);
  if (view === 'declined') return p('declinedBody') + buttons(action('reset',true));
  if (view === 'applied') return p('appliedBody') + provider(result) + calculation(result) +
    buttons(action('reset',true)) + source(result);
  return provider(result) + calculation(result) + buttons(action('accept',true),action('decline')) + source(result) + scenarios();
}

function reset() {
  selected = 'ready';
  state = 'quote';
  acceptedKey = null;
}

function render(focus = false) {
  const member = memberCase(params);
  const current = member && flow ? flow.quote(flow.scenarios[selected]) : null;
  if (!current) reset();
  const view = !current ? 'restricted' : current.state === 'blocked' ? 'blocked' : state;
  const ref = current ? '<p class="discount-ref">' + t('caseRef') + ' · ' + member.ref + '</p>' : '';
  surface.innerHTML = '<section class="svc-panel discount-panel" data-state="' + view +
    '" aria-labelledby="discount-heading"><h1 id="discount-heading" tabindex="-1">' +
    t(view === 'quote' ? 'title' : view) + '</h1>' + ref + content(view,current) + '</section>';
  if (focus) {
    window.scrollTo(0,0);
    const heading = byId('discount-heading');
    heading.focus({preventScroll:heading.getBoundingClientRect().bottom <= innerHeight});
  }
}

surface.addEventListener('click', event => {
  const target = event.target.closest('button');
  if (!target) return;
  if (!flow || !memberCase(params)) { render(true); return; }
  const {action:control,example} = target.dataset;
  const input = flow.scenarios[selected];
  if (Object.hasOwn(flow.scenarios,example) && state === 'quote') selected = example;
  else if (control === 'reset' && state !== 'quote') reset();
  else if (control === 'decline' && state === 'quote' && flow.quote(input).state === 'quote') state = 'declined';
  else if (control === 'accept' && state === 'quote') {
    const current = flow.quote(input);
    if (current.state !== 'quote') return;
    acceptedKey = current.key;
    state = 'accepted';
  } else if (control === 'sign' && state === 'accepted') {
    const applied = flow.applyDiscount(input,{signed:true,quoteKey:acceptedKey});
    if (!applied) reset();
    else state = 'applied';
  } else return;
  render(true);
});

locale.addEventListener('click', event => {
  const selection = event.target.closest('[data-lang]')?.dataset.lang;
  if (!codes.includes(selection)) return;
  lang = selection;
  locale.open = false;
  history.replaceState(null,'',pageURL());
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
document.addEventListener('click', event => { if (locale.open && !locale.contains(event.target)) locale.open = false; });
mode.addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  theme = mode.dataset.to;
  applyServiceTheme(theme, palette);
  history.replaceState(null,'',pageURL());
  updateChrome();
});
window.addEventListener('pagehide', () => { reset(); render(); });
window.addEventListener('storage', () => { if (!memberCase(params)) { updateChrome(); render(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !memberCase(params)) render(); });
updateChrome();
if (memberCase(params)) {
  try { flow = await import('./matrica.mjs?v=2'); } catch { /* Fall back to the demo account entry. */ }
}
render();
