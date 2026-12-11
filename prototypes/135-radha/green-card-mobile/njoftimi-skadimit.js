'use strict';

const languages = { sq: 'Shqip', mk: 'Македонски', en: 'English', sr: 'Srpski', de: 'Deutsch' };
const copy = {
  sq: {
    lang: 'Gjuha', simulation: 'Provë sintetike. Nuk dërgohet email.', account: 'Hap Anëtarësinë',
    company: 'Anëtarësi nga kompania', individual: 'Anëtarësi individuale', staff: 'Dërgimi i njoftimit të skadimit',
    date: 'Data e planifikuar e njoftimit', scheduled: 'Në pritje për dërgim', delayed: 'Dërgimi është vonuar',
    failed: 'Dërgimi dështoi', sent: 'Dërguar në provë', absent: 'Njoftimi ende nuk është dërguar në provë.',
    send: 'Simulo dërgimin', delay: 'Simulo vonesën', fail: 'Simulo dështimin', retry: 'Riprovo dërgimin',
    alternate: 'Stafi mund ta kontaktojë anëtarin përmes kanalit të miratuar.', follow: 'Regjistro ndjekjen e stafit',
    followed: 'Ndjekja e stafit u regjistrua në provë.', open: 'Shiko njoftimin e dërguar',
  },
  mk: {
    lang: 'Јазик', simulation: 'Синтетичка проба. Не се испраќа е-пошта.', account: 'Отворете Членство',
    company: 'Членство преку компанија', individual: 'Индивидуално членство', staff: 'Испраќање известување за истекување',
    date: 'Планиран датум на известувањето', scheduled: 'Чека на испраќање', delayed: 'Испраќањето доцни',
    failed: 'Испраќањето не успеа', sent: 'Испратено во пробата', absent: 'Известувањето сè уште не е испратено во пробата.',
    send: 'Симулирај испраќање', delay: 'Симулирај доцнење', fail: 'Симулирај неуспех', retry: 'Обиди се повторно',
    alternate: 'Персоналот може да го контактира членот преку одобрен канал.', follow: 'Евидентирај следење',
    followed: 'Следењето е евидентирано во пробата.', open: 'Види го испратеното известување',
  },
  en: {
    lang: 'Language', simulation: 'Synthetic rehearsal. No email is sent.', account: 'Open Membership',
    company: 'Company membership', individual: 'Individual membership', staff: 'Expiry notice delivery',
    date: 'Scheduled notice date', scheduled: 'Waiting to send', delayed: 'Delivery is delayed', failed: 'Delivery failed',
    sent: 'Sent in the rehearsal', absent: 'The notice has yet to be sent in the rehearsal.',
    send: 'Simulate sending', delay: 'Simulate a delay', fail: 'Simulate a failure', retry: 'Retry delivery',
    alternate: 'Staff can contact the member through an approved channel.', follow: 'Record staff follow-up',
    followed: 'Staff follow-up was recorded in the rehearsal.', open: 'View the delivered notice',
  },
  sr: {
    lang: 'Jezik', simulation: 'Probni prikaz. E-pošta se ne šalje.', account: 'Otvori članstvo',
    company: 'Članstvo preko kompanije', individual: 'Individualno članstvo', staff: 'Slanje obaveštenja o isteku članstva',
    date: 'Planirani datum slanja obaveštenja', scheduled: 'Čeka na slanje', delayed: 'Slanje kasni',
    failed: 'Slanje nije uspelo', sent: 'Poslato u probi', absent: 'Obaveštenje još nije poslato u probnom prikazu.',
    send: 'Simuliraj slanje', delay: 'Simuliraj kašnjenje', fail: 'Simuliraj neuspešno slanje', retry: 'Pokušaj ponovo',
    alternate: 'Osoblje može da kontaktira člana preko odobrenog kanala.', follow: 'Evidentiraj naknadno praćenje',
    followed: 'Naknadno praćenje je evidentirano u probi.', open: 'Otvori poslato obaveštenje',
  },
  de: {
    lang: 'Sprache', simulation: 'Testansicht. Es wird keine E-Mail gesendet.', account: 'Mitgliedschaft öffnen',
    company: 'Firmenmitgliedschaft', individual: 'Einzelmitgliedschaft', portalLanguage: 'Das Portal öffnet sich im Test auf Englisch.',
    absent: 'Die Mitteilung wurde im Test noch nicht gesendet.',
  },
};

const params = new URLSearchParams(location.search);
const staff = params.get('view') === 'staff';
const requestedLocale = params.get('loc');
const knownLocale = Object.hasOwn(languages, requestedLocale) ? requestedLocale : 'en';
const locale = staff && !Object.hasOwn(copy[knownLocale], 'staff') ? 'en' : knownLocale;
const text = copy[locale];
const message = expiryNoticeCopy[locale];
const company = params.get('kind') === 'company';
const content = document.getElementById('notice-content');
const status = document.getElementById('notice-status');
const title = document.getElementById('notice-title');
const select = document.getElementById('notice-language');
const storageKey = 'radha-expiry-rehearsal-v1';
const languageFocusKey = storageKey + ':language-focus';

const endsBefore = '2027-12-01';
const lastDay = civilDayBefore(endsBefore, 1);
const scheduledDay = civilDayBefore(endsBefore, 30);
const noticeId = (company ? 'COMPANY' : 'INDIVIDUAL') + '-' + endsBefore;
const initial = { state: 'scheduled', attempts: 0, followed: false };

function civilDayBefore(day, count) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() - count);
  return date.toISOString().slice(0, 10);
}

function element(tag, label) {
  const result = document.createElement(tag);
  result.textContent = label;
  return result;
}

function dated(label, date) {
  const result = element('p', label + ' ');
  const time = element('time', RadhaFormat.date(date, locale));
  time.dateTime = date;
  result.append(time);
  return result;
}

function control(label, target, primary) {
  const result = element(typeof target === 'string' ? 'a' : 'button', label);
  result.className = primary ? 'btn btn-pri' : 'btn';
  if (typeof target === 'string') {
    result.href = target;
  } else {
    result.type = 'button';
    result.addEventListener('click', target);
  }
  return result;
}

function record() {
  return JSON.parse(sessionStorage.getItem(storageKey) || '{}');
}

function revise(change) {
  const all = record();
  const current = all[noticeId] ?? initial;
  if (current.state === 'sent') return;
  all[noticeId] = { ...current, ...change,
    attempts: current.attempts + (['sent', 'failed'].includes(change.state) ? 1 : 0) };
  sessionStorage.setItem(storageKey, JSON.stringify(all));
  drawStaff(true);
}

function membershipLink() {
  const language = ['sq', 'mk', 'en', 'sr'].includes(locale) ? locale : 'en';
  const search = new URLSearchParams({ pilot: 'shkup', loc: language });
  return expiryNoticeAppearance.directory + 'member-account.html?' + search + '#membership';
}

function drawMember() {
  const delivered = params.get('view') === 'sample' || record()[noticeId]?.state === 'sent';
  if (!delivered) {
    content.replaceChildren(element('p', text.absent));
    return;
  }
  content.append(element('p', message.greeting + ','), dated(message.lastDay + ':', lastDay),
    element('p', company ? message.companyRenew : message.renew));
  if (!company) {
    if (text.portalLanguage) content.append(element('p', text.portalLanguage));
    content.append(control(text.account, membershipLink(), true));
  }
}

function drawStaff(focus) {
  const current = record()[noticeId] ?? initial;
  content.dataset.state = current.state;
  content.dataset.noticeId = noticeId;
  content.dataset.attempts = current.attempts;
  content.replaceChildren(
    element('p', company ? text.company : text.individual),
    dated(text.date + ':', scheduledDay),
    dated(message.lastDay + ':', lastDay),
  );
  status.textContent = text[current.state] + (current.followed ? '. ' + text.followed : '');
  if (current.state === 'sent') {
    const link = new URLSearchParams(params);
    link.set('view', 'member');
    content.append(control(text.open, '?' + link, true));
  } else {
    content.append(control(current.state === 'failed' ? text.retry : text.send, () => revise({ state: 'sent' }), true));
    if (current.state === 'scheduled') content.append(control(text.delay, () => revise({ state: 'delayed' })));
    if (current.state !== 'failed') content.append(control(text.fail, () => revise({ state: 'failed' })));
    if (current.state === 'failed') {
      content.append(element('p', text.alternate));
      if (!current.followed) content.append(control(text.follow, () => revise({ followed: true })));
    }
  }
  if (focus) status.focus();
}

document.documentElement.lang = RadhaFormat.LANG[locale];
document.getElementById('notice-language-label').textContent = text.lang;
document.getElementById('notice-rehearsal').textContent = text.simulation;
title.textContent = staff ? text.staff : message.subject;
document.title = title.textContent + ' · Interdomestik';
for (const [code, label] of Object.entries(languages)) {
  if (staff && !Object.hasOwn(copy[code], 'staff')) continue;
  const option = new Option(label, code, false, code === locale);
  option.lang = RadhaFormat.LANG[code];
  select.add(option);
}
select.addEventListener('change', () => {
  const next = new URL(location.href);
  next.searchParams.set('loc', select.value);
  if (next.href === location.href) return;
  sessionStorage.setItem(languageFocusKey, next.href);
  location.assign(next);
});
if (staff) drawStaff(false);
else drawMember();

const languageFocus = sessionStorage.getItem(languageFocusKey);
if (languageFocus) {
  sessionStorage.removeItem(languageFocusKey);
  if (languageFocus === location.href) select.focus({ preventScroll: true });
}
