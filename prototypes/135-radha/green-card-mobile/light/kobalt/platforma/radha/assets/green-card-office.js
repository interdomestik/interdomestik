/* Rrjedha e zyrës Green Card në prototipin me të dhëna sintetike. */
(function () {
  'use strict';

  function office({ role, lang, ref, state, helper }) {
    const { translate: c, esc, date, stamp, href, badge } = helper;
    const languageTags = window.RadhaFormat.LANG;
    const labels = {
      queue: c('Radha Green Card', 'Работна листа за Зелена карта', 'Green Card queue', "Red predmeta Zelene karte"),
      about: c('E simuluar', 'Симулација', 'Simulated', "Simulacija"),
      refer: c('Referimi', 'Референца', 'Reference', "Referenca"),
      stage: c('Gjendja', 'Состојба', 'Status', "Stanje"),
      owner: c('Përgjegjësi', 'Одговорно лице', 'Assigned staff', "Zadužena osoba"),
      next: c('Hapi i radhës', 'Следен чекор', 'Next step', "Sledeći korak"),
      nextDate: c('Data e ndjekjes', 'Датум за следење', 'Follow-up date', "Datum praćenja"),
      none: c('Pa të dhëna', 'Нема податоци', 'No record', "Nema zapisa"),
      yes: c('Regjistruar', 'Евидентирано', 'Recorded', "Evidentirano"),
      no: c('Mungon', 'Недостасува', 'Missing', "Nedostaje"),
      agreement: c('Marrëveshja për shërbimin', 'Договор за услугата', 'Service agreement', "Ugovor o usluzi"),
      mandate: c('Autorizimi për përfaqësim', 'Полномошно за застапување', 'Power of attorney', "Punomoćje za zastupanje"),
      sharing: c('Pëlqimi ose baza e regjistruar për ndarjen', 'Согласност или заведена основа за споделување', 'Consent or recorded basis to share', "Saglasnost ili evidentirani osnov za deljenje"),
      expires: c('Vlen deri më', 'Важи до', 'Valid until', "Važi do"),
      jurisdiction: c('Juridiksioni', 'Јурисдикција', 'Jurisdiction', "Nadležnost"),
      authority: c('Baza e përfaqësimit dhe ndarjes', 'Основа за застапување и споделување', 'Representation and sharing authority', "Osnov za zastupanje i deljenje podataka"),
      evidenceRef: c('Referenca e dokumentit të autorizimit', 'Референца на документот за полномошно', 'Authority document reference', "Referenca dokumenta o punomoćju"),
      evidenceVersion: c('Versioni i dokumentit', 'Верзија на документот', 'Document version', "Verzija dokumenta"),
      recipientScope: c('Palët e autorizuara për komunikim', 'Дозволени примачи', 'Authorized recipients', "Ovlašćeni primaoci"),
      recipientBoth: c('Byroja dhe siguruesi', 'Бирото и осигурувачот', 'Bureau and insurer', "Biro i osiguravač"),
      recordedAt: c('Regjistruar më', 'Евидентирано на', 'Recorded at', "Evidentirano"),
      recordedBy: c('Regjistruar nga', 'Евидентирано од', 'Recorded by', "Evidentirao"),
      revokedAt: c('Tërhequr më', 'Повлечено на', 'Revoked at', "Opozvano"),
      revokedBy: c('Tërhequr nga', 'Повлечено од', 'Revoked by', "Opozvao"),
      officerAuthority: c('Kontrollova vlefshmërinë dhe fushën e autorizimit për këtë rast.', 'Ги проверив важноста и опфатот на полномошното за овој предмет.', 'I checked the validity and scope of authority for this case.', "Proverio sam važenje i obim punomoćja za ovaj predmet."),
      officerSharing: c('Kontrollova bazën e ndarjes dhe dokumentet e nevojshme për këtë rast.', 'Ги проверив основата за споделување и потребните документи за овој предмет.', 'I checked the basis for sharing and which documents this case requires.', "Proverio sam osnov za deljenje i koji su dokumenti potrebni za ovaj predmet."),
      alertAuthority: c('Rishikoni dokumentet dhe ruani një autorizim të vlefshëm para dërgimit.', 'Прегледајте ги документите и зачувајте важечко полномошно пред испраќање.', 'Review the documents and record current authority before sending.', "Pregledajte dokumente i evidentirajte važeće punomoćje pre slanja."),
      report: c('Procesverbali i policisë', 'Полициски записник', 'Police report', "Policijski zapisnik"),
      card: c('Dokumenti Green Card', 'Документ за Зелена карта', 'Green Card document', "Dokument Zelene karte"),
      bureau: c('Byroja e sigurimeve', 'Бирото за осигурување', 'Insurance bureau', "Biro osiguranja"),
      insurer: c('Siguruesi', 'Осигурувачот', 'Insurer', "Osiguravač"),
      portal: c('Portal', 'Портал', 'Portal', "Portal"),
      phone: c('Telefon', 'Телефон', 'Phone', "Telefon"),
      mail: c('Email', 'Е-пошта', 'Email', "Imejl"),
      text: c('Përshkrimi', 'Опис', 'Description', "Opis"),
      follow: c('Ndjekja e radhës', 'Следно постапување', 'Next follow-up', "Sledeće praćenje"),
      external: c('Regjistri i komunikimit të jashtëm', 'Регистар за надворешна комуникација', 'External communication register', "Registar spoljne komunikacije"),
      sent: c('Komunikimi dalës i regjistruar', 'Евидентирана излезна комуникација', 'Recorded outbound communication', "Evidentirana odlazna komunikacija"),
      received: c('Përgjigjja e regjistruar', 'Евидентиран одговор', 'Recorded reply', "Evidentirani odgovor"),
      closing: c('Mbyllja e rastit', 'Затворање на предметот', 'Close case', "Zatvaranje predmeta"),
      source: c('Burimi', 'Извор', 'Source', "Izvor"),
      documents: c('Dokumentet e nevojshme', 'Потребни документи', 'Required documents', "Potrebni dokumenti"),
    };
    const blank = () => '<span class="muted">' + labels.none + '</span>';
    const dated = value => value ? date(value) : blank();
    const stamped = value => value ? stamp(value) : blank();
    const label = key => labels[key] || esc(key);
    const link = (roleName, target, title) => '<a class="btn btn-s" href="' + esc(href(roleName, target)) + '">' + title + '</a>';
    const cell = (name, value) => '<div><dt>' + name + '</dt><dd>' + value + '</dd></div>';
    const list = (rows, entries, empty) => rows.length
      ? '<ul class="gc-records stack-s">' + rows.map(row => '<li>' + entries(row) + '</li>').join('') + '</ul>'
      : '<p class="muted">' + empty + '</p>';
    const panel = (title, content, attributes = '') => '<section class="card flow" ' + attributes + '><h2>' + title + '</h2>' + content + '</section>';
    const facts = rows => '<dl class="gc-facts">' + rows.map(([name, value]) => cell(name, value)).join('') + '</dl>';
    const statusNote = (content, warning = false) => '<p class="note' + (warning ? ' note-warn' : '') + '" role="status">' + content + '</p>';
    const text = value => '<p dir="auto">' + esc(value || '') + '</p>';
    const set = value => value ? labels.yes : labels.no;

    function field(action, name, title, type = 'text', value = '', required = true, limit = 240) {
      const id = 'gc-' + action + '-' + name;
      const attrs = ' class="input" id="' + id + '" name="' + name + '"' + (required ? ' required' : '');
      const control = type === 'textarea' ?
        '<textarea rows="3" maxlength="900" dir="auto"' + attrs + '>' + esc(value) + '</textarea>' :
        '<input type="' + type + '"' + attrs + ' value="' + esc(value) + '"' + (type !== 'date' ? ' maxlength="' + limit + '"' : '') + '>';
      return '<div class="field"><label for="' + id + '">' + title + '</label>' + control + '</div>';
    }
    function select(action, name, title, options, current = '', required = true) {
      const id = 'gc-' + action + '-' + name;
      const choose = c('Zgjidhni', 'Изберете', 'Choose', "Izaberite");
      return '<div class="field"><label for="' + id + '">' + title + '</label><select class="input" id="' + id +
        '" name="' + name + '"' + (required ? ' required' : '') + '>' +
        (options.length > 1 ? '<option value="">' + choose + '</option>' : '') +
        options.map(([value, caption]) => '<option value="' + esc(value) + '"' + (value === current ? ' selected' : '') + '>' +
          caption + '</option>').join('') + '</select></div>';
    }
    function check(name, title, value = false, checkedValue = '1') {
      return '<label class="choice"><input type="checkbox" name="' + name + '" value="' + esc(checkedValue) + '"' +
        (value ? ' checked' : '') + '><span>' + title + '</span></label>';
    }
    function form(action, title, content, submit, recordRef) {
      return '<form class="card flow" data-gc-action="' + action + '"' + (recordRef ? ' data-gc-ref="' + esc(recordRef) + '"' : '') +
        '><h3>' + title + '</h3>' + content + '<div data-gc-form-error role="alert" tabindex="-1"></div><div class="btn-row">' +
        '<button class="btn btn-pri" type="submit">' + submit + '</button></div></form>';
    }

    const phases = {
      new: c('Kërkesë e re', 'Ново барање', 'New request', "Novi zahtev"),
      referred: c('Referuar nga agjenti', 'Упатено од агент', 'Referred by agent', "Uputio agent"),
      assigned: c('Në shqyrtim nga stafi', 'Се разгледува од вработен', 'Under staff review', "Osoblje razmatra predmet"),
      'awaiting-document': c('Presim dokumentin', 'Се чека документот', 'Awaiting document', "Čeka se dokument"),
      'awaiting-register': c('Gati për regjistrin e zyrës', 'Подготвено за регистарот на канцеларијата', 'Ready for the office register', "Spremno za registar kancelarije"),
      'waiting-reply': c('Në pritje të përgjigjes së palës', 'Се чека одговор од страната', 'Awaiting an external reply', "Čeka se odgovor druge strane"),
      'follow-up': c('Për ndjekje nga zyra', 'За следење од канцеларијата', 'Office follow-up', "Kancelarija prati predmet"),
      closed: c('Rasti u mbyll', 'Предметот е затворен', 'Case closed', "Predmet je zatvoren"),
    };
    const phase = phases[state.phase] || labels.none;
    const target = state.caseRef;
    const caseOpen = Boolean(state.intake || state.assignment || (role === 'admin' && state.canWrite)) && !state.closed;
    const register = state.register || [];
    const outgoing = register.filter(entry => entry.type === 'outbound');
    const hasReply = register.some(entry => entry.type === 'inbound');
    const docs = state.documents || [];
    const canUseRegister = caseOpen && state.canWrite && (role === 'admin' || state.isAssigned);
    const currentAuthority = state.authority;
    const expectedAuthority = '<input type="hidden" name="expectedAuthorityId" value="' +
      esc(currentAuthority?.id || '') + '">';
    const registerTitle = label('external') + ' ' + badge('WP-12');
    const back = roleName => link(roleName, '', c('Kthehu te radha', 'Назад кон работната листа', 'Back to queue', "Nazad na red"));
    const availableDocs = docs.filter(doc => ['report', 'card'].includes(doc.id));

    function authorityState() {
      if (!currentAuthority) return {
        key: 'missing',
        valid: false,
        message: c('Nuk është regjistruar ende baza për përfaqësimin.', 'Сè уште нема заведена основа за застапување.', 'Representation authority has not been recorded yet.', "Punomoćje za zastupanje još nije evidentirano."),
      };
      if (currentAuthority.revokedAt) return {
        key: 'revoked',
        valid: false,
        message: c('Autorizimi u tërhoq. Dërgimet e reja janë të bllokuara.', 'Полномошното е повлечено. Нови испраќања се блокирани.', 'Authority was revoked. New outbound communication is blocked.', "Punomoćje je opozvano. Nova odlazna komunikacija je blokirana."),
      };
      if (currentAuthority.expired) return {
        key: 'expired',
        valid: false,
        message: c('Autorizimi ka skaduar. Dërgimet e reja janë të bllokuara.', 'Полномошното е истечено. Нови испраќања се блокирани.', 'Authority has expired. New outbound communication is blocked.', "Punomoćje je isteklo. Nova odlazna komunikacija je blokirana."),
      };
      if (!currentAuthority.recipientParties.length) return {
        key: 'blocked',
        valid: false,
        message: c(
          'Nuk janë shënuar palët e autorizuara. Regjistroni autorizimin që përcakton me kë mund të komunikoni.',
          'Дозволените примачи не се заведени. Заведете полномошно што утврдува со кого може да комуницирате.',
          'Recipient scope has not been recorded. Record the authority that specifies whom you may contact.', "Primaoci nisu evidentirani. Evidentirajte punomoćje koje navodi kome se možete obratiti."
        ),
      };
      if (!currentAuthority.valid) return {
        key: 'blocked',
        valid: false,
        message: c('Dokumentet e përfaqësimit ose kontrolli i stafit mungojnë.', 'Недостасуваат документи за застапување или потврда од вработен.', 'Representation documents or staff verification are missing.', "Nedostaju dokumenti za zastupanje ili potvrda osoblja."),
      };
      return {
        key: 'valid',
        valid: true,
        message: c('Përfaqësimi u verifikua për këtë rast.', 'Застапувањето е проверено за овој предмет.', 'Representation authority was verified for this case.', "Punomoćje za zastupanje je provereno za ovaj predmet."),
      };
    }

    const recipientOptions = [
      ['bureau', labels.bureau], ['insurer', labels.insurer], ['bureau-and-insurer', labels.recipientBoth],
    ];

    const noDocuments = c('Pa dokumente', 'Без документи', 'No documents', "Bez dokumenata");
    const bureauDocuments = c('Dokumentet për byronë', 'Документи за бирото', 'Documents for the bureau', "Dokumenti za biro");
    const insurerDocuments = c('Dokumentet për siguruesin', 'Документи за осигурувачот', 'Documents for the insurer', "Dokumenti za osiguravača");
    const documentOptions = Object.entries(window.GreenCardTrial.documentAllocations).map(([value, ids]) =>
      [value, ids.length ? ids.map(label).join(' + ') : noDocuments]);

    function evidenceFields(record) {
      const recipient = recipientOptions.find(([scope]) => scope === record.recipientScope);
      return [
        [labels.evidenceRef, record.evidenceRef ? esc(record.evidenceRef) : blank()],
        [labels.evidenceVersion, record.evidenceVersion ? esc(record.evidenceVersion) : blank()],
        [labels.recipientScope, recipient ? recipient[1] : blank()],
        ...(record.documentAllocation ? [
          [bureauDocuments, documentOptions.find(([value]) => value === record.documentAllocation.bureau)[1]],
          [insurerDocuments, documentOptions.find(([value]) => value === record.documentAllocation.insurer)[1]],
        ] : []),
      ];
    }

    function authorityHistory() {
      const rows = state.authorityHistory || [];
      if (!rows.length) return '';
      const captions = {
        active: c('Në fuqi', 'Во сила', 'In effect', "Na snazi"),
        revoked: c('I tërhequr', 'Повлечено', 'Revoked', "Opozvano"),
        superseded: c('I zëvendësuar', 'Заменето', 'Superseded', "Zamenjeno"),
        expired: c('I skaduar', 'Истечено', 'Expired', "Isteklo"),
        incomplete: c('Kërkon verifikim', 'Потребна е проверка', 'Verification needed', "Potrebna provera"),
      };
      const title = c('Historiku i autorizimeve', 'Историја на полномошната', 'Authority history', "Istorija punomoćja");
      const records = rows.slice().reverse().map(record =>
        '<li class="card flow" data-gc-authority-record="' + esc(record.status) + '" data-gc-authority-id="' +
        esc(record.id) + '"><h3>' + captions[record.status] + '</h3>' + facts([
          ...evidenceFields(record),
          [labels.recordedAt, stamped(record.at)],
          [labels.recordedBy, esc(record.actor)],
          [labels.jurisdiction, esc(record.jurisdiction)],
          [labels.expires, dated(record.expires)],
          ...(record.revokedAt ? [
            [labels.revokedAt, stamped(record.revokedAt)],
            [labels.revokedBy, esc(record.revokedBy)],
          ] : []),
        ]) + '</li>').join('');
      return '<details class="gc-secondary-details" data-gc-authority-history><summary>' +
        title + ' (' + rows.length + ')</summary><ol class="gc-records stack-s">' + records + '</ol></details>';
    }

    function authorityPanel() {
      const authority = authorityState();
      const fields = currentAuthority ? facts([
        ...evidenceFields(currentAuthority),
        [label('agreement'), set(currentAuthority.agreement)],
        [label('mandate'), set(currentAuthority.mandate)],
        [label('sharing'), set(currentAuthority.sharing)],
        [c('Kontrolli i përfaqësimit', 'Проверка на застапувањето', 'Representation verification', "Provera zastupanja"), set(currentAuthority.attestAuthority)],
        [c('Kontrolli i ndarjes', 'Проверка на споделувањето', 'Sharing verification', "Provera osnova za deljenje"), set(currentAuthority.attestSharing)],
        [label('jurisdiction'), esc(currentAuthority.jurisdiction || '')],
        [label('expires'), dated(currentAuthority.expires)],
        ...(currentAuthority.revokedAt ? [
          [labels.revokedAt, stamped(currentAuthority.revokedAt)],
          [labels.revokedBy, esc(currentAuthority.revokedBy)],
        ] : []),
      ]) : '';
      const edit = !canUseRegister ? '' : form('setAuthority',
        c('Regjistro një autorizim të ri', 'Заведи ново полномошно', 'Record a new authority', "Evidentirajte novo punomoćje"),
        expectedAuthority + '<p>' + c(
          'Shënoni dokumentin sintetik dhe versionin. Çdo autorizim ruhet veçmas në historik.',
          'Внесете го синтетичкиот документ и неговата верзија. Секое полномошно се зачувува одделно во историјата.',
          'Enter the synthetic document and version. Each authority has its own entry in the history.', "Unesite sintetički dokument i njegovu verziju. Svako punomoćje ima zaseban zapis u istoriji."
        ) + '</p>' + '<fieldset><legend>' + labels.authority + '</legend>' +
        check('agreement', labels.agreement) +
        check('mandate', labels.mandate) +
        check('sharing', labels.sharing) + '</fieldset>' +
        field('setAuthority', 'evidenceRef', labels.evidenceRef, 'text', '', true, 80) +
        field('setAuthority', 'evidenceVersion', labels.evidenceVersion, 'text', '', true, 30) +
        select('setAuthority', 'recipientScope', labels.recipientScope, recipientOptions) +
        '<fieldset data-gc-document-allocation hidden disabled><legend>' +
        c('Dokumentet e autorizuara sipas marrësit', 'Дозволени документи по примач', 'Authorized documents by recipient', "Dozvoljeni dokumenti po primaocu") +
        '</legend><p class="hint">' + c(
          'Zgjidhni për secilin marrës dokumentet që lejon autorizimi i kësaj dosjeje.',
          'За секој примач изберете ги документите што ги дозволува полномошното за овој предмет.',
          'For each recipient, choose the documents allowed by the authority for this case.',
          "Za svakog primaoca izaberite dokumente koje dozvoljava ovlašćenje za ovaj predmet."
        ) + '</p>' +
        select('setAuthority', 'bureauDocuments', bureauDocuments, documentOptions) +
        select('setAuthority', 'insurerDocuments', insurerDocuments, documentOptions) + '</fieldset>' +
        select('setAuthority', 'jurisdiction', labels.jurisdiction, [['MK', c('Maqedonia e Veriut', 'Северна Македонија', 'North Macedonia', "Severna Makedonija")]], 'MK') +
        field('setAuthority', 'expires', labels.expires, 'date') +
        '<fieldset><legend>' + c('Konfirmimet e stafit', 'Потврди од вработениот', 'Staff attestations', "Potvrde osoblja") + '</legend>' +
        check('attestAuthority', labels.officerAuthority) + check('attestSharing', labels.officerSharing) + '</fieldset>',
        c('Ruaj autorizimin', 'Зачувај го полномошното', 'Save authority', "Sačuvajte punomoćje"), target);
      const revoke = canUseRegister && currentAuthority && !currentAuthority.revokedAt ? form('revoke',
        c('Tërhiq autorizimin', 'Повлечи го полномошното', 'Revoke authority', "Opozovite punomoćje"),
        expectedAuthority + '<p>' + c(
          'Tërheqja ndalon dërgimet e reja. Regjistri i mëparshëm mbetet i lexueshëm.',
          'Повлекувањето ги запира новите испраќања. Претходниот регистар останува достапен.',
          'Revocation blocks new outbound communication. Earlier register entries remain readable.', "Opoziv blokira novu odlaznu komunikaciju. Raniji zapisi u registru ostaju dostupni za čitanje."
        ) + '</p>', c('Konfirmo tërheqjen', 'Потврди го повлекувањето', 'Confirm revocation', "Potvrdite opoziv"), target) : '';
      return panel(labels.authority + ' ' + badge('WP-12'), statusNote(authority.message, !authority.valid) + revoke + authorityHistory() +
        fields + edit,
        'id="gc-authority" data-gc-authority-state="' + authority.key + '"');
    }

    function registerEntry(entry) {
      const outbound = entry.type === 'outbound';
      const documents = entry.documents || [];
      const evidence = entry.outboundId ? [[labels.source, esc(entry.outboundId)]] : [];
      const scopeSnapshot = entry.authority ? [
        ...evidenceFields(entry.authority),
        [labels.agreement, set(entry.authority.agreement)],
        [labels.mandate, set(entry.authority.mandate)],
        [labels.jurisdiction, esc(entry.authority.jurisdiction)],
        [labels.expires, dated(entry.authority.expires)],
        ...(documents.length ? [[labels.sharing, set(entry.authority.shareValid)]] : []),
      ] : [];
      return '<article class="flow" data-gc-register-entry="' + esc(entry.type) + '"><h3>' +
        (outbound ? labels.sent : labels.received) + '</h3>' + facts([
          [labels.source, label(entry.party) + ' · ' + label(entry.channel)],
          [labels.refer, esc(entry.id)],
          [c('Referimi i palës', 'Референца на страната', 'External reference', "Spoljna referenca"), esc(entry.externalRef)],
          [c('Regjistruar më', 'Евидентирано на', 'Recorded at', "Evidentirano"), stamped(entry.at)],
          ...(entry.actor ? [[c('Regjistruar nga', 'Евидентирано од', 'Recorded by', "Evidentirao"), esc(entry.actor)]] : []),
          [labels.nextDate, dated(entry.date)],
          ...evidence,
          ...scopeSnapshot,
        ]) + registerDescription(entry) +
        (documents.length ? '<p>' + labels.documents + ' · ' + documents.map(doc => label(doc.id)).join(', ') + '</p>' : '') +
        (!outbound ? '<p class="hint">' + c(
          'Ky është qëndrimi i palës nga regjistri. Vendimin për dëmshpërblim e merr siguruesi.',
          'Ова е ставот на страната во регистарот. За надоместокот одлучува осигурувачот.',
          'The register attributes this response to the external party. The insurer decides compensation.', "U registru se ovaj odgovor pripisuje drugoj strani. O naknadi odlučuje osiguravač."
        ) + '</p>' : '') + '</article>';
    }

    function registerDescription(entry) {
      const example = window.GreenCardTrial.registerExample(entry.example, lang);
      if (example) return '<p data-gc-description lang="' + languageTags[lang] + '">' + esc(example) + '</p>';
      const languages = {
        sq: c('Shqip', 'албански', 'Albanian', "Albanski"),
        mk: c('Maqedonisht', 'македонски', 'Macedonian', "Makedonski"),
        en: c('Anglisht', 'англиски', 'English', "Engleski"),
        sr: c('Serbisht', 'српски', 'Serbian', 'Srpski'),
      };
      const original = Object.hasOwn(languages, entry.language) ? entry.language : '';
      const marker = original !== lang ?
        '<p class="hint">' + c('Shënimi origjinal', 'Оригинална белешка', 'Original note', "Izvorna beleška") +
          (original ? ' · ' + languages[original] : '') + '</p>' : '';
      return marker + '<p data-gc-description dir="auto"' + (original ? ' lang="' + languageTags[original] + '"' : '') + '>' +
        esc(entry.text) + '</p>';
    }

    function outgoingForm() {
      if (!canUseRegister) return '';
      if (!currentAuthority?.valid) return '';
      const parties = currentAuthority.recipientParties;
      const attachments = parties.map(party => {
        const allowed = availableDocs.filter(doc => currentAuthority.allowedDocuments[party].includes(doc.id));
        if (!allowed.length) return '';
        return '<fieldset data-gc-documents-for="' + party + '" hidden disabled><legend>' +
          (party === 'bureau' ? bureauDocuments : insurerDocuments) + '</legend>' +
          allowed.map(doc => check('documents', label(doc.id), false, doc.id)).join('') + '</fieldset>';
      }).join('');
      let availability = '';
      if (!currentAuthority.shareValid) availability = c(
        'Skedarët mund të përzgjidhen pas verifikimit të bazës për ndarje.',
        'Датотеки може да изберете по проверката на основата за споделување.',
        'Files become selectable after the sharing basis is verified.', "Datoteke možete izabrati kada proverite osnov za deljenje."
      );
      else if (parties.length === 2 && !currentAuthority.documentAllocation) availability = c(
        'Regjistroni një version të autorizimit që përcakton dokumentet për secilin marrës para se të bashkëngjitni skedarë.',
        'Пред да приложите датотеки, заведете верзија на полномошното што ги наведува документите за секој примач.',
        'Record a version of the authority that specifies the documents for each recipient before attaching files.',
        "Pre prilaganja datoteka evidentirajte verziju punomoćja koja navodi dokumente za svakog primaoca."
      );
      const recipientTitle = c('Pala marrëse', 'Страна примач', 'Recipient party', "Primalac");
      const noAttachments = !availability ? '<p class="hint" data-gc-no-attachments hidden>' + c(
        'Zyra nuk ka dokumente që mund t’ia bashkëngjitë këtij marrësi.',
        'Канцеларијата нема документи што може да ги приложи за овој примач.',
        'The office has no documents it can attach for this recipient.',
        "Kancelarija nema dokumenata koje može priložiti za ovog primaoca."
      ) + '</p>' : '<p class="hint">' + availability + '</p>';
      const recipient = parties.length === 1
        ? '<div class="field gc-outbound-fixed-recipient"><span>' + recipientTitle + '</span>' +
          '<p>' + label(parties[0]) + '</p><input type="hidden" name="party" value="' + esc(parties[0]) + '"></div>'
        : select('outbound', 'party', recipientTitle, parties.map(party =>
          [party, party === 'bureau' ? c('Byroja', 'Бирото', 'Bureau', "Biro") : label(party)]));
      return form('outbound', c('Regjistro komunikim dalës', 'Заведи излезна комуникација', 'Record outbound communication', "Evidentirajte odlaznu komunikaciju"),
        expectedAuthority + '<div class="gc-outbound-routing">' + recipient +
        select('outbound', 'channel', c('Kanali', 'Канал', 'Channel', "Kanal"),
          [['portal', labels.portal], ['phone', labels.phone], ['mail', labels.mail]]) + '</div>' +
        field('outbound', 'externalRef', c('Referimi i palës', 'Референца на страната', 'External reference', "Spoljna referenca")) +
        field('outbound', 'text', labels.text, 'textarea') + attachments + noAttachments +
        field('outbound', 'date', labels.nextDate, 'date'),
        c('Ruaj shënimin', 'Зачувај запис', 'Save record', "Sačuvajte zapis"), target);
    }

    function incomingForm() {
      return canUseRegister && outgoing.length ? form('inbound',
        c('Regjistro përgjigjen e palës', 'Заведи го одговорот на страната', 'Record the external reply', "Evidentirajte odgovor druge strane"),
        select('inbound', 'outboundId', c('Komunikimi dalës përkatës', 'Соодветна излезна комуникација', 'Related outbound record', "Povezani odlazni zapis"),
          outgoing.map(entry => [entry.id, esc(entry.externalRef || entry.id.slice(-8)) + ' · ' + label(entry.party)])) +
        field('inbound', 'text', c('Çfarë tha pala', 'Што одговори страната', 'What the external party said', "Šta je navela druga strana"), 'textarea') +
        field('inbound', 'date', labels.nextDate, 'date'),
        c('Ruaj përgjigjen e palës', 'Зачувај го одговорот на страната', 'Save external reply', "Sačuvajte odgovor druge strane"), target) : '';
    }

    function externalPanel() {
      const canRecordOutbound = Boolean(canUseRegister && currentAuthority?.valid);
      const guard = canUseRegister && !canRecordOutbound ?
        '<div class="gc-register-guard note note-warn"><p>' + labels.alertAuthority + '</p>' +
          '<a href="#gc-authority">' + c('Shiko autorizimin', 'Видете го полномошното', 'View authority', "Pogledajte punomoćje") + '</a></div>' :
        canRecordOutbound ? '<p class="gc-register-guard">' +
          c('Përfaqësimi u verifikua. Mund ta regjistroni komunikimin dalës.',
            'Застапувањето е проверено. Можете да ја заведете излезната комуникација.',
            'Representation was verified. You can record outbound communication.', "Zastupanje je provereno. Možete evidentirati odlaznu komunikaciju.") + '</p>' : '';
      const outgoingAction = outgoingForm();
      const incomingAction = incomingForm();
      const actions = state.phase === 'waiting-reply' ? incomingAction + outgoingAction : outgoingAction + incomingAction;
      const history = '<section class="gc-register-history"><h3>' +
        c('Komunikimet e regjistruara', 'Евидентирани комуникации', 'Recorded correspondence', "Evidentirana prepiska") +
        '</h3>' + list(register, registerEntry, labels.none) + '</section>';
      return panel(registerTitle,
        '<p class="hint">' + c(
          'Zyra regjistron komunikimin që kreu jashtë këtij prototipi.',
          'Канцеларијата ја евидентира комуникацијата што се одвивала надвор од овој прототип.',
          'The office records communications handled outside this prototype.', "Kancelarija evidentira komunikaciju obavljenu izvan ovog prototipa."
        ) + '</p>' + guard + (actions ? '<div class="gc-register-forms">' + actions + '</div>' : '') + history,
        'id="gc-external-register" data-gc-register-state="' +
        (canRecordOutbound ? 'ready' : canUseRegister ? 'blocked' : 'history') + '"');
    }

    function followUpPanel() {
      if (!register.length && !state.followup && !state.closed) return '';
      const update = role === 'staff' && canUseRegister && hasReply ? form('followUp',
        c('Regjistro ndjekjen e kryer', 'Заведи го извршеното следење', 'Record completed follow-up', "Evidentirajte završeno praćenje"),
        field('followUp', 'text', labels.text, 'textarea') +
        field('followUp', 'date', c('Data kur u bë ndjekja', 'Датум на извршеното следење', 'Date followed up', "Datum praćenja"), 'date'),
        c('Ruaj ndjekjen', 'Зачувај го следењето', 'Save follow-up', "Sačuvajte praćenje"), target) : '';
      const close = role === 'staff' && canUseRegister && hasReply && state.followup ?
        form('closeCase', labels.closing,
          '<p class="hint">' + c(
            'Përmblidhni hapat e zyrës dhe përgjigjen e regjistruar. Siguruesi vendos për dëmshpërblimin.',
            'Сумирајте ги чекорите на канцеларијата и заведениот одговор. Осигурувачот одлучува за надоместокот.',
            'Summarize the office steps and the recorded response. The insurer decides compensation.', "Sažmite korake kancelarije i evidentirani odgovor. O naknadi odlučuje osiguravač."
          ) + '</p>' + field('closeCase', 'text', c('Përmbledhja për anëtarin', 'Резиме за членот', 'Summary for the member', "Sažetak za člana"), 'textarea'),
          c('Ruaj dhe mbyll rastin', 'Зачувај и затвори го предметот', 'Save and close case', "Sačuvajte i zatvorite predmet"), target) : '';
      const active = state.followup ? facts([
        [c('Ndjekja e kryer', 'Извршено следење', 'Completed follow-up', "Praćenje je završeno"), esc(state.followup.text)],
        [c('Data kur u bë ndjekja', 'Датум на извршеното следење', 'Date followed up', "Datum praćenja"), dated(state.followup.date)],
      ]) : '';
      const saved = state.closed ? statusNote(phases.closed) + text(state.closed.text) +
        '<p class="hint">' + stamped(state.closed.at) + '</p>' : '';
      return panel(labels.follow, active + update + close + saved, 'id="gc-followup"');
    }

    function caseHeading(title, roleName, includePhase = true) {
      return '<header class="gc-head"><p class="eyebrow">' + labels.about + '</p><h1>' + title + '</h1>' +
        '<p class="sub">' + labels.refer + ' · <strong class="num" data-gc-case-ref>' + esc(target) + '</strong>' +
        (includePhase ? ' · <span data-gc-phase="' + esc(state.phase || '') + '">' + phase + '</span>' : '') + '</p></header>' +
        '<div class="btn-row">' + back(roleName) + '</div>';
    }

    function nextFollowup() {
      const next = state.nextFollowup ?? state.followup ?? state.assignment;
      return typeof next === 'string' ? { date: next, text: '' } : next;
    }

    function queue() {
      const title = role === 'admin' ? labels.external : labels.queue;
      const detail = '<p class="hint">' + labels.about + ' · ' + badge(role === 'admin' ? 'WP-11' : 'WP-12') + '</p>';
      if (!state.intake && !state.assignment && !(role === 'admin' && state.canWrite)) {
        return '<header class="gc-head"><h1>' + title + '</h1></header>' + detail +
          statusNote(c('Nuk ka kërkesë Green Card në këtë radhë.', 'Нема барање за Зелена карта во оваа листа.', 'There is no Green Card request in this queue.', "U ovom redu nema zahteva za Zelenu kartu."));
      }
      const next = nextFollowup();
      const cells = [
        [labels.refer, '<strong class="num" data-gc-case-ref>' + esc(target) + '</strong>'],
        [labels.stage, '<span data-gc-phase="' + esc(state.phase) + '">' + phase + '</span>'],
        ...(role === 'staff' ? [[labels.owner, state.assignment?.name ? esc(state.assignment.name) :
          c('Pa përgjegjës', 'Без одговорно лице', 'Unassigned', "Bez zadužene osobe")]] : []),
        ...(next?.date ? [[labels.nextDate, dated(next.date)]] : []),
      ];
      const overdue = state.isOverdue ? '<p class="note note-warn" data-gc-overdue>' +
        c('Me vonesë', 'Со задоцнување', 'Overdue', "Rok je prošao") + '</p>' : '';
      const source = role === 'staff' && state.intake?.sourceRef ? '<p class="hint">' +
        c('Dosja burimore e referimit', 'Изворно досие на упатувањето', 'Referral source case', "Izvorni predmet za upućivanje") +
        ' · <span class="num">' + esc(state.intake.sourceRef) + '</span></p>' : '';
      return '<header class="gc-head"><h1>' + title + '</h1></header>' + detail +
        panel(c('Rasti Green Card', 'Предмет за Зелена карта', 'Green Card case', "Predmet Zelene karte"), facts(cells) + source + overdue +
          '<div class="btn-row">' + link(role, target, role === 'staff' ?
            c('Hap dosjen', 'Отвори го досието', 'Open case', "Otvorite predmet") :
            c('Hap regjistrin e rastit', 'Отвори го регистарот на предметот', 'Open case register', "Otvorite registar predmeta")) + '</div>',
          'id="gc-intake-queue"');
    }

    function intakePanel() {
      const intake = state.intake;
      if (!intake) return '';
      const member = state.member;
      const referee = intake.sourceRef ? [[c('Dosja burimore e referimit', 'Изворно досие на упатувањето', 'Referral source case', "Izvorni predmet za upućivanje"), esc(intake.sourceRef)]] : [];
      const assign = caseOpen && !state.assignment ? form('assign',
        c('Merr rastin në shqyrtim', 'Преземи го предметот за разгледување', 'Take the case for review', "Preuzmite predmet na pregled"),
        field('assign', 'next', labels.next) + field('assign', 'date', labels.nextDate, 'date'),
        c('Caktoje te vetja', 'Назначи се за одговорно лице', 'Assign to yourself', "Dodelite predmet sebi"), target) : '';
      const assigned = state.assignment ? facts([
        [labels.owner, esc(state.assignment.name)],
        [labels.next, esc(state.assignment.next)],
        [labels.nextDate, dated(state.assignment.date)],
      ]) : '';
      const memberFacts = member ? [
        [c('Anëtari', 'Член', 'Member', "Član"), esc(member.name)],
        [c('Anëtarësia', 'Членство', 'Membership', "Članstvo"), esc(member.number)],
        [c('Anëtarësia vlen deri më', 'Членството важи до', 'Membership valid until', "Članstvo važi do"), dated(member.validUntil)],
      ] : [];
      return panel(c('Kërkesa e pranuar', 'Примено барање', 'Received request', "Primljeni zahtev") + ' ' + badge('WP-12'), facts([
        ...memberFacts,
        [c('Data e aksidentit', 'Датум на несреќата', 'Accident date', "Datum nezgode"), dated(intake.accidentDate)],
        [c('Vendi i aksidentit', 'Земја на несреќата', 'Accident country', "Država nezgode"), esc(intake.country)],
        [c('Vendi i regjistrimit të automjetit', 'Земја на регистрација на возилото', 'Vehicle registration country', "Država registracije vozila"), esc(intake.vehicleCountry)],
        [c('Pranuar më', 'Примено на', 'Received at', "Primljeno"), stamped(intake.at)],
        ...referee,
      ]) + text(intake.summary) + assigned + assign, 'id="gc-staff-intake"');
    }

    function staffDocuments() {
      const request = state.request;
      const sent = request ? facts([
        [c('Kërkesa për procesverbalin', 'Барање за полициски записник', 'Police report request', "Zahtev za policijski zapisnik"), esc(request.text)],
        [c('Afati i brendshëm', 'Внатрешен рок', 'Internal deadline', "Interni rok"), dated(request.date)],
      ]) : '';
      const requestForm = caseOpen && state.isAssigned && state.canWrite && !request && !docs.some(doc => doc.id === 'report') ?
        form('requestDocument', c('Kërko procesverbalin e policisë', 'Побарај го полицискиот записник', 'Request the police report', "Zatražite policijski zapisnik"),
          field('requestDocument', 'text', c('Udhëzimi për anëtarin', 'Упатство за членот', 'Instruction for member', "Uputstvo za člana"), 'textarea') +
          field('requestDocument', 'date', c('Afati i brendshëm', 'Внатрешен рок', 'Internal deadline', "Interni rok"), 'date'),
          c('Ruaj kërkesën për dokument', 'Зачувај го барањето за документ', 'Save document request', "Sačuvajte zahtev za dokument"), target) : '';
      const history = list(docs, doc => '<p><b>' + label(doc.id) + '</b> · ' + stamped(doc.at) + '</p>', labels.none);
      return panel(c('Dokumentet e rastit', 'Документи за предметот', 'Case documents', "Dokumenti predmeta"), sent + history + requestForm, 'id="gc-staff-documents"');
    }

    function internalNotes() {
      const history = list(state.internalNotes || [], entry => text(entry.text) + '<p class="hint">' + esc(entry.actor) + ' · ' +
        stamped(entry.at) + '</p>', labels.none);
      const write = caseOpen && state.isAssigned && state.canWrite ? form('note',
        c('Shto shënim të brendshëm', 'Додај внатрешна белешка', 'Add an internal note', "Dodajte internu belešku"),
        field('note', 'text', labels.text, 'textarea'),
        c('Ruaj shënimin', 'Зачувај ја белешката', 'Save note', "Sačuvajte belešku"), target) : '';
      return panel(c('Shënimet e brendshme', 'Внатрешни белешки', 'Internal notes', "Interne beleške"), history + write, 'id="gc-internal-notes"');
    }

    function staffMessages() {
      const notices = list(state.messages || [], message => {
        const author = message.from === 'staff' ? c('Ekipi i rastit', 'Тимот за предметот', 'Case team', "Tim za predmet") :
          c('Anëtari', 'Членот', 'Member', "Član");
        const memo = message.notification;
        const safeLang = Object.hasOwn(window.RadhaFormat.LANG, message.language) ? window.RadhaFormat.LANG[message.language] : '';
        const status = memo?.status === 'failed' ?
          c('Njoftimi nuk u dërgua', 'Известувањето не е испратено', 'Notification failed', "Slanje obaveštenja nije uspelo") :
          c('Njoftimi u dërgua', 'Известувањето е испратено', 'Notification sent', "Obaveštenje je poslato");
        const retry = caseOpen && state.isAssigned && state.canWrite && memo?.status === 'failed' ?
          form('retryNotice', c('Riprovo njoftimin', 'Повторно испрати известување', 'Retry notification', "Ponovite slanje obaveštenja"),
            '<input type="hidden" name="id" value="' + esc(message.id) + '">',
            c('Riprovo dërgimin', 'Обиди се повторно', 'Retry delivery', "Ponovite dostavu"), target) : '';
        return '<p><b>' + author + '</b> · ' + stamped(message.at) + '</p><p dir="auto"' +
          (safeLang ? ' lang="' + safeLang + '"' : '') + '>' + esc(message.text) + '</p>' +
          (memo ? '<p data-gc-notice-state="' + esc(memo.status) + '" data-gc-notice-locale="' + esc(memo.language) + '">' +
            status + ' · ' + c('Gjuha e marrësit', 'Јазик на примачот', 'Recipient language', "Jezik primaoca") + ' ' + esc(memo.language) +
            ' · ' + c('Përpjekje', 'Обиди', 'Attempts', "Pokušaji") + ' ' + esc(memo.attempts) + '</p>' : '') + retry;
      }, labels.none);
      const recipientLocale = window.GreenCardTrial.memberNotificationLanguage();
      const languageNames = { sq: 'Shqip', mk: 'Македонски', en: 'English', sr: 'Srpski' };
      const reply = caseOpen && state.isAssigned && state.canWrite ? form('staffReply',
        c('Shkruaji anëtarit', 'Пиши му на членот', 'Write to the member', "Pišite članu"),
        '<p class="hint">' + c('Gjuha e marrësit', 'Јазик на примачот', 'Recipient language', "Jezik primaoca") + ' · <span lang="' +
        window.RadhaFormat.LANG[recipientLocale] + '">' + languageNames[recipientLocale] + '</span></p>' +
        field('staffReply', 'text', c('Përgjigjja për anëtarin', 'Одговор за членот', 'Reply for the member', "Odgovor za člana"), 'textarea') +
        check('failed', c('Simulo dështimin e njoftimit', 'Симулирај неуспешно известување', 'Simulate notification failure', "Simulirajte neuspešno slanje obaveštenja")),
        c('Ruaj përgjigjen', 'Зачувај го одговорот', 'Save reply', "Sačuvajte odgovor"), target) : '';
      const clock = state.responseClock;
      const timing = clock ? facts([
        [c('Dokumenti i anëtarit u ruajt', 'Документот на членот е зачуван', 'Member document saved', "Dokument člana je sačuvan"), stamped(clock.from)],
        [c('Deri në fund të ditës së ardhshme të punës', 'До крајот на следниот работен ден', 'By the end of the next working day', "Do kraja narednog radnog dana"), dated(clock.until) + ' · 16:00'],
        [c('Përgjigjja e parë e stafit', 'Прв одговор од вработен', 'First staff reply', "Prvi odgovor osoblja"), stamped(clock.firstReply)],
        ...(Number.isFinite(clock.elapsedMinutes) ? [[c('Minuta deri te përgjigjja', 'Минути до одговор', 'Minutes to reply', "Minuti do odgovora"), esc(clock.elapsedMinutes)]] : []),
      ]) : '';
      return panel(c('Biseda me anëtarin', 'Разговор со членот', 'Member correspondence', "Prepiska sa članom"), timing + notices + reply, 'id="gc-staff-messages"');
    }

    function memberWork() {
      return '<div class="gc-office-lane" data-gc-office-member-work>' + staffDocuments() + staffMessages() + '</div>';
    }

    function externalWork() {
      const followUp = followUpPanel();
      const authority = authorityPanel();
      const registry = externalPanel();
      const registerWork = currentAuthority?.valid || (state.phase === 'waiting-reply' && outgoing.length > 0)
        ? registry + authority
        : authority + registry;
      return '<div class="gc-office-lane gc-office-register" data-gc-office-external-work>' +
        (state.phase === 'follow-up' ? followUp + registerWork : registerWork + followUp) + '</div>';
    }

    function manager() {
      const counts = state.counts || [];
      return '<header class="gc-head"><h1>' + c('Përmbledhja Green Card', 'Преглед за Зелена карта', 'Green Card overview', "Pregled Zelene karte") +
        '</h1><p class="sub">' + labels.about + ' · ' + badge('WP-12') + '</p></header>' +
        panel(c('Numrat dhe datat e ndjekjes', 'Бројки и датуми за следење', 'Counts and follow-up dates', "Broj predmeta i datumi praćenja"),
          facts([[c('Gjithsej', 'Вкупно', 'Total', "Ukupno"), '<strong data-gc-manager-total>' + esc(state.total) + '</strong>']]) +
          list(counts, item => dated(item.date) + ' · <strong>' + esc(item.count) + '</strong>', labels.none),
          'id="gc-manager-aggregate"');
    }

    if (!state.access) return '<header class="gc-head"><h1>' +
      c('Nuk keni qasje', 'Немате пристап', 'Access denied', "Pristup je odbijen") + '</h1></header>';
    if (role === 'manager') return manager();
    if (state.view === 'queue') return queue();
    if (role === 'admin') return caseHeading(labels.external, role, false) + externalWork();
    if (role !== 'staff' || !target || !ref) return '';
    const externalFirst = ['awaiting-register', 'waiting-reply', 'follow-up'].includes(state.phase);
    return caseHeading(c('Dosja Green Card', 'Досие за Зелена карта', 'Green Card case file', "Dosije Zelene karte"), role) +
      intakePanel() + (state.isAssigned ? '<div class="gc-office-work">' +
        (externalFirst ? externalWork() + memberWork() : memberWork() + externalWork()) +
        '</div>' + internalNotes() : '');
  }

  (window.GreenCardViews ||= {}).office = office;
})();
