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
let state = 'proposal';
let memberApproved = false;
let costApproved = false;
let filing = null;

const t = key => strings[key][codes.indexOf(lang)];
const p = key => '<p>' + t(key) + '</p>';
const action = (key, primary = false) => '<button class="btn' + (primary ? ' btn-pri' : '') +
  '" type="button" data-action="' + key + '">' + t(key) + '</button>';
const buttons = (...items) => '<div class="court-actions">' + items.join('') + '</div>';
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
  renderServiceNav('09', lang, theme, palette);
  mode.dataset.to = theme === 'dark' ? 'light' : 'dark';
  mode.href = pageURL(mode.dataset.to);
  mode.setAttribute('aria-label', t(mode.dataset.to));
  mode.innerHTML = '<span class="svc-theme-mark" aria-hidden="true"></span><span class="svc-theme-label">' + t(mode.dataset.to) + '</span>';
}

const amountLabel = (amount, currency) =>
  serviceFormat.number(amount, lang, Number.isInteger(amount) ? 0 : 2) + '\u00a0' + currency;
const list = checks => '<ul class="court-list">' + checks.map(key=>'<li data-check="' + key + '">' + t(key) + '</li>').join('') + '</ul>';

function costDetails(cost) {
  const rows = cost.lines.map(({ label, amount }) =>
    '<div><dt>' + t(label) + '</dt><dd data-court-cost="' + label + '">' + amountLabel(amount, cost.currency) + '</dd></div>');
  const total = '<div class="court-total"><dt>' + t('totalCost') + '</dt><dd data-case-fee>' +
    amountLabel(cost.total, cost.currency) + '</dd></div>';
  return '<section class="court-costs" aria-labelledby="court-costs-title"><h2 id="court-costs-title">' +
    t('costsTitle') + '</h2><dl>' + rows.join('') + total + '</dl>' + p('payer') + '</section>';
}

function scenarios() {
  return details('scenarios','<div class="court-scenarios">' + Object.keys(flow.examples).map(key =>
    '<button type="button" class="btn" data-example="' + key + '" aria-pressed="' + (selected === key) +
    '">' + t(key) + '</button>').join('') + '</div>');
}

function renderHistory() {
  const identity = {
    review:filing.reviewer + ' · ' + t(filing.preLitigation),
    appointment:filing.lawyer,
    costApproval:amountLabel(filing.cost.total,filing.cost.currency),
    evidence:t(filing.basis),
  };
  return details('history','<ol class="court-history" data-history>' + filing.history.map(key=>
    '<li data-event="' + key + '"><strong>' + t(key) + '</strong><p>' + t(key + 'Note') +
    (identity[key] ? ' <span class="court-actor">' + identity[key] + '</span>' : '') + '</p></li>').join('') + '</ol>');
}

function page(view, gaps) {
  if (view === 'restricted') {
    const link = '../green-card-mobile/' + theme + '/' + palette + '/platforma/radha/member-join.html?' +
      new URLSearchParams({pilot:'shkup',loc:lang}) + '#signin';
    return p('restrictedBody') + buttons('<a class="btn btn-pri" href="' + link + '">' + t('signIn') + '</a>');
  }
  if (view === 'blocked') return p('blockedBody') + list(gaps) + scenarios();
  if (view === 'proposal') {
    const checks = flow.examples[selected];
    return '<h2 class="court-status">' + t('proposal') + '</h2>' + p('proposalBody') +
      costDetails(flow.proposedCost) +
      buttons(action('approve',true),action('decline')) +
      details('checks','<p>' + t('reviewOwner') + ' · ' + flow.reviewer + '</p><p>' + t(checks.basis) +
        '</p><p>' + t(checks.preLitigation) + '</p><p>' + t('lawyerAssignment') + ' · ' +
        checks.lawyerAssignment + '</p>' + list(flow.required)) + scenarios();
  }
  if (view === 'cost') return p('costBody') + costDetails(flow.proposedCost) +
    buttons(action('approveCost',true),action('declineCost'));
  if (view === 'filingReady') return p('filingReadyBody') + buttons(action('file',true),action('restart'));
  if (view === 'filed' || view === 'concluded') {
    return p(view + 'Body') + '<p class="court-case" data-court-case>' + filing.courtCase + '</p>' +
      (view === 'filed' ? buttons(action('progress',true),action('restart')) : buttons(action('restart',true))) +
      renderHistory();
  }
  return p(view + 'Body') + buttons(action('restart',true));
}

function reset() {
  selected = 'ready';
  state = 'proposal';
  memberApproved = false;
  costApproved = false;
  filing = null;
}

function render(focus = false) {
  const member = memberCase(params);
  const context = member && flow;
  if (!context) reset();
  const gaps = context ? flow.blockers(flow.examples[selected]) : [];
  const view = !context ? 'restricted' : gaps.length ? 'blocked' : state;
  const ref = context ? '<p class="court-ref">' + t('caseRef') + ' · ' + member.ref + '</p>' : '';
  surface.innerHTML = '<section class="svc-panel court-panel" data-state="' + view +
    '" aria-labelledby="court-heading"><h1 id="court-heading" tabindex="-1">' +
    t(view === 'proposal' ? 'title' : view) + '</h1>' + ref + page(view,gaps) + '</section>';
  if (focus) {
    window.scrollTo(0,0);
    const heading = byId('court-heading');
    heading.focus({preventScroll:heading.getBoundingClientRect().bottom <= innerHeight});
  }
}

surface.addEventListener('click', event => {
  const target = event.target.closest('button');
  if (!target) return;
  const member = memberCase(params);
  if (!flow || !member) { render(true); return; }
  const {action:control,example} = target.dataset;
  const checks = flow.examples[selected];
  if (Object.hasOwn(flow.examples,example) && state === 'proposal') selected = example;
  else if (control === 'restart' && state !== 'proposal') reset();
  else if (control === 'approve' && state === 'proposal' && !flow.blockers(checks).length) {
    memberApproved = true;
    state = 'cost';
  } else if (control === 'decline' && state === 'proposal') state = 'declined';
  else if (control === 'declineCost' && state === 'cost') state = 'declinedCost';
  else if (control === 'approveCost' && state === 'cost' && memberApproved && !flow.blockers(checks).length) {
    costApproved = true;
    state = 'filingReady';
  } else if (control === 'file' && state === 'filingReady') {
    filing = flow.simulateFiling({member,checks,approval:memberApproved,costApproval:costApproved,requested:true});
    if (!filing) reset();
    else state = 'filed';
  } else if (control === 'progress' && state === 'filed') {
    filing = flow.followUp(filing,true);
    if (!filing) reset();
    else state = 'concluded';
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
document.addEventListener('visibilitychange', () => { if (!document.hidden && !memberCase(params)) render(); });
updateChrome();
if (memberCase(params)) {
  try {
    const model = await import('./rrjedha.mjs?v=3');
    if (model.examples.ready.basis) flow = model;
  } catch { /* Fall back to the demo account entry. */ }
}
render();
