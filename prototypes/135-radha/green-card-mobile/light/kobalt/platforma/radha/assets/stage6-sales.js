/* Screens for the isolated sales rehearsal. */
(function () {
  'use strict';
  const S = window.Stage6SalesStore;
  const F = window.RadhaFormat;
  const main = document.getElementById('sales-main');
  const header = document.getElementById('sales-header');
  const salesDockSize = new ResizeObserver(([entry]) => {
    document.documentElement.style.setProperty('--sales-dock-height', entry.target.offsetHeight + 'px');
  });
  let salesDock;
  const query = new URLSearchParams(location.search);
  const profileKey = 'radha-stage6-sales-profile';
  const languages = { sq: 'Shqip', mk: 'Македонски', en: 'English', sr: 'Srpski (latinica)' };
  const sections = ['cash', 'company', 'close'];
  let rehearsal = query.getAll('simulim').length === 1 && query.get('simulim') === '1';
  let profileId = query.get('profile') || sessionStorage.getItem(profileKey) || '';
  let lang = Object.hasOwn(languages, query.get('loc')) ? query.get('loc') : query.has('loc') ? 'en' : 'sq';
  let view = sections.includes(query.get('view')) ? query.get('view') : 'cash';
  let feedback, busy = false, fieldSequence = 0;
  let reportDay = query.get('day');
  const c = (sq, mk, en, sr) => ({ sq, mk, en, sr })[lang];
  const esc = value => String(value ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const stamp = value => value ? F.el(value, lang, 'dateTime') : '—';
  const day = value => value ? F.el(value, lang) : '—';
  const moneyText = minor => F.money(minor / 100, 'MKD', lang, minor % 100 ? 2 : 0);
  const money = minor => esc(moneyText(minor));
  const person = id => {
    const worker = S.actor(id);
    return worker?.name || ({ nita: 'Nita Hasani', ljubica: 'Ljubica Naumova', vesa: 'Vesa Morina' })[id] || '—';
  };
  const url = (section, demo = rehearsal) => {
    const p = new URLSearchParams({ view: section, loc: lang });
    if (demo) p.set('simulim', '1');
    if (reportDay) p.set('day', reportDay);
    if (demo && S.actor(profileId)) p.set('profile', profileId);
    return 'shitjet-shkup.html?' + p;
  };
  const sectionLabel = part => ({
    cash: c('Arka', 'Каса', 'Cash', 'Kasa'),
    company: c('Fatura e kompanisë', 'Фактура за компанијата', 'Company invoice', 'Faktura za kompaniju'),
    close: c('Mbyllja e arkës', 'Затворање на касата', 'Cash close', 'Zatvaranje kase'),
  })[part];
  const btn = (label, secondary) => '<button class="btn' + (secondary ? '' : ' btn-pri') + '" type="submit">' + label + '</button>';
  const row = (label, value) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>';
  const facts = entries => '<dl class="sales-facts">' + entries.map(([label, value]) => row(label, value)).join('') + '</dl>';
  const panel = (title, contents, attrs = '') => '<section class="card flow" ' + attrs + '><h2>' + title + '</h2>' + contents + '</section>';
  const hint = value => '<p class="hint">' + value + '</p>';
  function status(value, timestamp = '') {
    const content = timestamp ? '<span>' + value + '</span><span class="sales-status-time">' + timestamp + '</span>' : value;
    return '<p role="status" class="note sales-status-note"><span class="sales-status-copy">' + content + '</span></p>';
  }
  const receiptLabel = () => c('Dëftesa', 'Потврда', 'Receipt', 'Potvrda');
  const amountLabel = () => c('Shuma në MKD', 'Износ во денари', 'Amount in MKD', 'Iznos u MKD');
  const dateLabel = () => c('Data', 'Датум', 'Date', 'Datum');
  const refLabel = () => c('Referimi', 'Референца', 'Reference', 'Referenca');
  const statementLabel = () => c('Rreshti i ekstraktit bankar', 'Ставка од банкарскиот извод', 'Bank statement line', 'Stavka bankovnog izvoda');
  const officeLink = () => '<a href="zyra-shkup.html?view=queue&amp;loc=' + lang + '">' +
    c('Zyra e Shkupit', 'Канцеларија Скопје', 'Skopje office', 'Kancelarija u Skoplju') + '</a>';

  function profileLabel(id) {
    if (id === 'besnik-ta') return c('Profil jashtë degës', 'Профил надвор од подружницата', 'Profile outside branch', 'Profil izvan poslovnice');
    return esc(person(id));
  }
  function select(action, field, label, options, value = '') {
    const id = 'sales-' + action + '-' + field + '-' + ++fieldSequence;
    const choose = c('Zgjidhni', 'Изберете', 'Choose', 'Izaberite');
    return '<div class="field"><label for="' + id + '">' + label + '</label><select class="input" name="' +
      field + '" id="' + id + '" required><option value="">' + choose + '</option>' + options.map(([key, name]) =>
      '<option value="' + esc(key) + '"' + (value === key ? ' selected' : '') + '>' + name + '</option>').join('') +
      '</select></div>';
  }
  function field(action, name, label, { type = 'text', value = '', description = '' } = {}) {
    const id = 'sales-' + action + '-' + name + '-' + ++fieldSequence;
    return '<div class="field"><label for="' + id + '">' + label + '</label><input id="' + id + '" class="input" name="' + name +
      '" type="' + type + '" value="' + esc(value) + '"' + (type === 'number' ? ' min="0" step="0.01" inputmode="decimal"' : ' maxlength="40"') +
      (description ? ' aria-describedby="' + id + '-hint"' : '') + ' required>' +
      (description ? '<p class="hint" id="' + id + '-hint">' + description + '</p>' : '') + '</div>';
  }
  function form(action, title, contents, submit, receipt = '', secondary = false) {
    const heading = receipt ? 'h4' : 'h3';
    return '<form class="card flow" data-sales-action="' + action + '"><' + heading + '>' + title + '</' + heading + '>' +
      (receipt ? '<input type="hidden" name="receipt" value="' + esc(receipt) + '">' : '') + contents +
      '<div>' + btn(submit, secondary) + '</div></form>';
  }
  function bar(profile) {
    const tabs = sections.filter(part => part === 'cash' || (part === 'company' && S.companyOffice(profile)) ||
      (part === 'close' && S.canClose(profile)));
    const nav = tabs.map(part => '<a href="' + esc(url(part)) + '"' + (view === part ? ' aria-current="page"' : '') + '>' +
      sectionLabel(part) + '</a>').join('');
    const locale = '<div class="field"><label for="sales-locale">' + c('Gjuha', 'Јазик', 'Language', 'Jezik') +
      '</label><select class="input" id="sales-locale">' + Object.keys(languages).map(code => '<option value="' + code +
      '" lang="' + F.LANG[code] + '"' + (code === lang ? ' selected' : '') + '>' + languages[code] + '</option>').join('') + '</select></div>';
    const chooseProfile = rehearsal && S.canRead(profile) ? profileSelect() : '';
    const navLabel = c('Rrjedhat e shitjeve', 'Работни текови за продажба', 'Sales workflows', 'Postupci prodaje');
    header.innerHTML = '<div class="sales-bar"><span class="wordmark">Interdomestik</span><nav class="sales-nav-desktop" aria-label="' +
      navLabel + '">' + nav + '</nav><details><summary>' + c('Më shumë', 'Повеќе', 'More', 'Više') +
      '</summary><div class="sales-options">' + locale + chooseProfile + officeLink() + '</div></details></div>' +
      (rehearsal && S.canRead(profile) ? '<nav class="sales-nav-mobile" data-pilot-bottom-nav aria-label="' + navLabel + '">' + nav + '</nav>' : '');
    salesDockSize.disconnect();
    salesDock = header.querySelector('.sales-nav-mobile');
    if (salesDock) salesDockSize.observe(salesDock);
    else document.documentElement.style.removeProperty('--sales-dock-height');
  }
  function profileSelect() {
    return select('profile', 'profile', c('Profili sintetik', 'Синтетички профил', 'Synthetic profile', 'Probni profil'),
      S.actors.map(id => [id, profileLabel(id)]), profileId);
  }
  const simulated = () => c('E simuluar', 'Симулација', 'Simulated', 'Simulacija');
  function title(text, phases = '') {
    return '<div class="sales-title"><p><span class="sales-chip">' + simulated() + '</span>' + (phases ? ' · ' + phases : '') +
      '</p><h1 id="sales-title" tabindex="-1">' + text + '</h1></div>';
  }
  function gate() {
    return title(c('Arka dhe faturat', 'Каса и фактури', 'Cash and invoices', 'Kasa i fakture'), 'WP‑07 · WP‑08 · WP‑09') +
      status(c('Shitjet e reja janë të mbyllura gjatë fazës së shërbimit.', 'Новата продажба е затворена во фазата на услуги.',
        'New sales are closed during the service phase.', 'Nova prodaja je zatvorena tokom faze pružanja usluga.')) +
      panel(c('Ushtrimi para hapjes', 'Проба пред отворање', 'Pre-opening rehearsal', 'Proba pre otvaranja'),
        '<p>' + c('Faza 0 përdor vetëm arkëtime, fatura dhe rreshta bankarë sintetikë. Shitjet me para dhe faturat e kompanive hapen në fazën 1b.',
          'Фаза 0 користи само синтетички наплати, фактури и ставки од банкарски извод. Готовинската продажба и фактурите за компании се отвораат во фаза 1b.',
          'Phase 0 uses synthetic payments, invoices and statement lines. Cash sales and company invoices open in phase 1b.', 'U fazi 0 koriste se samo probne uplate, fakture i stavke izvoda. Gotovinska prodaja i fakture za kompanije otvaraju se u fazi 1b.') + '</p>' +
        '<div><a class="btn btn-pri" href="' + esc(url('cash', true)) + '">' + c('Hap ushtrimin', 'Отвори ја пробата', 'Open rehearsal', 'Otvori probu') + '</a></div>');
  }
  function safety() {
    return hint(c('Të dhëna sintetike · faza 0. Arkëtimi dhe faturat reale i takojnë fazës 1b; pagesa e parë me kartë ka provë bankare më vete.',
      'Синтетички податоци · фаза 0. Вистинската наплата и фактурите припаѓаат на фаза 1b; првата картична уплата бара посебна банкарска проба.',
      'Synthetic data · phase 0. Real cash and invoices belong to phase 1b; the first card payment has a separate bank test.', 'Probni podaci · faza 0. Stvarna gotovinska naplata i fakture pripadaju fazi 1b. Za prvu kartičnu uplatu predviđena je posebna provera sa bankom.'));
  }
  function reference(action, label = refLabel(), description = '') {
    return field(action, 'reference', label, { description });
  }
  function amount(action, expected = '') {
    return field(action, 'amount', amountLabel(), { type: 'number', value: expected });
  }
  function statement(action) {
    return field(action, 'statement', statementLabel());
  }
  function stateLabel(part) {
    return {
      held: c('Te arkëtuesi', 'Кај наплатувачот', 'Held by collector', 'Kod blagajnika'),
      handed: c('Dorëzuar dhe pranuar', 'Предадено и примено', 'Handed over and acknowledged', 'Predato i potvrđen prijem'),
      deposited: c('Depozituar', 'Депонирано', 'Deposited', 'Položeno u banku'),
      reconciled: c('Rakorduar', 'Усогласено', 'Reconciled', 'Usaglašeno'),
    }[part];
  }

  function quoteDetails(quote) {
    return facts([
      [c('Subjekti', 'Правно лице', 'Entity', 'Pravno lice'), esc(quote.entity)],
      [c('Plani dhe kushtet', 'План и услови', 'Plan and terms', 'Plan i uslovi'), c('Anëtarësi vjetore', 'Годишно членство', 'Annual membership', 'Godišnje članstvo') + ' · ' + esc(quote.terms)],
      [c('Çmimi', 'Цена', 'Tariff', 'Tarifa'), esc(F.money(quote.priceMinor / 100, quote.currency, lang))],
      [c('Kursi javor i provës', 'Пробен неделен курс', 'Synthetic weekly rate', 'Probni nedeljni kurs'), esc(quote.rate) + ' MKD / EUR · ' + day(quote.rateDate)],
      [amountLabel(), money(quote.amountMinor)],
    ]);
  }
  function cashActions(entry, profile, difference) {
    const holder = entry.holder === profile.userId;
    const staff = S.role(profile, 'staff');
    const receipt = entry.receipt;
    const bankActions = [];
    const verification = staff && !entry.verification ?
      (profile.userId === entry.collector ?
        hint(c('Dëftesën duhet ta verifikojë një punonjës tjetër.', 'Потврдата мора да ја провери друг вработен.', 'A different worker must verify the receipt.', 'Potvrdu mora da proveri drugi zaposleni.')) :
        form('verifyCash', c('Kontrolli nga kolegu', 'Проверка од колега', 'Second-worker verification', 'Provera drugog zaposlenog'),
          '<p>' + c('Kontrolloni numrin e dëftesës dhe shumën e arkëtuar.', 'Проверете ги бројот на потврдата и наплатениот износ.',
            'Check the receipt number and the amount collected.', 'Proverite broj potvrde i naplaćeni iznos.') + '</p>',
        c('Verifiko dëftesën', 'Провери ја потврдата', 'Verify receipt', 'Potvrdi proveru'), receipt)) : '';
    const activation = staff && entry.verification && !entry.activation ?
      form('activateCash', c('Aktivizimi pas verifikimit', 'Активирање по проверката', 'Activation after verification', 'Aktiviranje nakon provere'),
        hint(c('Aktivizimi në provë bazohet në dëftesën e verifikuar. Gjendja bankare ndiqet veçmas.',
          'Активирањето во пробата се заснова на проверената потврда. Банкарската состојба се следи одделно.',
          'Rehearsal activation relies on the verified receipt. Bank status is tracked separately.', 'Probno aktiviranje zasniva se na proveri potvrde. Status u banci prati se odvojeno.')),
        c('Aktivizo anëtarësinë në provë', 'Активирај го членството во пробата', 'Activate the rehearsal membership', 'Aktiviraj članstvo u probi'),
        receipt, Boolean(difference)) : '';
    if (S.canRecord(profile) && holder && !entry.transfer) {
      const recipients = S.actors.filter(id => id !== profile.userId && S.role(S.actor(id), 'staff')).map(id => [id, profileLabel(id)]);
      bankActions.push(form('offerCash', c('Dorëzo arkëtimin', 'Предај ја наплатата', 'Hand over cash', 'Predaj gotovinu'),
        select('offerCash', 'recipient', c('Marrësi në zyrë', 'Примач во канцеларијата', 'Office recipient', 'Primalac u kancelariji'), recipients) +
        hint(c('Arkëtuesi e mban përgjegjësinë deri në pranim.', 'Наплатувачот останува одговорен до приемот.',
          'The collector remains responsible until acceptance.', 'Blagajnik ostaje odgovoran dok primalac ne prihvati gotovinu.')),
        c('Regjistro dorëzimin', 'Евидентирај го предавањето', 'Record handover', 'Evidentiraj predaju'), receipt));
    }
    if (staff && entry.transfer?.to === profile.userId && !entry.received) {
      bankActions.push(form('acceptCash', c('Prano arkëtimin', 'Прими ја наплатата', 'Accept cash', 'Preuzmi gotovinu'),
        '<p>' + esc(person(entry.transfer.from)) + ' · ' + money(entry.amountMinor) + '</p>',
        c('Konfirmo shumën e marrë', 'Потврди го примениот износ', 'Confirm amount received', 'Potvrdi primljeni iznos'), receipt));
    }
    if (staff && holder && entry.received && !entry.deposit) {
      bankActions.push(form('depositCash', c('Prova e depozitës', 'Доказ за депозитот', 'Deposit evidence', 'Dokaz o uplati u banku'),
        reference('depositCash', c('Referimi i depozitës', 'Референца на депозитот', 'Deposit reference', 'Referenca uplate u banku')) + amount('depositCash'),
        c('Regjistro depozitën', 'Евидентирај го депозитот', 'Record deposit', 'Evidentiraj uplatu u banku'), receipt));
    }
    if (staff && entry.deposit && !entry.reconciled) {
      bankActions.push(form('reconcileCash', c('Rakordimi me ekstraktin bankar', 'Усогласување со банкарскиот извод', 'Reconcile against bank statement', 'Usaglašavanje sa bankovnim izvodom'),
        statement('reconcileCash') + reference('reconcileCash', c('Referimi i depozitës në bankë', 'Референца на банкарскиот депозит', 'Bank deposit reference', 'Referenca gotovinske uplate u banku'),
          esc(entry.deposit.reference)) + amount('reconcileCash', entry.amountMinor / 100),
        c('Kontrollo përputhjen', 'Провери го совпаѓањето', 'Check match', 'Proveri podudaranje'), receipt));
    }
    return {
      verification, activation,
      reconciliation: bankActions.length ? '<div class="sales-actions">' + bankActions.join('') + '</div>' : '',
    };
  }
  function cashStep(receipt, name, title, content) {
    const id = 'sales-' + name + '-' + esc(receipt);
    return '<section class="sales-cash-step" aria-labelledby="' + id + '" data-cash-step="' + name + '">' +
      '<h3 id="' + id + '" tabindex="-1">' + title + '</h3>' + content + '</section>';
  }
  function differenceDetails(difference) {
    const variance = difference.observedAmountMinor - difference.expectedAmountMinor;
    const description = variance === 0
      ? c('· Shumat përputhen', '· Износите се совпаѓаат', '· The amounts match', '· Iznosi se podudaraju')
      : variance < 0
        ? c('më pak në ekstrakt', 'помалку во изводот', 'less on the statement', 'manje na izvodu')
        : c('më shumë në ekstrakt', 'повеќе во изводот', 'more on the statement', 'više na izvodu');
    const referenceMismatch = difference.expectedReference === difference.observedReference ? [] : [
      [c('Përputhja e referencës', 'Совпаѓање на референцата', 'Reference match', 'Podudaranje referenci'), '<span data-cash-reference-mismatch>' +
        c('Referencat nuk përputhen', 'Референците не се совпаѓаат', 'The references differ', 'Reference se ne podudaraju') + '</span>'],
    ];
    return '<div class="sales-difference" data-cash-difference><p><strong>' +
      c('Diferencë për kontroll', 'Разлика за проверка', 'Difference to investigate', 'Razlika za proveru') + '</strong></p>' + facts([
        [statementLabel(), esc(difference.statement)],
        [c('Shuma e pritur', 'Очекуван износ', 'Expected amount', 'Očekivani iznos'), money(difference.expectedAmountMinor)],
        [c('Shuma në ekstrakt', 'Износ во изводот', 'Amount on statement', 'Iznos na izvodu'), money(difference.observedAmountMinor)],
        [c('Diferenca e shumës', 'Разлика во износ', 'Amount difference', 'Razlika u iznosu'),
          '<span data-cash-variance="' + variance + '">' + money(Math.abs(variance)) + ' ' + description + '</span>'],
        [c('Referimi i pritur', 'Очекувана референца', 'Expected reference', 'Očekivana referenca'), esc(difference.expectedReference)],
        [c('Referimi në ekstrakt', 'Референца во изводот', 'Reference on statement', 'Referenca na izvodu'), esc(difference.observedReference)],
        ...referenceMismatch,
        [c('Kontrolluar nga', 'Проверено од', 'Checked by', 'Proverio/la'), esc(person(difference.by)) + ' · ' + stamp(difference.at)],
      ]) + hint(c('Kontrolloni rreshtin bankar dhe përsëritni krahasimin.',
        'Проверете ја ставката од банкарскиот извод и повторете ја споредбата.',
        'Check the statement line and repeat the comparison.', 'Proverite stavku izvoda i ponovite poređenje.')) + '</div>';
  }
  function cashRow(entry, profile) {
    const statusKey = S.stage(entry);
    const handover = entry.received ? facts([
      [c('Marrë në dorëzim nga', 'Примено од', 'Handed to', 'Predato osobi'), esc(person(entry.received.by))],
      [dateLabel(), stamp(entry.received.at)],
    ]) : entry.transfer ? status(c('Dorëzimi pret pranimin e', 'Предавањето чека прием од', 'Handover awaits acceptance from', 'Potvrdu prijema treba da da') +
      ' ' + esc(person(entry.transfer.to)), stamp(entry.transfer.at)) : '';
    const deposit = entry.deposit ? facts([
      [c('Depozita', 'Депозит', 'Deposit', 'Uplata u banku'), '<span class="num">' + esc(entry.deposit.reference) + '</span> · ' + stamp(entry.deposit.at)],
      [c('Regjistruar nga', 'Евидентирано од', 'Recorded by', 'Evidentirao/la'), esc(person(entry.deposit.by))],
    ]) : '';
    const checks = entry.checks.length ? '<details data-cash-checks><summary>' +
      c('Historiku i kontrolleve bankare', 'Историја на банкарските проверки', 'Bank check history', 'Istorija provera izvoda') + ' (' + entry.checks.length +
      ')</summary><ul class="sales-list">' + entry.checks.map(item => '<li class="sales-check--' + (item.match ? 'match' : 'difference') + '"><strong>' + (item.match ? stateLabel('reconciled') : c('Diferencë për kontroll', 'Разлика за проверка', 'Difference to investigate', 'Razlika za proveru')) +
      '</strong> · <span class="num">' + esc(item.statement) + ' / ' + esc(item.deposit) + '</span> · ' + money(item.amountMinor) +
      ' · ' + esc(person(item.by)) + ' · ' + stamp(item.at) + '</li>').join('') + '</ul></details>' : '';
    const difference = S.cashDifference(entry);
    const actions = cashActions(entry, profile, difference);
    const verified = entry.verification ?
      status(c('Dëftesa e verifikuar nga', 'Потврдата е проверена од', 'Receipt verified by', 'Potvrdu proverio/la') + ' ' + esc(person(entry.verification.by)), stamp(entry.verification.at)) :
      status(c('Pret verifikimin e dëftesës', 'Чека проверка на потврдата', 'Awaiting receipt verification', 'Čeka se provera potvrde'));
    const activation = entry.activation ?
      status(c('Aktive në provë deri më', 'Активно во пробата до', 'Active in rehearsal until', 'Aktivno u probi do') + ' ' + day(entry.activation.through)) +
        hint(esc(person(entry.activation.by)) + ' · ' + stamp(entry.activation.at)) :
      status(entry.verification ? c('Gati për aktivizim në provë', 'Подготвено за пробно активирање', 'Ready for rehearsal activation', 'Spremno za aktiviranje u probi') :
        c('Pas verifikimit nga kolegu', 'По проверка од колега', 'After verification by another worker', 'Nakon provere drugog zaposlenog'));
    const bank = entry.reconciled ?
      status(c('Rakorduar në bankë nga', 'Усогласено во банка од', 'Bank reconciliation by', 'Bankovno usaglašavanje izvršio/la') + ' ' +
        esc(person(entry.reconciled.by)), stamp(entry.reconciled.at)) :
      difference ? differenceDetails(difference) :
        status(entry.deposit ? c('Pret rakordimin bankar', 'Чека банкарско усогласување', 'Awaiting bank reconciliation', 'Čeka se usaglašavanje sa bankom') : stateLabel(statusKey));
    return panel(receiptLabel() + ' <span class="num">' + esc(entry.receipt) + '</span>',
      (difference ? '<a class="sales-difference-link" href="#sales-reconciliation-' + esc(entry.receipt) + '">' +
        c('Hap diferencën bankare', 'Отвори ја банкарската разлика', 'Open bank discrepancy', 'Otvori razliku na bankovnom izvodu') + '</a>' : '') + facts([
        [c('Anëtari sintetik', 'Синтетички член', 'Synthetic member', 'Probni član'), esc(entry.buyerName)],
        [c('Paguar në arkë', 'Готовински платено', 'Cash paid', 'Plaćeno gotovinom'), money(entry.amountMinor) + ' · ' + stamp(entry.paidAt)],
        [c('Arkëtuesi', 'Наплатувач', 'Collector', 'Blagajnik'), esc(person(entry.collector))],
        [c('Mbajtësi aktual', 'Моментален држател', 'Current custodian', 'Trenutno odgovorna osoba'), entry.deposit ?
          c('Në bankë', 'Во банка', 'At the bank', 'U banci') : esc(person(entry.holder))],
      ]) + '<div class="sales-cash-steps">' +
      cashStep(entry.receipt, 'verification', c('Verifikimi i dëftesës', 'Проверка на потврдата', 'Receipt verification', 'Provera potvrde'), verified + actions.verification) +
      cashStep(entry.receipt, 'activation', c('Aktivizimi i anëtarësisë', 'Активирање на членството', 'Membership activation', 'Aktiviranje članstva'), activation + actions.activation) +
      cashStep(entry.receipt, 'reconciliation', c('Gjendja dhe rakordimi bankar', 'Состојба и банкарско усогласување', 'Bank status and reconciliation', 'Bankovni status i usaglašavanje'),
        bank + handover + deposit + actions.reconciliation + checks) + '</div>' +
      '<details><summary>' + c('Kushtet e shitjes', 'Услови на продажбата', 'Sale terms', 'Uslovi prodaje') + '</summary>' +
      quoteDetails(entry.quote) + '</details>',
      'data-sales-receipt="' + esc(entry.receipt) + '" data-cash-stage="' + statusKey + '"');
  }
  function cash(state, profile) {
    const available = S.buyers.filter(([id]) => !state.cash.some(item => item.buyer === id));
    const entry = S.canRecord(profile) && available.length ? form('recordCash',
      c('Regjistro arkëtimin dhe lësho dëftesën', 'Евидентирај наплата и издај потврда', 'Record cash and issue receipt', 'Evidentiraj gotovinsku uplatu i izdaj potvrdu'),
      quoteDetails(S.quote) + select('recordCash', 'buyer', c('Anëtari sintetik', 'Синтетички член', 'Synthetic member', 'Probni član'), available.map(([id, name]) => [id, esc(name)])) +
      amount('recordCash'), c('Regjistro dhe numëro dëftesën', 'Евидентирај и додели број на потврдата', 'Record and number receipt', 'Evidentiraj i dodeli broj potvrdi')) : '';
    const receipts = state.cash.length ? state.cash.map(item => cashRow(item, profile)).join('') :
      status(c('Asnjë arkëtim në këtë pamje.', 'Нема наплата во овој приказ.', 'There are no cash records in this view.', 'U ovom prikazu nema evidentiranih gotovinskih uplata.'));
    const review = state.cash.length ? '<div><a class="btn btn-pri" href="#sales-receipts">' +
      c('Shiko dëftesat', 'Погледнете ги потврдите', 'Review receipts', 'Pregledaj potvrde') + '</a></div>' : '';
    const receiptList = '<div class="flow" id="sales-receipts" tabindex="-1">' + receipts + '</div>';
    return title(sectionLabel('cash'), 'WP‑07 · WP‑08 · WP‑16') + review + safety() +
      (state.cash.some(S.cashDifference) ? receiptList + entry : entry + receiptList);
  }
  function closeTotals(report) {
    return facts([
      [dateLabel(), day(report.day)],
      [c('Gjithsej të arkëtuara', 'Вкупно наплатено', 'Total received', 'Ukupno primljeno'), money(report.receivedMinor)],
      [c('Të rakorduara', 'Усогласено', 'Reconciled', 'Usaglašeno'), money(report.reconciledMinor)],
      [c('Të pazgjidhura', 'Неразрешено', 'Unresolved', 'Nerešeno'), '<strong data-close-unresolved="' + report.unresolvedMinor + '">' + money(report.unresolvedMinor) + '</strong>'],
    ]);
  }
  function unresolved(report) {
    return report.unresolved.length ? '<ul class="sales-list" aria-label="' + c('Arkëtimet e pazgjidhura', 'Неразрешени наплати', 'Unresolved cash', 'Nerešene gotovinske naplate') + '">' +
      report.unresolved.map(item => {
        const next = {
          held: c('Kontrollo dorëzimin', 'Провери го предавањето', 'Follow up on handover', 'Proveri status predaje'),
          handed: c('Regjistro depozitën', 'Евидентирај го депозитот', 'Record deposit', 'Evidentiraj uplatu u banku'),
          deposited: c('Kontrollo ekstraktin', 'Провери го банкарскиот извод', 'Check the bank statement', 'Proveri bankovni izvod'),
        }[item.stage];
        return '<li data-unresolved-receipt="' + esc(item.ref) + '"><span class="num">' + esc(item.ref) + '</span> · ' +
          money(item.amountMinor) + ' · ' + stateLabel(item.stage) + ' · ' + esc(person(item.holder)) + '<br>' +
          (item.difference ? differenceDetails(item.difference) : next) + '</li>';
      }).join('') + '</ul>' :
      status(c('Të gjitha arkëtimet janë rakorduar.', 'Сите наплати се усогласени.', 'All cash receipts are reconciled.', 'Sve potvrde o gotovinskoj uplati su usaglašene.'));
  }
  function cashClose(state) {
    const closeAction = state.close.receivedMinor ? '<div><a class="btn btn-pri" href="#sales-current-close">' +
      c('Shqyrto mbylljen', 'Прегледај го затворањето', 'Review close', 'Pregledaj zatvaranje') + '</a></div>' : '';
    return title(sectionLabel('close'), 'WP‑08 · WP‑17') + closeAction + safety() +
      panel(c('Gjendja e arkës për mbyllje', 'Состојба на касата за затворање', 'Cash position at close', 'Stanje kase pri zatvaranju'),
        '<div class="field"><label for="sales-close-day">' + c('Dita e arkëtimit', 'Ден на наплата', 'Payment day', 'Dan naplate') +
        '</label><input id="sales-close-day" class="input" type="date" value="' + esc(state.close.day) +
        '" max="' + S.closeDay() + '"></div>' + closeTotals(state.close) + unresolved(state.close) + (state.close.receivedMinor ?
          '<div id="sales-close-action" tabindex="-1">' + form('closeCash', c('Ruaj mbylljen ditore të provës', 'Зачувај го пробното дневно затворање', 'Save rehearsal close', 'Sačuvaj probno zatvaranje kase'),
            hint(c('Shumat e pazgjidhura mbeten në regjistër për ndjekje.', 'Неразрешените износи остануваат во регистарот за следење.',
              'Unresolved amounts remain in the register for follow-up.', 'Nerešeni iznosi ostaju u registru za dalju proveru.')),
            c('Regjistro mbylljen', 'Евидентирај го затворањето', 'Record close', 'Evidentiraj zatvaranje')) + '</div>' : ''), 'id="sales-current-close" tabindex="-1"') +
      (state.closes.length ? panel(c('Mbylljet e ruajtura', 'Зачувани затворања', 'Saved closes', 'Sačuvana zatvaranja'),
        state.closes.map(item => '<article class="flow sales-line" data-saved-close><p>' + esc(person(item.by)) + ' · ' + stamp(item.at) +
          '</p>' + closeTotals(item) + unresolved(item) + '</article>').join('')) : '');
  }
  function invoiceActions(invoice, profile) {
    const roster = invoice.revisions.at(-1);
    const staff = S.role(profile, 'staff');
    const titleMatch = c('Krahaso pagesën me faturën', 'Спореди ја уплатата со фактурата', 'Compare transfer and invoice', 'Uporedi transfer sa fakturom');
    const transfer = staff && !invoice.payment ? form('matchInvoice', titleMatch,
      statement('matchInvoice') + reference('matchInvoice', c('Referimi i transferit bankar', 'Референца на банкарскиот трансфер', 'Bank transfer reference', 'Referenca bankovnog transfera')) +
      amount('matchInvoice'), c('Kontrollo transferin', 'Провери го трансферот', 'Check transfer', 'Proveri transfer')) : '';
    const preview = staff ? form('previewRoster', c('Parashiko listën e kompanisë', 'Прегледај го списокот на компанијата', 'Preview company roster', 'Pregledaj spisak kompanije'),
      select('previewRoster', 'fixture', c('Lista e provës', 'Пробен список', 'Synthetic sheet', 'Probni spisak'), [
        ['valid', c('Dy rreshta të vlefshëm', 'Два важечки реда', 'Two valid rows', 'Dva ispravna reda')],
        ['duplicate', c('Rresht i dyfishuar', 'Дуплиран ред', 'Duplicate row', 'Duplirani red')],
        ['overCap', c('Mbi kufirin e kontratës', 'Над договорениот лимит', 'Above contractual cap', 'Iznad ugovorenog limita')],
      ]),
      c('Hap parashikimin', 'Отвори го прегледот', 'Open preview', 'Otvori pregled')) : '';
    const approve = S.companyAdmin(profile) && roster && !roster.approved && !roster.errors.length ?
      form('recordApproval', c('Regjistro miratimin e kompanisë', 'Евидентирај го одобрувањето од компанијата', 'Record company approval', 'Evidentiraj odobrenje kompanije'),
        field('recordApproval', 'evidence', c('Referimi i miratimit', 'Референца на одобрувањето', 'Approval reference', 'Referenca odobrenja')) +
        hint(c('Miratimi i referohet vetëm këtij versioni.', 'Одобрувањето важи само за оваа верзија.', 'The approval applies to this revision.', 'Odobrenje važi samo za ovu verziju.')),
        c('Ruaj miratimin', 'Зачувај го одобрувањето', 'Save approval', 'Sačuvaj odobrenje')) : '';
    const verify = staff && roster?.approved && !roster.verified ? form('verifyRoster',
      c('Kontrolli i listës nga stafi', 'Проверка на списокот од вработен', 'Staff roster verification', 'Provera spiska koju obavlja zaposleni'),
      '<p>' + c('Kontrolloni referimin e miratimit dhe numrin e vendeve.', 'Проверете ги референцата на одобрувањето и бројот на места.',
        'Check the approval reference and seat count.', 'Proverite referencu odobrenja i broj mesta.') + '</p>',
      c('Verifiko versionin e listës', 'Провери ја верзијата на списокот', 'Verify roster revision', 'Proveri verziju spiska')) : '';
    const activation = staff && invoice.payment && roster?.verified ? form('activateCompany',
      c('Aktivizo listën në provë', 'Активирај го списокот во пробата', 'Activate roster in rehearsal', 'Aktiviraj spisak u probi'),
      '<p>' + c('Transferi përputhet dhe lista e miratuar është verifikuar.', 'Трансферот се совпаѓа и одобрениот список е проверен.',
        'The transfer matches and the approved roster is verified.', 'Transfer se podudara, a odobreni spisak je proveren.') + '</p>',
      c('Konfirmo aktivizimin sintetik', 'Потврди синтетичко активирање', 'Confirm simulated activation', 'Potvrdi probno aktiviranje')) : '';
    return '<div class="sales-actions">' + transfer + preview + approve + verify + activation + '</div>';
  }
  function company(state, profile) {
    const invoice = state.company;
    const name = title(sectionLabel('company'), 'WP‑07 · WP‑08 · WP‑09') + safety();
    if (!invoice) return name + (S.companyAdmin(profile) ? form('issueInvoice',
      c('Lësho faturën e provës me referim unik', 'Издај пробна фактура со единствена референца', 'Issue invoice with a unique reference', 'Izdaj fakturu sa jedinstvenom referencom'),
      '<p>' + esc(S.company.name) + ' · ' + esc(S.company.seats) + ' · ' + money(S.quote.amountMinor * S.company.seats) + '</p>',
      c('Regjistro faturën', 'Евидентирај ја фактурата', 'Record invoice', 'Evidentiraj fakturu')) :
      status(c('Administratori duhet të lëshojë faturën e kompanisë.', 'Администраторот треба да ја издаде фактурата на компанијата.',
        'The entity administrator issues the company invoice.', 'Administrator pravnog lica izdaje fakturu za kompaniju.')));
    const payment = invoice.payment ? c('Transferi u përputh', 'Трансферот се совпаѓа', 'Transfer matched', 'Transfer je usaglašen') + ' · ' +
      esc(invoice.payment.statement) + ' · ' + esc(person(invoice.payment.by)) :
      c('Pret kontrollin bankar', 'Чека банкарска проверка', 'Awaiting bank verification', 'Čeka se bankovna provera');
    const roster = invoice.revisions.at(-1);
    const revisions = roster ? panel(c('Lista për kontroll', 'Список за проверка', 'Roster for review', 'Spisak za proveru'),
      facts([
        [c('Versioni', 'Верзија', 'Revision', 'Verzija'), esc(roster.version)],
        [c('Rreshtat / vendet', 'Редови / места', 'Rows / seats', 'Redovi / mesta'), esc(roster.rows.length) + ' / ' + esc(S.company.seats)],
        [c('Miratuar nga kompania', 'Одобрено од компанијата', 'Company approval', 'Odobrenje kompanije'), roster.approved ? esc(roster.approved.evidence) : '—'],
        [c('Verifikuar nga stafi', 'Проверено од вработен', 'Verified by staff', 'Proverio zaposleni'), roster.verified ? esc(person(roster.verified.by)) : '—'],
      ]) + '<ul class="sales-list">' + roster.rows.map(([id, name]) => '<li>' + esc(id) + ' · ' + esc(name) + '</li>').join('') + '</ul>' +
      (roster.errors.length ? '<ul class="sales-list sales-error" role="alert">' + roster.errors.map(error => '<li>' +
        c('Rreshti', 'Ред', 'Row', 'Red') + ' ' + esc(error.row) + ' · ' + errorCopy(error.code) + '</li>').join('') + '</ul>' : ''), 'id="sales-roster"') : '';
    const audit = invoice.payments.length ? '<ul class="sales-list" aria-label="' + c('Kontrollet e transferit', 'Проверки на трансферот', 'Transfer checks', 'Provere transfera') +
      '">' + invoice.payments.map(item => '<li>' + esc(item.statement) + ' · ' + esc(item.reference) + ' · ' + money(item.amountMinor) + ' · ' +
      (item.match ? c('Përputhet', 'Се совпаѓа', 'Matched', 'Podudara se') : errorCopy('mismatch')) + '</li>').join('') + '</ul>' : '';
    const eligible = invoice.activated ? status('<strong data-sales-company-active>' +
      c('Lista u aktivizua në provë', 'Списокот е активиран во пробата', 'Roster activated in rehearsal', 'Spisak je aktiviran u probi') + '</strong> · ' +
      esc(invoice.activated.seats), day(invoice.activated.through)) :
      status(c('Aktivizimi pret transferin e verifikuar dhe listën e miratuar e të kontrolluar.',
        'Активирањето ги чека проверениот трансфер и одобрениот и проверен список.',
        'Activation awaits a verified transfer and an approved, verified roster.', 'Aktiviranje čeka proveru transfera, odobrenje i proveru spiska.'));
    return name + panel(c('Fatura dhe ekstrakti', 'Фактура и банкарски извод', 'Invoice and bank statement', 'Faktura i bankovni izvod'),
      facts([
        [c('Kompania', 'Компанија', 'Company', 'Kompanija'), esc(S.company.name)],
        [c('Numri i faturës', 'Број на фактура', 'Invoice number', 'Broj fakture'), '<strong data-sales-invoice>' + esc(invoice.invoice) + '</strong>'],
        [c('Referimi unik për bankën', 'Единствена банкарска референца', 'Unique bank reference', 'Jedinstvena bankovna referenca'), '<strong data-sales-company-reference>' +
          esc(invoice.reference) + '</strong>'],
        [amountLabel(), money(invoice.amountMinor)],
        [c('Pagesa', 'Уплата', 'Payment', 'Uplata'), payment],
      ]) + audit, 'id="sales-invoice"') + revisions + eligible + (invoice.activated ? '' : invoiceActions(invoice, profile));
  }

  function errorCopy(code) {
    return ({
      denied: c('Ky profil ose kjo gjendje nuk e lejon veprimin.', 'Овој профил или состојба не го дозволува дејството.', 'This profile or state does not allow the action.', 'Ovaj profil ili status ne dopušta radnju.'),
      difference: c('U regjistrua një diferencë për kontroll. Përputhja mbetet e hapur.', 'Евидентирана е разлика за проверка. Усогласувањето останува отворено.', 'A difference was recorded for review. The match remains open.', 'Razlika je evidentirana za proveru. Usaglašavanje ostaje otvoreno.'),
      mismatch: c('Referimi ose shuma nuk përputhet.', 'Референцата или износот не се совпаѓа.', 'The reference or amount does not match.', 'Referenca ili iznos se ne podudaraju.'),
      amount: c('Shkruani një shumë të vlefshme në MKD.', 'Внесете важечки износ во денари.', 'Enter a valid amount in MKD.', 'Unesite važeći iznos u MKD.'),
      reference: c('Përdorni 3–40 shkronja A–Z, shifra ose viza.', 'Користете 3–40 букви A–Z, цифри или цртички.', 'Use 3–40 letters A–Z, digits or hyphens.', 'Unesite 3–40 slova A–Z, cifara ili crtica.'),
      duplicate: c('Pagesa ose referimi është regjistruar më parë.', 'Уплатата или референцата е веќе евидентирана.', 'The payment or reference was already recorded.', 'Uplata ili referenca su već evidentirane.'),
      ownReceipt: c('Arkëtuesi nuk mund ta verifikojë dëftesën e vet.', 'Наплатувачот не може да ја провери сопствената потврда.', 'The collector cannot verify their own receipt.', 'Blagajnik ne može da proveri sopstvenu potvrdu.'),
      verifyFirst: c('Duhet kontrolli i një punonjësi tjetër para aktivizimit.', 'Потребна е проверка од друг вработен пред активирањето.', 'A second worker must verify the receipt before activation.', 'Drugi zaposleni mora da proveri potvrdu pre aktiviranja.'),
      recipient: c('Zgjidhni një punonjës tjetër të degës.', 'Изберете друг вработен од подружницата.', 'Choose a different worker in the branch.', 'Izaberite drugog zaposlenog iz poslovnice.'),
      rosterDuplicate: c('Punonjësi përsëritet në këtë listë.', 'Вработениот се повторува во списокот.', 'This employee appears more than once in the roster.', 'Ovaj zaposleni se pojavljuje više puta na spisku.'),
      rosterCap: c('Lista kapërcen numrin e lejuar të vendeve.', 'Списокот го надминува дозволениот број на места.', 'The roster exceeds the permitted seat count.', 'Spisak premašuje dozvoljeni broj mesta.'),
      rosterChoose: c('Zgjidhni një listë të provës.', 'Изберете пробен список.', 'Choose a rehearsal roster.', 'Izaberite probni spisak.'),
      rosterPending: c('Kërkohet lista e vlefshme dhe miratimi i versionit përkatës.', 'Потребни се важечки список и одобрување на соодветната верзија.', 'A valid roster and approval of its exact revision are required.', 'Potreban je važeći spisak i odobrenje baš te verzije.'),
      paymentFirst: c('Pagesa duhet të përputhet me faturën para aktivizimit.', 'Уплатата мора да се усогласи со фактурата пред активирањето.', 'The payment must match the invoice before activation.', 'Uplata mora da se podudara sa fakturom pre aktiviranja.'),
      noPayments: c('Arkëtimet nuk janë regjistruar ende.', 'Сè уште нема евидентирани наплати.', 'No cash receipts have been recorded.', 'Nije evidentirana nijedna gotovinska uplata.'),
      buyer: c('Zgjidhni një anëtar sintetik.', 'Изберете синтетички член.', 'Choose a synthetic member.', 'Izaberite probnog člana.'),
      unconfirmed: c('Ruajtja nuk u konfirmua. Kontrolloni gjendjen para riprovës.', 'Зачувувањето не е потврдено. Проверете ја состојбата пред повторен обид.', 'Saving was not confirmed. Check the state before retrying.', 'Čuvanje nije potvrđeno. Proverite stanje pre nego što pokušate ponovo.'),
      unread: c('Regjistri lokal nuk u lexua.', 'Локалниот регистар не се вчита.', 'The local register could not be read.', 'Lokalni registar nije mogao da se učita.'),
    })[code] || c('Veprimi nuk u krye. Kontrolloni gjendjen.', 'Дејството не е завршено. Проверете ја состојбата.', 'The action did not complete. Check the state.', 'Radnja nije završena. Proverite stanje.');
  }

  function render(focus = false) {
    const profile = S.actor(profileId);
    fieldSequence = 0;
    bar(profile);
    document.documentElement.lang = F.LANG[lang];
    document.title = sectionLabel(view) + ' · Interdomestik';
    let contents;
    if (!rehearsal) contents = gate();
    else if (!S.canRead(profile)) contents = title(sectionLabel(view)) + safety() +
      (profile ? status(errorCopy('denied')) : '') + panel(c('Zgjidhni profilin e punës', 'Изберете работен профил', 'Choose a worker profile', 'Izaberite radni profil'), profileSelect());
    else {
      try {
        const state = S.get(profileId, rehearsal, reportDay);
        contents = view === 'company' && S.companyOffice(profile) ? company(state, profile) :
          view === 'close' && S.canClose(profile) ? cashClose(state) :
          view === 'cash' ? cash(state, profile) : title(sectionLabel(view)) + safety() + status(errorCopy('denied'));
      } catch (_) {
        contents = title(sectionLabel(view)) + status(errorCopy('unread'));
      }
    }
    const announcement = feedback ? '<p id="sales-feedback" tabindex="-1" class="sales-feedback note note-ok" role="status">' +
      c('Veprimi u ruajt në provë.', 'Дејството е зачувано во пробата.', 'The rehearsal action was saved.', 'Probna radnja je sačuvana.') + '</p>' : '';
    // Announcements sit after the page heading, before the affected forms.
    const headingEnd = contents.indexOf('</h1></div>') + '</h1></div>'.length;
    main.innerHTML = contents.slice(0, headingEnd) + announcement + contents.slice(headingEnd);
    if (focus) (document.getElementById('sales-feedback') || document.getElementById('sales-title'))?.focus();
  }
  document.addEventListener('change', event => {
    if (busy) return;
    if (event.target.id === 'sales-locale') {
      lang = event.target.value;
      history.replaceState(history.state, '', url(view));
      render();
      header.querySelector('details').open = true;
      document.getElementById('sales-locale').focus();
    } else if (event.target.id === 'sales-close-day') {
      reportDay = S.closeDay(event.target.value);
      history.replaceState(history.state, '', url(view));
      render();
      document.getElementById('sales-close-day').focus();
    } else if (event.target.matches('select[name="profile"]') && S.actor(event.target.value)) {
      profileId = event.target.value;
      sessionStorage.setItem(profileKey, profileId);
      feedback = null;
      const profile = S.actor(profileId);
      if (view === 'close' && !S.canClose(profile) || view === 'company' && !S.companyOffice(profile)) view = 'cash';
      history.replaceState(history.state, '', url(view));
      render(true);
    }
  });
  function errorMessage(code, issue) {
    if (Number.isFinite(issue?.expected) && issue.field === 'amount') {
      return c('Shuma duhet të jetë ', 'Износот треба да биде ', 'The amount must be ', 'Iznos mora biti ') + moneyText(issue.expected) + '.';
    }
    if (issue?.field === 'reference' && issue.expected) {
      return c('Referimi duhet të jetë ', 'Референцата треба да биде ', 'The reference must be ', 'Referenca mora biti ') + issue.expected + '.';
    }
    return errorCopy(code);
  }
  function clearFieldError(control) {
    const id = control.id + '-error';
    document.getElementById(id)?.remove();
    control.removeAttribute('aria-invalid');
    const describedBy = (control.getAttribute('aria-describedby') || '').split(/\s+/).filter(key => key && key !== id);
    if (describedBy.length) control.setAttribute('aria-describedby', describedBy.join(' '));
    else control.removeAttribute('aria-describedby');
  }
  function showError(form, code, issues = []) {
    let first;
    for (const issue of issues) {
      const control = form.elements.namedItem(issue.field);
      if (!control?.id) continue;
      const message = document.createElement('p');
      message.id = control.id + '-error';
      message.className = 'sales-field-error';
      message.dataset.salesError = issue.field;
      message.setAttribute('role', 'alert');
      message.textContent = errorMessage(code, issue);
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute('aria-describedby', [control.getAttribute('aria-describedby'), message.id].filter(Boolean).join(' '));
      control.after(message);
      first ||= control;
    }
    if (!first || code === 'difference') {
      const notice = document.createElement('p');
      notice.className = 'note note-error sales-form-error';
      notice.dataset.salesError = 'form';
      notice.setAttribute('role', 'alert');
      notice.tabIndex = -1;
      notice.textContent = errorCopy(code);
      form.querySelector('h3, h4').after(notice);
      first ||= notice;
    }
    first.focus({ preventScroll: true });
    (first.closest('.field') || first).scrollIntoView({ block: 'center', inline: 'nearest' });
  }
  main.addEventListener('focusin', event => {
    const target = event.target;
    if (!salesDock?.offsetHeight) return;
    const reveal = () => {
      if (document.activeElement !== target) return;
      const bounds = target.getBoundingClientRect();
      if (bounds.top < 0 || bounds.bottom > salesDock.getBoundingClientRect().top) {
        target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      }
    };
    reveal();
    requestAnimationFrame(reveal);
  });
  main.addEventListener('input', event => {
    if (event.target.matches('[aria-invalid="true"]')) clearFieldError(event.target);
  });
  main.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.matches('form[data-sales-action]')) return;
    event.preventDefault();
    if (busy) return;
    busy = true;
    feedback = null;
    document.getElementById('sales-feedback')?.remove();
    form.querySelector('.sales-form-error')?.remove();
    form.querySelectorAll('[aria-invalid="true"]').forEach(clearFieldError);
    const submit = form.querySelector('button[type="submit"]');
    const action = form.dataset.salesAction;
    const draft = Object.fromEntries(new FormData(form));
    if (action === 'closeCash') draft.day = S.closeDay(reportDay);
    submit.disabled = true;
    form.setAttribute('aria-busy', 'true');
    try {
      const result = await S.act(action, draft, profileId, rehearsal);
      if (result.code === 'difference') {
        // The check was logged. Refresh its history without clearing the form.
        render();
        const retry = [...main.querySelectorAll('form[data-sales-action]')].find(candidate =>
          candidate.dataset.salesAction === action && candidate.elements.namedItem('receipt')?.value === draft.receipt);
        if (retry) {
          for (const [name, value] of Object.entries(draft)) retry.elements.namedItem(name).value = value;
          showError(retry, result.code, result.issues);
        }
      } else {
        feedback = true;
        render(true);
      }
    } catch (error) {
      showError(form, error.message, error.issue ? [error.issue] : []);
    } finally {
      busy = false;
      submit.disabled = false;
      form.removeAttribute('aria-busy');
    }
  });
  header.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const open = event.target.closest('details[open]');
    if (open) { open.open = false; open.querySelector('summary').focus(); }
  });
  window.addEventListener('storage', event => {
    if (event.key === S.key && !busy && !document.activeElement?.closest('form[data-sales-action]')) {
      feedback = null;
      render();
    }
  });
  render();
})();
