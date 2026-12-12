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
let lang = codes.includes(params.get('loc')) ? params.get('loc') : 'sq';
let theme = 'light';
let flow;
let selected = 'ready';
let declined = false;
let record = null;
let timer;

const t = key => strings[key][codes.indexOf(lang)];
const p = key => '<p>' + t(key) + '</p>';
const action = (key, primary = false) => '<button class="btn' + (primary ? ' btn-pri' : '') +
  '" type="button" data-action="' + key + '">' + t(key) + '</button>';
const buttons = (...items) => '<div class="handoff-actions">' + items.join('') + '</div>';
const details = (key, body) => '<details class="svc-summary"><summary>' + t(key) + '</summary>' + body + '</details>';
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
  renderServiceNav('10', lang, theme, palette);
  mode.dataset.to = theme === 'dark' ? 'light' : 'dark';
  mode.href = pageURL(mode.dataset.to);
  mode.setAttribute('aria-label', t(mode.dataset.to));
  mode.innerHTML = '<span class="svc-theme-mark" aria-hidden="true"></span><span class="svc-theme-label">' + t(mode.dataset.to) + '</span>';
}

const list = (keys, attr = 'data-check') => '<ul class="handoff-list">' +
  keys.map(key=>'<li ' + attr + '="' + key + '">' + t(key) + '</li>').join('') + '</ul>';
const isActive = () => ['active','updated','returned'].includes(record?.state);
const target = () => ({caseRef:record.ref,targetTenant:record.memberTenant});

function scenarios() {
  return details('scenarios','<div class="handoff-scenarios">' + Object.keys(flow.examples).map(key=>
    '<button type="button" class="btn" data-example="' + key + '" aria-pressed="' + (selected===key) +
    '">' + t(key) + '</button>').join('') + '</div>');
}

function identity() {
  return '<p class="handoff-identity">' + t('lawyer') + ' · <strong>' + flow.partner.id + '</strong></p>';
}

function scope(active = false,caption = true) {
  const now = Date.now();
  const allowed = (actionName,doc) => flow.canAccess(record,flow.partner,{...target(),action:actionName,document:doc},now);
  const docs = active ? flow.documents.filter(doc=>allowed('viewDocument',doc)) : flow.documents;
  const actions = active ? flow.actions.filter(key=>allowed(key,key==='viewDocument' ? docs[0] : undefined)) : flow.actions;
  const title = caption ? '<h2 id="scope-heading">' + t('scope') + '</h2>' : '';
  const landmark = caption ? ' aria-labelledby="scope-heading"' : '';
  const docAttr = active ? 'data-document' : 'data-planned-document';
  const actionAttr = active ? 'data-permission' : 'data-planned-permission';
  return '<section class="handoff-scope"' + landmark + '>' + title +
    '<div class="handoff-parts"><div><h3>' + t('approvedDocs') + '</h3>' + list(docs,docAttr) +
    '</div><div><h3>' + t('approvedActions') + '</h3>' + list(actions,actionAttr) +
    '</div></div><p class="handoff-expiry">' + t('expiry') + ' · ' + t('duration') +
    (record ? ' · ' + serviceFormat.el(new Date(record.expiresAt).toISOString(), lang, 'dateTime') : '') +
    '</p></section>';
}

function renderHistory() {
  return details('history','<ol class="handoff-history" data-handoff-history>' +
    record.entries.map(key=>'<li data-event="' + key + '">' + t(key) + '</li>').join('') + '</ol>');
}

function renderProof() {
  return record.workProduct ? '<p class="handoff-product">' + t('report') +
    ' · <strong data-work-product>' + record.workProduct + '</strong></p>' : '';
}

function page(view,gaps) {
  if (view==='restricted') {
    const link = '../green-card-mobile/' + theme + '/' + palette + '/platforma/radha/member-join.html?' +
      new URLSearchParams({pilot:'shkup',loc:lang}) + '#signin';
    return p('restrictedBody') + buttons('<a class="btn btn-pri" href="' + link + '">' + t('signIn') + '</a>');
  }
  if (view==='blocked') return p('blockedBody') + list(gaps) + scenarios();
  if (view==='ready') {
    return '<h2 class="handoff-status">' + t('readyStatus') + '</h2>' + p('readyBody') + identity() +
      buttons(action('dispatchNow',true),action('decline')) + details('scope',scope(false,false)) +
      details('checks','<p>' + t('caseOwner') + ' · ' + flow.owner.id + '</p>' + list(flow.required)) + scenarios();
  }
  if (view==='declined') return p('declinedBody') + buttons(action('restart',true));
  if (view==='dispatched') return p('dispatchedBody') + identity() + buttons(action('ackNow',true),action('revokeNow')) + renderHistory();
  if (view==='acknowledged') return p('acknowledgedBody') + scope() +
    buttons(action('acceptNow',true),action('revokeNow')) + renderHistory();
  if (isActive()) {
    const controls = view==='active' ? [action('updateNow',true),action('returnNow')] :
      view==='updated' ? [action('returnNow',true)] : [action('closeNow',true)];
    return p(view + 'Body') + identity() + renderProof() + buttons(action('revokeNow')) +
      scope(true) + buttons(...controls) + renderHistory() + details('scenarios',buttons(action('expireNow')));
  }
  return p(view + 'Body') + renderProof() + buttons(action('restart',true)) + renderHistory();
}

function reset() {
  clearTimeout(timer);
  selected = 'ready';
  record = null;
  declined = false;
}

function updateExpiry() {
  if (!record || Date.now() < record.expiresAt) return;
  const expired = flow.transition(record,'expire',flow.owner,Date.now());
  if (expired) record = expired;
}

function render(focus = false) {
  const member = memberCase(params);
  const context = member && flow;
  if (!context) reset();
  else updateExpiry();
  const gaps = context ? flow.blockers(flow.examples[selected]) : [];
  const view = !context ? 'restricted' : gaps.length ? 'blocked' : record?.state ?? (declined ? 'declined' : 'ready');
  const ref = context ? '<p class="handoff-ref">' + t('caseRef') + ' · ' + member.ref + '</p>' : '';
  surface.innerHTML = '<section class="svc-panel handoff-panel" data-state="' + view +
    '" aria-labelledby="handoff-heading"><h1 id="handoff-heading" tabindex="-1">' +
    t(view==='ready' ? 'title' : view) + '</h1>' + ref + page(view,gaps) + '</section>';
  if (focus) {
    window.scrollTo(0,0);
    const heading = byId('handoff-heading');
    heading.focus({preventScroll:heading.getBoundingClientRect().bottom<=innerHeight});
  }
}

const updates = {
  ackNow:['acknowledge','partner'],
  acceptNow:['accept','partner'],
  updateNow:['update','partner'],
  returnNow:['return','partner'],
  closeNow:['close','owner'],
  revokeNow:['revoke','owner'],
  expireNow:['expire','owner'],
};

surface.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const member = memberCase(params);
  if (!member || !flow) { render(true); return; }
  const {action:control,example} = button.dataset;
  const now = Date.now();
  if (Object.hasOwn(flow.examples,example) && !record && !declined) selected = example;
  else if (control==='restart') reset();
  else if (control==='decline' && !record) declined = true;
  else if (control==='dispatchNow' && !record && !declined) {
    record = flow.dispatch({member:{...member,tenant:flow.memberTenant},checks:flow.examples[selected],
      memberApproved:true,requested:true,now});
    if (record) timer = setTimeout(()=>render(true),flow.day+100);
  } else if (record && Object.hasOwn(updates,control)) {
    const [type,actor] = updates[control];
    const next = flow.transition(record,type,flow[actor],type==='expire' ? Math.max(now,record.expiresAt) : now);
    if (next) record = next;
  } else return;
  render(true);
});

locale.addEventListener('click', event => {
  const selection = event.target.closest('[data-lang]')?.dataset.lang;
  if (!codes.includes(selection)) return;
  lang = selection;
  locale.open = false;
  window.history.replaceState(null,'',pageURL());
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
  window.history.replaceState(null,'',pageURL());
  updateChrome();
});
window.addEventListener('pagehide', () => { reset(); render(); });
window.addEventListener('storage', () => { if (!memberCase(params)) { updateChrome(); render(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && (!memberCase(params) || record && Date.now()>=record.expiresAt)) render(); });
updateChrome();
if (memberCase(params)) {
  try {
    const model = await import('./rrjedha.mjs');
    flow = model;
  } catch { /* Fall back to the demo account entry. */ }
}
render();
