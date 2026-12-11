(function () {
  'use strict';

  const A = window.RadhaPilotAccess;
  const R = window.Radha;
  const H = window.RadhaHyrja;
  const copy = {
    signin: ['Hyni në llogari', 'Најавете се', 'Sign in', "Prijavite se"],
    email: ['Email', 'Е-пошта', 'Email', "Imejl"],
    emailRequired: ['Shkruani një adresë email të vlefshme.', 'Внесете важечка адреса за е-пошта.', 'Enter a valid email address.', "Unesite važeću imejl adresu."],
    password: ['Fjalëkalimi', 'Лозинка', 'Password', "Lozinka"],
    passwordRequired: ['Shkruani fjalëkalimin.', 'Внесете ја лозинката.', 'Enter your password.', "Unesite lozinku."],
    show: ['Shfaq fjalëkalimin', 'Прикажи ја лозинката', 'Show password', "Prikaži lozinku"],
    hide: ['Fshih fjalëkalimin', 'Скриј ја лозинката', 'Hide password', "Sakrij lozinku"],
    enter: ['Hyr', 'Најави се', 'Sign in', 'Prijavi se'],
    forgot: ['Harruat fjalëkalimin?', 'Ја заборавивте лозинката?', 'Forgot your password?', 'Zaboravili ste lozinku?'],
    back: ['Kthehu te hyrja', 'Назад кон најавата', 'Back to sign in', 'Nazad na prijavu'],
    wrong: ['Emaili ose fjalëkalimi nuk përputhet.', 'Е-поштата или лозинката не се совпаѓа.', 'The email address or password did not match.', "Imejl adresa ili lozinka nisu ispravne."],
    invitation: ['Kam ftesë nga zyra', 'Имам покана од канцеларијата', 'I have an office invitation', "Imam poziv iz kancelarije"],
    instructions: ['Hapni lidhjen në email-in e ftesës. Lidhja vlen 7 ditë dhe përdoret një herë.', 'Отворете ја врската во е-поштата со поканата. Врската важи 7 дена и се користи еднаш.', 'Open the link in your invitation email. The link is valid for 7 days and can be used once.', "Otvorite vezu iz poziva primljenog imejlom. Veza važi 7 dana i može da se koristi samo jednom."],
    lost: ['Nuk e gjej ftesën', 'Не можам да ја најдам поканата', 'I cannot find my invitation', "Ne mogu da pronađem poziv"],
    call: ['Kontakto zyrën', 'Контактирај ја канцеларијата', 'Contact the office', 'Obrati se kancelariji'],
    prototype: ['Radha (prototip)', 'Рада (прототип)', 'Radha (prototype)', 'Radha (prototip)'],
    preview: ['Prototip · Email shembull', 'Прототип · Пример на е-пошта', 'Prototype · Sample email', "Prototip · Primer imejla"],
    openInbox: ['Hap emailin shembull', 'Отвори го примерот на е-пошта', 'Open the sample email', "Otvori primer imejla"],
    noPurchase: ['Anëtarësimi i ri nuk është i hapur ende', 'Новото членство сè уште не е достапно', 'New memberships are not open yet', "Novo članstvo još nije dostupno"],
    pilotOpen: ['Zyra u shërben anëtarëve ekzistues që kanë marrë ftesë.', 'Канцеларијата им помага на постојните членови кои добиле покана.', 'The office supports existing members who have received an invitation.', "Kancelarija pruža podršku postojećim članovima koji su primili poziv."],
    noCode: ['Hyrja me kod nuk është e hapur', 'Најава со код не е достапна', 'Sign-in by code is unavailable', "Prijava pomoću koda nije dostupna"],
    noCodeDetail: ['Hyni me email dhe fjalëkalim. Asnjë kod nuk u dërgua.', 'Најавете се со е-пошта и лозинка. Код не е испратен.', 'Sign in with your email address and password. No code was sent.', "Prijavite se imejl adresom i lozinkom. Kod nije poslat."],
    recovery: ['Rikuperimi i fjalëkalimit', 'Обнова на лозинката', 'Password recovery', "Oporavak lozinke"],
    recoveryDetail: ['Shkruani adresën e email-it të llogarisë.', 'Внесете ја адресата на е-пошта за сметката.', 'Enter the email address for your account.', "Unesite imejl adresu svog naloga."],
    recoverySend: ['Kërko udhëzimet', 'Побарај упатства', 'Request instructions', "Zatraži uputstvo"],
    recoveryNotice: ['Nëse ekziston një llogari me këtë adresë, udhëzimet për rivendosjen përgatiten. Kjo është provë dhe nuk dërgohet email real.', 'Ако постои сметка со оваа адреса, ќе се подготват упатства за ресетирање. Ова е проба и не се испраќа вистинска е-пошта.', 'If an account exists for this address, reset instructions will be prepared. This is a simulation and does not send real email.', "Ako postoji nalog sa ovom adresom, biće pripremljena uputstva za obnovu lozinke. Ovo je proba i stvarni imejl se ne šalje."],
    cannotSave: ['Ruajtja nuk u konfirmua. Provoni përsëri.', 'Зачувувањето не е потврдено. Обидете се повторно.', 'The save could not be confirmed. Try again.', 'Čuvanje nije potvrđeno. Pokušajte ponovo.'],
    signing: ['Po kontrollojmë hyrjen…', 'Ја проверуваме најавата…', 'Checking your sign-in…', "Proveravamo prijavu…"],
    inviteSubject: ["Ftesë nga Zyra e Shkupit", "Покана од канцеларијата во Скопје", "An invitation from the Skopje office", 'Poziv iz kancelarije u Skoplju'],
    inviteBody: ["Zyra e Shkupit ju fton të aktivizoni qasjen për anëtarësinë tuaj në Interdomestik. Me këtë llogari mund të ndiqni rastet dhe t’i dërgoni dokumentet që ju kërkon zyra. Lidhja vlen 7 ditë dhe përdoret një herë.", "Канцеларијата во Скопје ве поканува да го активирате пристапот до вашето членство во Интердоместик. Со оваа сметка можете да ги следите предметите и да ги испраќате документите што ги бара канцеларијата. Врската важи 7 дена и се користи еднаш.", "The Skopje office invites you to activate access to your Interdomestik membership. Use your account to follow cases and send documents the office requests. The link is valid for 7 days and can be used once.", 'Kancelarija u Skoplju vas poziva da aktivirate pristup svom članstvu u Interdomestiku. Na nalogu možete da pratite predmete i pošaljete dokumente koje kancelarija zatraži. Veza važi 7 dana i može da se koristi samo jednom.'],
    openInvite: ['Hap lidhjen e ftesës', 'Отвори ја врската за поканата', 'Open the invitation link', 'Otvori vezu iz poziva'],
    nextTitle: ["Pas aktivizimit", "По активирањето", "After activation", 'Posle aktivacije'],
    nextDetail: ["Te «Radha juaj» do të gjeni dokumentin që kërkon zyra, arsyen dhe afatin.", "Во „Ваш ред“ ќе ги видите документот што го бара канцеларијата, причината и рокот.", "“Your turn” shows the document the office is requesting, the reason and the due date.", 'U odeljku „Vaš red“ videćete koji dokument kancelarija traži, zašto i do kada.'],
    invitePreview: ['Prototip · Email i simuluar i ftesës (WP‑13)', 'Прототип · Симулирана покана по е-пошта (WP‑13)', 'Prototype · Simulated invitation email (WP‑13)', 'Prototip · Simulirani poziv putem e-pošte (WP‑13)'],
    inboxEmpty: ['Nuk ka ftesë të vlefshme në kutinë e provës', 'Нема важечка покана во пробното сандаче', 'There is no valid invitation in the test inbox', 'U probnom sandučetu nema važećeg poziva'],
    inboxEmptyDetail: ['Nëse nuk e gjeni ftesën tuaj, kontaktoni zyrën.', 'Ако не ја најдете вашата покана, контактирајте ја канцеларијата.', 'Contact the office if you cannot find your invitation.', 'Ako ne možete da pronađete svoj poziv, obratite se kancelariji.'],
    expired: ['Ftesa ka skaduar', 'Поканата е истечена', 'The invitation has expired', 'Poziv je istekao'],
    expiredDetail: ['Zyra ju dërgon një ftesë të re. Kontaktojeni për ta kërkuar.', 'Канцеларијата ќе ви испрати нова покана. Контактирајте ја за да побарате нова покана.', 'The office will send you a new invitation. Contact the office to request one.', 'Kancelarija će vam poslati novi poziv. Obratite joj se da ga zatražite.'],
    requestInvite: ['Kërko ftesë të re', 'Побарај нова покана', 'Request a new invitation', 'Zatraži novi poziv'],
    lostTitle: ['Nuk e keni lidhjen e ftesës?', 'Ја немате врската за поканата?', 'Missing your invitation link?', 'Nemate vezu iz poziva?'],
    lostDetail: ['Kontaktoni zyrën për të kërkuar një ftesë të re. Mos na tregoni fjalëkalimin.', 'Контактирајте ја канцеларијата за нова покана. Не ја споделувајте вашата лозинка.', 'Contact the office for a new invitation. Keep your password private.', 'Obratite se kancelariji da zatražite novi poziv. Nikome ne otkrivajte svoju lozinku.'],
    used: ['Kjo ftesë është përdorur', 'Оваа покана е веќе искористена', 'This invitation has already been used', 'Ovaj poziv je već iskorišćen'],
    usedDetail: ['Hyni me fjalëkalimin tuaj.', 'Најавете се со вашата лозинка.', 'Sign in with your password.', 'Prijavite se svojom lozinkom.'],
    activate: ['Aktivizoni llogarinë tuaj', 'Активирајте ја вашата сметка', 'Activate your account', 'Aktivirajte svoj nalog'],
    activateDetail: ["Zyra e Shkupit e ka përgatitur këtë ftesë për anëtarësinë e Arta Krasniqit. Vendosni një fjalëkalim prove për të hapur llogarinë.", "Канцеларијата во Скопје ја подготви оваа покана за членството на Арта Красниќи. Поставете пробна лозинка за да ја отворите сметката.", "The Skopje office prepared this invitation for Arta Krasniqi’s membership. Set a test password to open the account.", 'Kancelarija u Skoplju pripremila je ovaj poziv za članstvo na ime Arta Krasniqi. Postavite probnu lozinku da biste otvorili nalog.'],
    newPassword: ['Fjalëkalimi i ri', 'Нова лозинка', 'New password', 'Nova lozinka'],
    passwordHint: ['Përdorni të paktën 8 shenja dhe një fjalëkalim vetëm për këtë provë.', 'Користете најмалку 8 знаци и лозинка само за оваа проба.', 'Use at least 8 characters and a password for this simulation only.', 'Koristite najmanje 8 znakova i lozinku namenjenu samo ovoj probi.'],
    confirm: ['Përsëritni fjalëkalimin', 'Повторете ја лозинката', 'Confirm the password', 'Ponovite lozinku'],
    mismatch: ['Fjalëkalimet nuk përputhen.', 'Лозинките не се совпаѓаат.', 'The passwords do not match.', 'Lozinke se ne podudaraju.'],
    consent: ['Pranimet për aktivizimin', 'Согласности за активирање', 'Activation agreements', 'Saglasnosti za aktivaciju'],
    terms: ['I pranoj Kushtet e anëtarësisë (v3.2).', 'Ги прифаќам Условите за членство (v3.2).', 'I accept the Membership Terms (v3.2).', 'Prihvatam Uslove članstva (v3.2).'],
    termsRequired: ['Pranoni Kushtet e anëtarësisë.', 'Прифатете ги Условите за членство.', 'Accept the Membership Terms.', 'Prihvatite Uslove članstva.'],
    privacy: ['E kam lexuar dhe e pranoj Njoftimin e privatësisë (v2.1).', 'Го прочитав и го прифаќам Известувањето за приватност (v2.1).', 'I have read and accept the Privacy Notice (v2.1).', 'Pročitao/la sam i prihvatam Obaveštenje o privatnosti (v2.1).'],
    privacyRequired: ['Pranoni Njoftimin e privatësisë.', 'Прифатете го Известувањето за приватност.', 'Accept the Privacy Notice.', 'Prihvatite Obaveštenje o privatnosti.'],
    readTerms: ['Lexo kushtet', 'Прочитај ги условите', 'Read the terms', 'Pročitaj uslove'],
    readPrivacy: ['Lexo njoftimin', 'Прочитај го известувањето', 'Read the notice', 'Pročitaj obaveštenje'],
    activateButton: ['Aktivizo llogarinë', 'Активирај ја сметката', 'Activate account', 'Aktiviraj nalog'],
    active: ['Llogaria u aktivizua', 'Сметката е активирана', 'Your account is active', 'Nalog je aktiviran'],
    accepted: ['Kushtet e anëtarësisë dhe Njoftimi i privatësisë u regjistruan për provë.', 'Условите за членство и Известувањето за приватност се евидентирани за проба.', 'The Membership Terms and Privacy Notice were recorded for the simulation.', 'Uslovi članstva i Obaveštenje o privatnosti evidentirani su za ovu probu.'],
    home: ["Hap «Radha juaj»", "Отвори „Ваш ред“", "Open “Your turn”", 'Otvori „Vaš red“'],
    check: ['Kontrollo statusin', 'Провери го статусот', 'Check the status', 'Proveri status'],
    unknown: ['Konfirmimi i aktivizimit nuk erdhi', 'Потврдата за активирање не пристигна', 'The activation confirmation did not arrive', 'Potvrda aktivacije nije stigla'],
    unknownDetail: ['Kontrolloni statusin para se të provoni sërish.', 'Проверете го статусот пред повторниот обид.', 'Check the status before trying again.', 'Proverite status pre nego što pokušate ponovo.'],
    demoUnknown: ['Prototip · Simulo mungesën e përgjigjes pas ruajtjes', 'Прототип · Симулирај отсуство на одговор по зачувување', 'Prototype · Simulate no reply after saving', 'Prototip · Simuliraj izostanak odgovora nakon čuvanja'],
    priceTitle: ['Oferta dhe kushtet e anëtarësisë', 'Понуда и услови за членство', 'Membership offer and terms', 'Ponuda i uslovi članstva'],
    priceAmount: ['20 € / vit (shembull sintetik për provën)', '20 € / годишно (синтетички пример за пробата)', '€20 / year (synthetic trial example)', '20 € / godišnje (sintetički primer za probu)'],
    priceEntity: ['Subjekti: Interdomestik · Vendi: Maqedonia e Veriut · Data e zbatimit: 01.12.2026 · Taksa dhe kosto: përfshirë sipas ligjit vendor · Periudha: 12 muaj · Kushtet: v3.2 · Rimbursimi: sipas kushteve të anëtarësisë · Rinovimi: konfirmohet para periudhës së ardhshme.', 'Субјект: Интердоместик · Земја: Северна Македонија · Датум на примена: 01.12.2026 · Даноци и трошоци: вклучени според локалниот закон · Период: 12 месеци · Услови: v3.2 · Поврат: според условите за членство · Обновување: се потврдува пред следниот период.', 'Entity: Interdomestik · Country: North Macedonia · Effective date: 2026-12-01 · Taxes & costs: included per local law · Period: 12 months · Terms: v3.2 · Refunds: per membership terms · Renewal: confirmed before the next period.', 'Subjekt: Interdomestik · Zemlja: Severna Makedonija · Datum primene: 01.12.2026 · Porezi i troškovi: uključeni po lokalnom zakonu · Period: 12 meseci · Uslovi: v3.2 · Povraćaj: po uslovima članstva · Obnova: potvrđuje se pre narednog perioda.'],
    priceBackPublic: ['Kthehu te hyrja publike', 'Назад на јавната страница', 'Back to public entry', 'Nazad na javnu stranicu'],
    priceMembership: ['Kthehu te Anëtarësia', 'Назад кон Членство', 'Back to Membership', 'Nazad na Članstvo'],
    activationStatusTitle: ['Gjendja e aktivizimit', 'Статус на активирање', 'Activation status', 'Status aktivacije'],
    activationPending: ['Aktivizimi është në pritje të konfirmimit nga ofruesi. Mos e provoni pagesën sërish.', 'Активирањето чека потврда од давателот. Не обидувајте се повторно со плаќање.', 'Activation is awaiting provider confirmation. Do not retry payment.', 'Aktivacija čeka potvrdu provajdera. Ne pokušavajte ponovo plaćanje.'],
    activationConfirmed: ['Aktivizimi u konfirmua (dëshmi sintetike e ofruesit). Mund të hapni ballinën ose anëtarësinë.', 'Активирањето е потврдено (синтетички доказ од давателот). Можете да ја отворите почетната или членството.', 'Activation confirmed (synthetic provider proof). You can open home or membership.', 'Aktivacija potvrđena (sintetički dokaz provajdera). Možete otvoriti početnu ili članstvo.'],
    priceMissingTitle: ['Mungon oferta e verifikuar', 'Недостига потврдена понуда', 'No verified offer available', 'Nema potvrđene ponude'],
    priceMissingBody: ['Për këtë vend ose subjekt nuk ka ofertë të publikuar me çmim të miratuar. Angazhimi nuk është aktiv.', 'За оваа држава или субјект нема објавена понуда со одобрена цена. Обврзувањето не е активно.', 'There is no published offer with an approved price for this country or entity. Commitment is disabled.', 'Za ovu zemlju ili subjekat nema objavljene ponude sa odobrenom cenom. Obavezivanje nije aktivno.'],
    activationNoProof: ['Nuk ka dëshmi të konfirmuar nga ofruesi. URL-ja ose hash-i nuk konfirmojnë pagesë apo aktivizim.', 'Нема потврден доказ од давателот. URL-адресата или хашот не потврдуваат плаќање или активирање.', 'No confirmed provider proof. The URL or hash does not confirm payment or activation.', 'Nema potvrđenog dokaza provajdera. URL ili heš ne potvrđuju uplatu niti aktivaciju.'],
    simPendingBtn: ['Simulo pritjen e ofruesit', 'Симулирај чекање од давателот', 'Simulate provider pending', 'Simuliraj čekanje provajdera'],
    simConfirmBtn: ['Simulo konfirmimin e ofruesit', 'Симулирај потврда од давателот', 'Simulate provider confirmation', 'Simuliraj potvrdu provajdera']
  };

  const LOCALES = ['sq', 'mk', 'en', 'sr'];
  function prepare(views) {
    window.RADHA_TRANSLATED_VIEWS = [...(window.RADHA_TRANSLATED_VIEWS || []), ...views];
    window.I18N ||= {};
    const entries = Object.entries(copy);
    LOCALES.forEach((locale, index) => {
      window.I18N[locale] ||= {};
      entries.forEach(([key, variants]) => {
        window.I18N[locale]['pilot_' + key] = variants[index];
      });
    });
  }

  function t(key) {
    return window.I18N[R.contentLocale()]?.['pilot_' + key] || copy[key][2];
  }

  function link(href, key, primary) {
    return '<a class="btn' + (primary ? ' btn-pri' : '') + '" href="' + R.esc(href) + '">' + t(key) + '</a>';
  }

  function heading(key) {
    return '<h1 class="page" id="h" tabindex="-1">' + t(key) + '</h1>';
  }

  function paragraph(key) {
    return '<p>' + t(key) + '</p>';
  }

  function input(id, key, type, options, errorKey) {
    return '<div class="field"><label for="' + id + '">' + t(key) + '</label><input class="input" id="' + id +
      '" type="' + type + '" ' + options + ' data-req="' + R.esc(t(errorKey)) + '"></div>';
  }

  function actions(...html) {
    return '<div class="btn-row">' + html.join('') + '</div>';
  }

  function help() {
    return link(A.href('public.html', 'help'), 'call');
  }

  function invitePanel(standalone) {
    const intro = standalone ? '<div class="card flow">' :
      '<aside class="card flow" aria-labelledby="pilot-invite-title"><h2 id="pilot-invite-title">' + t('invitation') + '</h2>';
    return intro + paragraph('instructions') + actions(link(A.href('member-invite.html', 'lost'), 'lost'), help()) +
      '<details class="demo"><summary>' + t('preview') + '</summary>' +
      link(A.href('member-invite.html', 'inbox'), 'openInbox') + '</details>' + (standalone ? '</div>' : '</aside>');
  }

  function signInView() {
    return '<div class="role-signin"><section class="role-signin-main" aria-labelledby="h">' + heading('signin') +
      '<form class="role-signin-form" id="f-signin" novalidate><div data-errsum></div>' +
      input('user', 'email', 'email', 'autocomplete="username" inputmode="email" spellcheck="false" data-pattern="^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$"', 'emailRequired') +
      input('pass', 'password', 'password', 'autocomplete="current-password" maxlength="256"', 'passwordRequired') +
      '<button class="btn btn-quiet" type="button" id="show" aria-controls="pass" aria-pressed="false">' + t('show') + '</button>' +
      '<div class="role-signin-actions"><button class="btn btn-pri" type="submit">' + t('enter') + '</button></div></form>' +
      '<p><a href="#forgot">' + t('forgot') + '</a></p></section><div class="role-signin-support">' + invitePanel() + '</div></div>';
  }

  function statusView(key, detail) {
    return '<section class="flow">' + heading(key) + paragraph(detail) +
      actions(link('#signin', 'back', true), help()) + invitePanel() + '</section>';
  }

  function forgotView() {
    return '<section class="flow">' + heading('recovery') + paragraph('recoveryDetail') +
      '<form class="card flow" id="f-forgot" novalidate><div data-errsum></div>' +
      input('fg-email', 'email', 'email', 'autocomplete="email" inputmode="email" spellcheck="false" data-pattern="^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$"', 'emailRequired') +
      actions('<button class="btn btn-pri" type="submit">' + t('recoverySend') + '</button>', link('#signin', 'back')) +
      '<div id="fg-res" role="status"></div></form>' + help() + '</section>';
  }

  function report(form, key) {
    const status = document.createElement('p');
    status.className = 'errsum';
    status.setAttribute('role', 'alert');
    status.tabIndex = -1;
    status.textContent = t(key);
    form.querySelector('[data-errsum]').replaceChildren(status);
    status.focus();
  }

  function wireSignIn() {
    const form = document.getElementById('f-signin');
    if (!form) return;
    const password = form.querySelector('#pass');
    form.querySelector('#show').onclick = function () {
      const visible = password.type === 'password';
      password.type = visible ? 'text' : 'password';
      this.setAttribute('aria-pressed', String(visible));
      this.textContent = t(visible ? 'hide' : 'show');
    };
    form.onsubmit = async event => {
      event.preventDefault();
      const button = form.querySelector('[type=submit]');
      if (button.disabled || !R.validate(form)) return;
      button.disabled = true;
      button.textContent = t('signing');
      try {
        const success = await A.signIn(form.querySelector('#user').value, password.value);
        if (!form.isConnected) return;
        if (success) location.assign(A.memberHref(false));
        else {
          password.value = '';
          report(form, 'wrong');
        }
      } catch (_) {
        if (form.isConnected) report(form, 'cannotSave');
      } finally {
        if (form.isConnected) {
          button.disabled = false;
          button.textContent = t('enter');
        }
      }
    };
  }

  function wireRecovery() {
    const form = document.getElementById('f-forgot');
    if (!form) return;
    form.onsubmit = event => {
      event.preventDefault();
      if (!R.validate(form)) return;
      try {
        A.requestReset(form.querySelector('#fg-email').value);
        form.querySelector('#fg-res').innerHTML = paragraph('recoveryNotice') +
          '<a class="btn" id="pilot-reset-inbox" href="' + R.esc(A.href('member-reset.html', 'inbox')) + '">' + t('openInbox') + '</a>';
      } catch (_) {
        report(form, 'cannotSave');
      }
    };
  }

  function finishRender(main, state, html, focus) {
    document.body.dataset.view = state;
    document.body.dataset.state = state;
    main.innerHTML = html;
    R.hydrate(main);
    R.applyLocale();
    if (R.contentLocale() === 'sr') {
      const help = document.querySelector('.m-top a[data-icon="help"]');
      const label = help && [...help.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
      if (label) label.textContent = 'Pomoć';
    }
    const title = main.querySelector('#h');
    R.title(title.textContent + ' · ' + t('prototype'), false);
    if (focus) title.focus();
  }

  function priceView() {
    const q = new URLSearchParams(location.search);
    const V = window.RadhaPilotValue;
    const fromMembership = q.get('from') === 'membership';
    const backHref = V.localReleaseHref(fromMembership ? A.href('member-account.html', 'membership') : A.href('public.html', 'entry'), q);
    const backKey = fromMembership ? 'priceMembership' : 'priceBackPublic';
    const offer = V.hasOffer(q);
    const canGuide = V.isPublished(q);
    const showValue = canGuide && V.isPilotLocale();
    // #135 verdikti (GAZ135): pa titullin e vjetër dhe pa rastin real; çmimi del vetëm këtu, te kushtet.
    const title = V.isPilotLocale() ? t('priceTitle') : V.text('registrationTitle');
    const guidance = V.localReleaseHref(A.href('public.html', 'guidance'), q);
    const price = V.planPrice(offer) || '<p class="pilot-value-price">' + t('priceMissingTitle') + '</p>';
    return '<section class="card flow pilot-value-hero" data-pilot-value-surface="registration" data-pilot-price data-pilot-offer="' +
      (offer ? 'synthetic' : 'missing') + '"><h1 class="page" id="h" tabindex="-1">' + title + '</h1>' +
      '<div class="pilot-plan-intro">' + price +
      (showValue && offer ? V.benefits() : '') +
      '<div class="pilot-value-actions">' +
        (offer ? V.link('#plan-terms', 'terms', true) : canGuide ? V.link(guidance, 'continueFree', true) : link(backHref, backKey, true)) +
      '</div></div>' +
      V.protection() +
      (offer ? '<section id="plan-terms" class="pilot-plan-terms" tabindex="-1"><h2>' + t('priceTitle') + '</h2><p>' +
        t('priceEntity') + '</p><p>' + t('pilotOpen') + '</p>' +
        '</section>' : '<p>' + t('priceMissingBody') + '</p>') +
      (canGuide || offer ? actions(link(backHref, backKey)) : '') + '</section>';
  }

  function activationStateView() {
    const q = new URLSearchParams(location.search);
    const showSimControls = q.get('sim') === '1' || q.get('demo') === '1';
    let proof = null;
    try { proof = sessionStorage.getItem('radha-shkup-pilot-payment-proof'); } catch {}
    const state = proof === 'confirmed' ? 'confirmed' : proof === 'pending' ? 'pending' : 'unverified';
    const textKey = state === 'confirmed' ? 'activationConfirmed' : state === 'pending' ? 'activationPending' : 'activationNoProof';
    return '<section class="card flow" data-pilot-activation-state="' + state + '">' +
      heading('activationStatusTitle') +
      '<p>' + t(textKey) + '</p>' +
      (showSimControls ? '<div class="btn-row">' +
        '<button type="button" class="btn btn-s" data-pilot-sim-proof="pending">' + t('simPendingBtn') + '</button>' +
        '<button type="button" class="btn btn-s" data-pilot-sim-proof="confirmed">' + t('simConfirmBtn') + '</button>' +
        '</div>' : '') +
      actions(link(A.href('member-home.html', 'turn'), 'home', true), link(A.href('member-account.html', 'membership'), 'priceMembership')) +
      '</section>';
  }

  function mountJoin(main, scenario) {
    const views = ['signin', 'mbyllur', 'signin-code-off', 'wp18', 'forgot', 'price', 'active', 'unknown'];
    prepare(views);
    document.querySelector('.m-nav')?.remove();
    document.addEventListener('DOMContentLoaded', () => document.querySelector('.m-nav')?.remove(), { once: true });
    document.body.dataset.scenario = H.scenario(scenario).id;
    document.querySelector('.m-top .wordmark').href = A.href('public.html', 'entry');
    document.querySelector('.m-top a[data-icon="help"]').href = A.href('public.html', 'help');
    function render(focus) {
      const fragment = location.hash.slice(1) || 'signin';
      const asked = fragment === 'plan-terms' ? 'price' : fragment;
      const bypassMbyllur = ['price', 'active', 'unknown'].includes(asked);
      const safe = bypassMbyllur ? asked : H.effectiveState('sherbim', asked);
      const state = views.includes(safe) ? safe : 'signin';
      document.body.dataset.localeView = state;
      const html = {
        signin: signInView,
        mbyllur: () => statusView('noPurchase', 'pilotOpen'),
        'signin-code-off': () => statusView('noCode', 'noCodeDetail'),
        wp18: () => '<section class="flow">' + heading('invitation') + invitePanel(true) + link('#signin', 'back') + '</section>',
        forgot: forgotView,
        price: priceView,
        active: activationStateView,
        unknown: activationStateView
      };
      finishRender(main, state, html[state](), focus);
      if (fragment === 'plan-terms') main.querySelector('#plan-terms')?.focus();
      main.querySelectorAll('[data-pilot-sim-proof]').forEach(btn => {
        btn.onclick = () => {
          try { sessionStorage.setItem('radha-shkup-pilot-payment-proof', btn.dataset.pilotSimProof); } catch {}
          render(true);
        };
      });
      wireSignIn();
      wireRecovery();
    }
    window.addEventListener('hashchange', () => render(true));
    window.RadhaRerender = () => render(false);
    render(false);
  }

  function activationView() {
    const terms = A.href('public.html', 'terms');
    const privacy = A.href('public.html', 'privacy');
    return '<section class="flow">' + heading('activate') + paragraph('activateDetail') +
      '<form class="card flow ops-activation" id="activation-form" novalidate><div data-errsum></div>' +
      input('demo-pass', 'newPassword', 'password', 'autocomplete="new-password" minlength="8" maxlength="256" data-pattern="[\\s\\S]{8,256}" aria-describedby="invite-pass-hint"', 'passwordHint') +
      '<p class="hint" id="invite-pass-hint">' + t('passwordHint') + '</p>' +
      input('invite-password-confirm', 'confirm', 'password', 'autocomplete="new-password" maxlength="256"', 'confirm') +
      '<fieldset class="flow"><legend>' + t('consent') + '</legend>' +
      '<div class="activation-consent-item"><label class="choice"><input type="checkbox" id="accept-terms" data-req="' + R.esc(t('termsRequired')) + '"><span>' + t('terms') + '</span></label>' +
      '<a href="' + R.esc(terms) + '" target="_blank" rel="noopener">' + t('readTerms') + '</a></div>' +
      '<div class="activation-consent-item"><label class="choice"><input type="checkbox" id="accept-privacy" data-req="' + R.esc(t('privacyRequired')) + '"><span>' + t('privacy') + '</span></label>' +
      '<a href="' + R.esc(privacy) + '" target="_blank" rel="noopener">' + t('readPrivacy') + '</a></div></fieldset>' +
      '<button class="btn btn-pri" type="submit">' + t('activateButton') + '</button>' +
      '<details class="demo"><summary>' + t('prototype') + '</summary><label class="choice"><input type="checkbox" id="invite-sim-unknown"><span>' + t('demoUnknown') + '</span></label></details>' +
      '</form><p class="invite-next"><strong>' + t('nextTitle') + '</strong>' + t('nextDetail') + '</p>' + help() + '</section>';
  }

  function inboxView(delivery) {
    const preview = '<p class="eyebrow">' + t('invitePreview') + '</p>';
    if (!delivery) {
      return preview + heading('inboxEmpty') + paragraph('inboxEmptyDetail') +
        actions(help(), link(A.href('member-join.html', 'signin'), 'back'));
    }
    const locale = LOCALES.includes(delivery.language) ? delivery.language : 'en';
    const text = key => copy[key][LOCALES.indexOf(locale)];
    const href = './' + A.href('member-invite.html', '', { token: delivery.token, loc: locale });
    return preview + '<section class="card flow" lang="' + R.F.LANG[locale] + '" aria-labelledby="h">' +
      '<h1 class="page" id="h" tabindex="-1">' + text('inviteSubject') + '</h1>' +
      '<p>' + R.esc(delivery.email) + '</p><p>' + text('inviteBody') + '</p>' +
      '<p class="invite-next"><strong>' + text('nextTitle') + '</strong>' + text('nextDetail') + '</p>' +
      actions('<a class="btn btn-pri" id="pilot-invite-open" href="' + R.esc(href) + '">' + text('openInvite') + '</a>') + '</section>';
  }

  function mountInvite(main) {
    const views = ['inbox', 'lost', 'expired', 'used', 'activate', 'active', 'unknown', 'error'];
    prepare(views);
    const query = new URLSearchParams(location.search);
    const tokens = query.getAll('token');
    const token = tokens.length === 1 ? tokens[0] : null;
    const signInHref = () => A.href('member-join.html', 'signin');
    const request = () => link(A.href('public.html', 'help'), 'requestInvite', true);
    let result = '';
    function render(focus) {
      let state;
      let delivery;
      try {
        state = result || (location.hash === '#inbox' && tokens.length === 0 ? 'inbox' : A.inviteState(token));
        if (state === 'inbox') delivery = A.deliveredInvite();
      } catch (_) {
        state = 'error';
      }
      document.body.dataset.localeView = state;
      const html = {
        inbox: () => inboxView(delivery),
        lost: () => heading('lostTitle') + paragraph('lostDetail') + actions(request(), link(signInHref(), 'back')),
        expired: () => heading('expired') + paragraph('expiredDetail') + actions(request(), link(signInHref(), 'back')),
        used: () => heading('used') + paragraph('usedDetail') + actions(link(signInHref(), 'enter', true), link(A.href('member-join.html', 'forgot'), 'forgot'), help()),
        activate: activationView,
        active: () => heading('active') + paragraph('accepted') + '<a class="btn btn-pri" id="invite-go-home" href="' + R.esc(A.href('member-home.html', 'invited')) + '">' + t('home') + '</a>',
        unknown: () => heading('unknown') + paragraph('unknownDetail') + actions('<button class="btn btn-pri" id="pilot-invite-check">' + t('check') + '</button>', help()),
        error: () => heading('cannotSave') + actions(link(signInHref(), 'back'), help())
      };
      finishRender(main, state, html[state](), focus);
      const check = document.getElementById('pilot-invite-check');
      if (check) check.onclick = () => {
        try { result = A.inviteState(token) === 'used' ? 'active' : ''; } catch (_) { result = 'error'; }
        render(true);
      };
      const home = document.getElementById('invite-go-home');
      if (home) home.onclick = event => {
        event.preventDefault();
        try { location.assign(A.memberHref(true)); } catch (_) { result = 'error'; render(true); }
      };
      const form = document.getElementById('activation-form');
      if (!form) return;
      form.onsubmit = async event => {
        event.preventDefault();
        const button = form.querySelector('[type=submit]');
        if (button.disabled || !R.validate(form)) return;
        const password = form.querySelector('#demo-pass').value;
        if (form.querySelector('#invite-password-confirm').value !== password) {
          report(form, 'mismatch');
          return;
        }
        button.disabled = true;
        try {
          const saved = await A.activate(token, password);
          if (!form.isConnected) return;
          if (saved) result = form.querySelector('#invite-sim-unknown').checked ? 'unknown' : 'active';
          render(true);
        } catch (_) {
          if (form.isConnected) report(form, 'cannotSave');
        } finally {
          button.disabled = false;
        }
      };
    }
    window.RadhaRerender = () => render(false);
    window.addEventListener('hashchange', () => render(true));
    window.addEventListener('storage', event => {
      if (event.key === window.RadhaImportTrial?.KEY && location.hash === '#inbox' && tokens.length === 0) {
        render(false);
      }
    });
    render(false);
  }

  window.RadhaPilotEntry = { mountJoin, mountInvite };
})();
