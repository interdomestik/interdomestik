/* #135 verdikti (GAZ135, 2026-12-09): ballina e pilotit me ftesa + rrjedha e anëtarit.
   Burimi: /Volumes/Dev2TB/audits/lead23-orders/135-gazmend-proposal/verdict.md (AGREED).
   Prototip: të gjitha të dhënat janë sintetike; asgjë nuk dërgohet ose ruhet jashtë kësaj faqeje. */
(function () {
  'use strict';
  /* Prototipi i përbashkët (gaz/135-one, pronari 2026-12-11): faqja publike pa parametër raundi hapet si R17, dizajni me kartë. */
  (function () { try { var u = new URL(location.href), ks = ['shitje', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9', 'r10', 'r11', 'r12', 'r13', 'r14', 'r15', 'r16', 'r17'];
    if (/public\.html$/.test(u.pathname) && !ks.some(function (k) { return u.searchParams.has(k); })) { u.searchParams.set('r17', u.searchParams.get('pilot') === 'shkup' ? 'P' : 'S'); history.replaceState(history.state, '', u.href); } } catch (e) {} })();
  var Q = new URLSearchParams(location.search);
  var LOC = Q.get('loc') === 'mk' ? 'mk' : 'sq';
  var PILOT = 'pilot=shkup&loc=' + LOC;
  var OPEN = Q.get('zyra') !== 'mbyllur';
  var HELP = '../../../../../sherbimi-06/?from=public&loc=' + LOC;

  var DICT = {
    sq: {
      lang: 'sq', title: 'Ftesa · Interdomestik', mtitle: 'Anëtari · Interdomestik',
      urgent: 'Aksident tani? Udhëzimet e sigurisë, pa hyrje e pa pagesë →',
      h1: 'Anëtarësohuni para aksidentit. Kur të vijë oferta, kërkoni konsultë nga zyra në Shkup.',
      sub: '<b>Konsulta përfshihet në anëtarësim:</b> ju themi çfarë përputhet, çfarë mungon dhe cili është hapi i radhës, para se t\'i përgjigjeni siguruesit.',
      exLabel: 'Shembull sintetik përgjigjeje', exMeta: 'Zyra në Shkup · e hënë, 10:40', exText: '«Në ofertë mungon xhami i fenerit nga fotoja 3.»',
      cta: 'Aktivizo ftesën · pa pagesë të re',
      demo: 'Shiko një konsultë · 30 sekonda',
      limitsTitle: 'Çfarë nuk premtojmë',
      limits: ['Zyra: hënë–premte, 08:00–16:00; jashtë orarit, udhëzimet e sigurisë.', 'Nuk është ndihmë në rrugë: askush nuk vjen, pa tërheqje.', 'Ekspertiza dhe ndërmjetësimi: veç, me kosto dhe autorizim.', 'Pa garanci dëmshpërblimi.'],
      terms: 'Kushtet e anëtarësisë', synth: 'Shembull sintetik',
      demoTitle: 'Si duket një konsultë', next: 'Vazhdo', prev: 'Prapa', close: 'Mbaro shembullin', step: 'Hapi %1 nga 4',
      demoSteps: [
        ['Oferta krahasohet me fotot', 'Oferta e siguruesit krahasohet me fotot tuaja: parakolpi ✓, feneri i djathtë ✓, lyerja ✓, xhami i fenerit (fotoja 3) mungon në ofertë.'],
        ['Kërkesa për konsultë', 'Kërkesa u mor · e premte 16:40. Zyra hapet të hënën në 08:00. Deri atëherë nuk pritet asgjë nga ju.'],
        ['Përgjigjja e zyrës', '«Oferta përputhet me pjesët në fotot tuaja. Nuk shohim arsye për ta kundërshtuar. Vendimi është i juaji.» Në një rast tjetër: «Mungon fatura e riparimit. Për dëmin e brendshëm të motorit duhet ekspert: hap i veçantë; kostoja sqarohet para se të vendosni.»'],
        ['Dosja dhe datat', 'Afati juaj: dërgoni faturën deri të enjten, 17 dhjetor. Zyra kontrollon sërish: e premte, 18 dhjetor. Vendimi i siguruesit: ende pa datë të konfirmuar. Ndërmjetësimi nis vetëm me autorizimin tuaj të veçantë.']
      ],
      // anëtari
      back: '← Kthehu te «Radha juaj»',
      active: 'Anëtarësia juaj është aktive nga <b>1 dhjetor 2026</b> deri më <b>30 nëntor 2027</b>, sipas regjistrimit te brokeri. Hapja e llogarisë me ftesë nuk e ndryshon fillimin.',
      activated: 'Ftesa u aktivizua. Nuk keni paguar sërish.',
      turnTitle: 'Radha juaj', turnNone: 'Sot nuk pritet asgjë nga ju.',
      officeOpen: 'Zyra në Shkup është e hapur · deri në 16:00', officeClosed: 'Zyra është e mbyllur · hapet të hënën në 08:00. Udhëzimet e sigurisë janë të hapura tani.',
      readyTitle: 'Gati për ju',
      go: [['ndihme', 'Pata aksident', 'Udhëzimet e sigurisë, pa pritje'], ['oferta', 'Më erdhi oferta', 'Krahasojeni me fotot dhe kërkoni konsultë'], ['dosja', 'Dosja dhe dokumentet', 'Çfarë erdhi, çfarë mungon, tri datat'], ['lendimi', 'Dokumentet e lëndimit', 'Çfarë vërtetojnë për kërkesën'], ['greencard', 'Pala tjetër ka targa të huaja', 'Çfarë të mblidhni'], ['ndermjetesim', 'Si mund ta trajtojë zyra rastin tim?', 'Hap i veçantë, me autorizim']],
      docsTitle: 'Nëse ju ndodh aksident, mbani gati', docs: ['Procesverbalin europian të plotësuar', 'Policën dhe lejen e qarkullimit', 'Foto të vendit, targave dhe dëmeve', 'Të dhënat e palës tjetër'],
      family: 'Mund ta përdorin edhe familjarët tuaj. Kush përfshihet: te kushtet.',
      // oferta
      offTitle: 'Erdhi oferta? Krahasojeni me fotot tuaja.',
      offIntro: 'Oferta e siguruesit krahasohet me fotot dhe dokumentet tuaja.',
      offItems: [['✓', 'Parakolpi i përparmë', 'Në ofertë · duket në fotot 1–2'], ['✓', 'Feneri i djathtë', 'Në ofertë · fotoja 3'], ['?', 'Xhami i fenerit', 'Duket në foton 3 · nuk gjendet në ofertë'], ['✓', 'Lyerja e parakolpit', 'Në ofertë']],
      offQ: 'Pyetja për siguruesin: «A është përfshirë xhami i fenerit, fotoja 3?»',
      offL: 'Kontroll orientues, pa status zyrtar. Vendimi për ofertën është i juaji.',
      askTitle: 'Doni ta shikojë zyra?', ask: 'Kërko konsultë',
      askNote: 'Konsulta përfshihet në anëtarësim: çfarë përputhet, çfarë mungon, hapi i radhës. Nuk jep shifër të re dhe nuk kontakton siguruesin.',
      recTitle: 'Kërkesa për konsultë',
      recNext: 'Çfarë ndodh më pas', rec: ['Në shqyrtim: shfaqet kur një njeri nga zyra e hap kërkesën', 'U përgjigj: me orë, me shkrim në dosje'],
      recNow: 'Kërkesa u mor · e premte 16:40. Zyra hapet të hënën në 08:00. Deri atëherë nuk pritet asgjë nga ju.',
      recNoSla: 'Nuk premtojmë afat përgjigjeje. Kur ka telefonatë, zyra shënon në dosje çfarë u sqarua, çfarë mungon dhe kush e ka hapin e radhës.',
      ansTitle: 'Si duket përgjigjja', ansTabs: ['Oferta e arsyeshme', 'Kur duhet ekspert'],
      ans: ['Shqyrtuar nga zyra në Shkup · e hënë, 14 dhjetor, 10:40. «Oferta përputhet me pjesët në fotot tuaja. Nuk shohim arsye për ta kundërshtuar. Vendimi është i juaji.»', 'Shqyrtuar nga zyra në Shkup · e hënë, 14 dhjetor, 11:20. «Mungon fatura e riparimit. Për dëmin e brendshëm të motorit duhet ekspert: hap i veçantë; kostoja sqarohet para se të vendosni.»'],
      // dosja
      fileTitle: 'Dosja', fileMsg: '«Dokumentin e morëm. Mungon fatura. Zyra e kontrollon sërish të premten.»',
      fileCame: 'Erdhi: procesverbali europian, polica, oferta e siguruesit.', fileMiss: 'Mungon: fatura e riparimit, fotot pas riparimit.', fileMiss2: 'Mungon: fotot pas riparimit.',
      chipYou: 'Pret dokument nga ju', chipOffice: 'Fatura u mor · radha e zyrës', histTitle: 'Me shkrim në dosje', hist: [['E hënë, 14 dhjetor, 10:40 · Konsulta për ofertën', 'Oferta përputhet me pjesët në fotot tuaja. Nuk shohim arsye për ta kundërshtuar. Vendimi është i juaji.'], ['E hënë, 14 dhjetor, 09:30 · Zyra', 'Dokumentin e morëm. Mungon fatura. Zyra e kontrollon sërish të premten.']], gcPublic: 'Green Card · aksident në Shkup', histSent: ['E mërkurë, 16 dhjetor, 09:12 · Ju', 'Fatura e riparimit u dërgua. «Po e shqyrton zyra» shfaqet kur një punonjës e hap dosjen.'],
      dates: [['Afati juaj', 'Dërgoni faturën deri të enjten, 17 dhjetor'], ['Zyra kontrollon sërish', 'E premte, 18 dhjetor'], ['Vendimi i siguruesit', 'Ende pa datë të konfirmuar']],
      send: 'Dërgo faturën (shembull)', sent: 'Fatura u dërgua. Tani e ka radhën zyra.', fileCame2: 'Erdhi: procesverbali europian, polica, oferta e siguruesit, fatura e riparimit.', dateDone: 'U përmbush · fatura u dërgua e mërkurë, 16 dhjetor, 09:12', msgMeta: 'Zyra në Shkup · e hënë, 14 dhjetor, 09:30 · me shkrim në dosje',
      // lëndimi
      injTitle: 'Çfarë vërtetojnë dokumentet për kërkesën tuaj',
      inj: [['✓', 'E dokumentuar', 'Raporti i urgjencës: data dhe lëndimi i regjistruar'], ['?', 'E paqartë', 'Nëse trajtimi vazhdon: mungon raporti i kontrollit'], ['✕', 'Mungon', 'Fatura e fizioterapisë']],
      injDoc: 'Për trajtimin, pyesni mjekun tuaj. Për hapin e radhës, kërkoni konsultë nga zyra.',
      injL: 'Nuk japim diagnozë dhe nuk llogarisim shumë. Dokumentet mjekësore i sheh njeri nga zyra vetëm me pëlqimin tuaj.',
      // ndërmjetësim
      medTitle: 'Si mund ta trajtojë zyra rastin tim?',
      med: 'Ky është hap i veçantë, jashtë konsultës. Në bisedë ju sqarojmë kushtet dhe koston. Ndërmjetësimi nis vetëm pasi të nënshkruani autorizimin e veçantë. Dëmshpërblimi nuk garantohet.',
      medBtn: 'Kërko bisedë për autorizimin', medDone: 'Kërkesën e morëm. Asgjë nuk ka nisur ende.',
      // green card
      gcTitle: 'Pala tjetër ka targa të huaja',
      gcIntro: 'Shembull: aksident në Shkup, pala tjetër me targa italiane.',
      gcSafety: 'Siguria e para: ka të lënduar ose rrezik? Telefononi 112.',
      gcCollect: 'Mblidhni: vendin e regjistrimit, numrin e kartës së gjelbër, siguruesin dhe policën e palës tjetër, procesverbalin europian.',
      gcOffice: 'Zyra vendos nga dosja nëse dhe kujt i drejtohet. Formulari nuk e cakton fajtorin.',
      gcConsTitle: 'Kujt mund t\'i dërgojë zyra dokumente', gcCons: [['Byroja', 'Procesverbali, numri i kartës së gjelbër, fotot e dëmit'], ['Siguruesi', 'Procesverbali, fotot e dëmit, oferta']],
      gcConsNote: 'Çdo pëlqim vlen vetëm për marrësin dhe dokumentet e tij. Asgjë nuk është dërguar.',
      gcL: 'Nuk premtojmë mbulim dhe as që byroja është kontaktuar.'
    },
    mk: {
      lang: 'mk', title: 'Покана · Interdomestik', mtitle: 'Член · Interdomestik',
      urgent: 'Незгода сега? Безбедносни упатства, без најава и без плаќање →',
      h1: 'Зачленете се пред незгодата. Кога ќе стигне понудата, побарајте консултација од канцеларијата во Скопје.',
      sub: '<b>Консултацијата е вклучена во членството:</b> ви кажуваме што се совпаѓа, што недостасува и кој е следниот чекор, пред да му одговорите на осигурителот.',
      exLabel: 'Синтетички пример на одговор', exMeta: 'Канцеларијата во Скопје · понеделник, 10:40', exText: '„Во понудата недостига стаклото на фарот од фотографија 3.“',
      cta: 'Активирајте ја поканата · без ново плаќање',
      demo: 'Погледнете консултација · 30 секунди',
      limitsTitle: 'Што не ветуваме',
      limits: ['Канцеларија: пон–пет, 08:00–16:00; надвор од работното време, безбедносни упатства.', 'Не е помош на пат: никој не доаѓа, без влечење.', 'Вештачење и посредување: посебно, со трошок и овластување.', 'Без гаранција за обештетување.'],
      terms: 'Услови за членство', synth: 'Синтетички пример',
      demoTitle: 'Како изгледа консултација', next: 'Продолжи', prev: 'Назад', close: 'Заврши го примерот', step: 'Чекор %1 од 4',
      demoSteps: [
        ['Понудата се споредува со фотографиите', 'Понудата од осигурителот се споредува со вашите фотографии: браник ✓, десен фар ✓, лакирање ✓, стаклото на фарот (фотографија 3) недостасува во понудата.'],
        ['Барање за консултација', 'Барањето е примено · петок 16:40. Канцеларијата отвора в понеделник во 08:00. Дотогаш ништо не се чека од вас.'],
        ['Одговор од канцеларијата', '„Понудата се совпаѓа со деловите на вашите фотографии. Не гледаме причина да ја оспорите. Одлуката е ваша.“ Во друг случај: „Недостасува фактурата за поправката. За внатрешното оштетување на моторот потребен е вештак: посебен чекор; трошокот се објаснува пред да одлучите.“'],
        ['Предмет и датуми', 'Ваш рок: испратете ја фактурата до четврток, 17 декември. Канцеларијата повторно проверува: петок, 18 декември. Одлука на осигурителот: сè уште без потврден датум. Посредувањето почнува само со ваше посебно овластување.']
      ],
      back: '← Назад кон „Ваш ред“',
      active: 'Вашето членство е активно од <b>1 декември 2026</b> до <b>30 ноември 2027</b>, според регистрацијата кај брокерот. Отворањето на сметката со покана не го менува почетокот.',
      activated: 'Поканата е активирана. Не плативте повторно.',
      turnTitle: 'Ваш ред', turnNone: 'Денес ништо не се чека од вас.',
      officeOpen: 'Канцеларијата во Скопје е отворена · до 16:00', officeClosed: 'Канцеларијата е затворена · отвора в понеделник во 08:00. Безбедносните упатства се достапни сега.',
      readyTitle: 'Подготвено за вас',
      go: [['ndihme', 'Имав незгода', 'Безбедносни упатства, без чекање'], ['oferta', 'Добив понуда', 'Споредете ја со фотографиите и побарајте консултација'], ['dosja', 'Предмет и документи', 'Што пристигна, што недостасува, три датуми'], ['lendimi', 'Документи за повреда', 'Што потврдуваат за барањето'], ['greencard', 'Другата страна има странски таблички', 'Што да соберете'], ['ndermjetesim', 'Како канцеларијата може да го води мојот случај?', 'Посебен чекор, со овластување']],
      docsTitle: 'Ако ви се случи незгода, имајте подготвено', docs: ['Пополнет европски извештај', 'Полиса и сообраќајна дозвола', 'Фотографии од местото, табличките и штетите', 'Податоци за другата страна'],
      family: 'Можат да го користат и членовите на вашето семејство. Кој е вклучен: во условите.',
      offTitle: 'Стигна понудата? Споредете ја со вашите фотографии.',
      offIntro: 'Понудата од осигурителот се споредува со вашите фотографии и документи.',
      offItems: [['✓', 'Преден браник', 'Во понудата · се гледа на фотографии 1–2'], ['✓', 'Десен фар', 'Во понудата · фотографија 3'], ['?', 'Стакло на фарот', 'Се гледа на фотографија 3 · го нема во понудата'], ['✓', 'Лакирање на браникот', 'Во понудата']],
      offQ: 'Прашање за осигурителот: „Дали е вклучено стаклото на фарот, фотографија 3?“',
      offL: 'Ориентациска проверка, без официјален статус. Одлуката за понудата е ваша.',
      askTitle: 'Сакате да ја погледне канцеларијата?', ask: 'Побарајте консултација',
      askNote: 'Консултацијата е вклучена во членството: што се совпаѓа, што недостасува, следниот чекор. Не дава нов износ и не го контактира осигурителот.',
      recTitle: 'Барање за консултација',
      recNext: 'Што следува', rec: ['Во разгледување: се прикажува кога човек од канцеларијата ќе го отвори барањето', 'Одговорено: со време, писмено во предметот'],
      recNow: 'Барањето е примено · петок 16:40. Канцеларијата отвора в понеделник во 08:00. Дотогаш ништо не се чека од вас.',
      recNoSla: 'Не ветуваме рок за одговор. Кога има телефонски разговор, канцеларијата запишува во предметот што се објасни, што недостасува и кој е на ред.',
      ansTitle: 'Како изгледа одговорот', ansTabs: ['Разумна понуда', 'Кога треба вештак'],
      ans: ['Прегледано од канцеларијата во Скопје · понеделник, 14 декември, 10:40. „Понудата се совпаѓа со деловите на вашите фотографии. Не гледаме причина да ја оспорите. Одлуката е ваша.“', 'Прегледано од канцеларијата во Скопје · понеделник, 14 декември, 11:20. „Недостасува фактурата за поправката. За внатрешното оштетување на моторот потребен е вештак: посебен чекор; трошокот се објаснува пред да одлучите.“'],
      fileTitle: 'Предмет', fileMsg: '„Документот го добивме. Недостасува фактурата. Канцеларијата повторно проверува во петок.“',
      fileCame: 'Пристигна: европски извештај, полиса, понуда од осигурителот.', fileMiss: 'Недостасува: фактура за поправката, фотографии по поправката.', fileMiss2: 'Недостасува: фотографии по поправката.',
      chipYou: 'Чека документ од вас', chipOffice: 'Фактурата е примена · ред е на канцеларијата', histTitle: 'Писмено во предметот', hist: [['Понеделник, 14 декември, 10:40 · Консултација за понудата', 'Понудата се совпаѓа со деловите на вашите фотографии. Не гледаме причина да ја оспорите. Одлуката е ваша.'], ['Понеделник, 14 декември, 09:30 · Канцеларија', 'Документот го добивме. Недостасува фактурата. Канцеларијата повторно проверува во петок.']], gcPublic: 'Зелен картон · незгода во Скопје', histSent: ['Среда, 16 декември, 09:12 · Вие', 'Фактурата за поправката е испратена. „Го разгледува канцеларијата“ се прикажува кога вработен ќе го отвори предметот.'],
      dates: [['Ваш рок', 'Испратете ја фактурата до четврток, 17 декември'], ['Канцеларијата повторно проверува', 'Петок, 18 декември'], ['Одлука на осигурителот', 'Сè уште без потврден датум']],
      send: 'Испрати фактура (пример)', sent: 'Фактурата е испратена. Сега е на ред канцеларијата.', fileCame2: 'Пристигна: европски извештај, полиса, понуда од осигурителот, фактура за поправката.', dateDone: 'Исполнето · фактурата е испратена во среда, 16 декември, 09:12', msgMeta: 'Канцеларијата во Скопје · понеделник, 14 декември, 09:30 · писмено во предметот',
      injTitle: 'Што потврдуваат документите за вашето барање',
      inj: [['✓', 'Документирано', 'Извештај од итна помош: датумот и евидентираната повреда'], ['?', 'Нејасно', 'Дали лекувањето продолжува: недостасува контролен извештај'], ['✕', 'Недостасува', 'Фактура за физиотерапија']],
      injDoc: 'За лекувањето, прашајте го вашиот лекар. За следниот чекор, побарајте консултација од канцеларијата.',
      injL: 'Не даваме дијагноза и не пресметуваме износ. Медицинските документи ги гледа човек од канцеларијата само со ваша согласност.',
      medTitle: 'Како канцеларијата може да го води мојот случај?',
      med: 'Ова е посебен чекор, надвор од консултацијата. Во разговор ви ги објаснуваме условите и трошокот. Посредувањето почнува само откако ќе го потпишете посебното овластување. Обештетувањето не се гарантира.',
      medBtn: 'Побарајте разговор за овластувањето', medDone: 'Барањето е примено. Сè уште ништо не е започнато.',
      gcTitle: 'Другата страна има странски таблички',
      gcIntro: 'Пример: незгода во Скопје, другата страна со италијански таблички.',
      gcSafety: 'Безбедноста е прва: има повредени или опасност? Јавете се на 112.',
      gcCollect: 'Соберете: земја на регистрација, број на зелен картон, осигурителот и полисата на другата страна, европскиот извештај.',
      gcOffice: 'Канцеларијата одлучува од предметот дали и до кого да се обрати. Формуларот не го одредува виновникот.',
      gcConsTitle: 'До кого канцеларијата може да испрати документи', gcCons: [['Бирото', 'Извештај, број на зелен картон, фотографии од штетата'], ['Осигурителот', 'Извештај, фотографии од штетата, понуда']],
      gcConsNote: 'Секоја согласност важи само за тој примач и неговите документи. Ништо не е испратено.',
      gcL: 'Не ветуваме покритие ниту дека бирото е контактирано.'
    }
  };
  var T = DICT[LOC];
  function syncLoc() {
    var l = new URLSearchParams(location.search).get('loc') === 'mk' ? 'mk' : 'sq';
    if (l === LOC) return false;
    LOC = l; T = DICT[LOC]; PILOT = 'pilot=shkup&loc=' + LOC; HELP = '../../../../../sherbimi-06/?from=public&loc=' + LOC;
    document.documentElement.lang = LOC; return true;
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function focusEl(el) { if (!el) return; if (!el.matches('a,button,input,[tabindex]')) el.setAttribute('tabindex', '-1'); el.focus(); }
  function announce(msg) { var l = document.getElementById('v135-live'); if (!l) { l = document.createElement('p'); l.id = 'v135-live'; l.className = 'v135-live'; l.setAttribute('aria-live', 'polite'); document.body.append(l); } l.textContent = ''; setTimeout(function () { l.textContent = msg; }, 30); }
  function limits() { return '<aside class="v135-limits" aria-labelledby="v135-lim-t"><h2 id="v135-lim-t">' + esc(T.limitsTitle) + '</h2><ul>' + T.limits.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></aside>'; }
  function items(list) { return '<ul class="v135-items">' + list.map(function (i) { return '<li><span class="v135-mark" aria-hidden="true">' + esc(i[0]) + '</span><span><span class="v135-state">' + esc(i[1]) + '</span>' + esc(i[2]) + '</span></li>'; }).join('') + '</ul>'; }
  function synth() { return '<p class="v135-synth"><span class="tag">' + esc(T.synth) + '</span></p>'; }
  var urgent = function () { return '<a class="v135-urgent" href="' + HELP + '" data-urgent>' + esc(T.urgent) + '</a>'; };


  /* ---------- Paketa: 12 shërbimet (verdikti + Gazmendi, 2026-12-09) ----------
     g: 'in' = në anëtarësim · 'pay' = me çmim anëtari, vetëm me kërkesë · 'soon' = së shpejti (i paliruar, i etiketuar).
     m: destinacioni te anëtari (gjendje e member-135 ose faqja e shërbimit). Të dhënat e shembujve janë sintetike. */
  var SVC = [
    { id: '06', g: 'in', icon: 'sos', m: 'help',
      sq: ['Ndihmë tani', 'Udhëzimet e sigurisë pas aksidentit, pa hyrje.', 'Fotografoni pozicionin e veturave dhe targat para se t\'i lëvizni.'],
      mk: ['Помош веднаш', 'Безбедносни упатства по незгодата, без најава.', 'Фотографирајте ја положбата на возилата и табличките пред да ги поместите.'] },
    { id: '04', g: 'in', icon: 'car', m: '#oferta',
      sq: ['Konsultë për ofertën', 'Para se t\'i përgjigjeni siguruesit: çfarë përputhet dhe çfarë mungon.', 'Oferta nuk përfshin xhamin e fenerit që duket në foton 3.'],
      mk: ['Консултација за понудата', 'Пред да му одговорите на осигурителот: што се совпаѓа и што недостасува.', 'Понудата не го вклучува стаклото на фарот од фотографија 3.'] },
    { id: '02', g: 'in', icon: 'other', m: 'svc02',
      sq: ['Procedura dhe afatet', 'Çfarë dorëzoni, ku dhe deri kur.', 'Dorëzoni procesverbalin te siguruesi juaj dhe ruani dëftesën.'],
      mk: ['Постапка и рокови', 'Што поднесувате, каде и до кога.', 'Поднесете го извештајот кај вашиот осигурител и зачувајте ја потврдата.'] },
    { id: '01', g: 'in', icon: 'car', m: 'svc01',
      sq: ['Baza e kërkesës', 'Çfarë ndikon te kërkesa juaj dhe cila provë mungon.', 'Pala tjetër e pranoi fajin në procesverbal: kjo e mbështet kërkesën.'],
      mk: ['Основа на барањето', 'Што влијае на вашето барање и кој доказ недостасува.', 'Другата страна ја призна вината во извештајот: тоа го поддржува барањето.'] },
    { id: 'dosja', g: 'in', icon: 'folder', m: '#dosja',
      sq: ['Dosja me prova', 'Dokumentet, afatet dhe përgjigjet e zyrës në një vend.', 'Pret dokument nga ju: fatura, deri të enjten.'],
      mk: ['Предмет со докази', 'Документите, роковите и одговорите од канцеларијата на едно место.', 'Чека документ од вас: фактурата, до четврток.'] },
    { id: '03', g: 'in', icon: 'injury', m: '#lendimi',
      sq: ['Dokumentet e lëndimit', 'Çfarë vërtetojnë dokumentet mjekësore për kërkesën.', 'Mungon fatura e fizioterapisë.'],
      mk: ['Документи за повреда', 'Што потврдуваат медицинските документи за барањето.', 'Недостасува фактурата за физиотерапија.'] },
    { id: 'gc', g: 'in', icon: 'card', m: '#greencard',
      sq: ['Green Card në Shkup', 'Kur pala tjetër ka targa të huaja.', 'Shënoni numrin e kartës së gjelbër dhe siguruesin e saj.'],
      mk: ['Зелен картон во Скопје', 'Кога другата страна има странски таблички.', 'Запишете го бројот на зелениот картон и неговиот осигурител.'] },
    { id: '07', g: 'pay', icon: 'expert', m: '#s-07',
      sq: ['Ekspertizë', 'Kur oferta kërkon mendimin e një eksperti.', 'Dëmi i brendshëm i motorit nuk duket në foto.'],
      mk: ['Вештачење', 'Кога понудата бара мислење од вештак.', 'Внатрешното оштетување на моторот не се гледа на фотографија.'] },
    { id: 'med', g: 'pay', icon: 'people', m: '#ndermjetesim',
      sq: ['Ndërmjetësim me siguruesin', 'Zyra e trajton rastin, vetëm me autorizimin tuaj.', 'Asgjë nuk nis para autorizimit të nënshkruar.'],
      mk: ['Посредување со осигурителот', 'Канцеларијата го води случајот, само со ваше овластување.', 'Ништо не почнува пред потпишаното овластување.'] },
    { id: '05', g: 'pay', icon: 'injury', m: '#s-05',
      sq: ['Invaliditeti', 'Shqyrtim nga ekspert kur lëndimi lë pasoja.', 'Koeficientin e vlerëson vetëm eksperti, jo aplikacioni.'],
      mk: ['Инвалидитет', 'Преглед од вештак кога повредата остава последици.', 'Коефициентот го проценува само вештак, не апликацијата.'] },
    { id: '09', g: 'pay', icon: 'court', m: '#s-09',
      sq: ['Avokat dhe gjykatë', 'Kur siguruesi refuzon ose nuk përgjigjet.', 'Para çdo hapi ju sqarojmë koston dhe autorizimin.'],
      mk: ['Адвокат и суд', 'Кога осигурителот одбива или не одговара.', 'Пред секој чекор ви ги објаснуваме трошокот и овластувањето.'] },
    { id: 'von', g: 'soon', icon: 'flight', m: '#s-von',
      sq: ['Vonesa e fluturimit', 'Kontroll nëse vonesa ju jep të drejtë.', 'Fluturimi Shkup–Mynih u vonua 4 orë: çfarë të ruani dhe kë të pyesni.'],
      mk: ['Доцнење на лет', 'Проверка дали доцнењето ви дава право.', 'Летот Скопје–Минхен доцнеше 4 часа: што да зачувате и кого да прашате.'] },
    { id: 'dia', g: 'soon', icon: 'card', m: '#s-dia',
      sq: ['Diaspora', 'Udhëzime për aksidentet jashtë vendit.', 'Aksident në Gjermani me veturë me targa të Shkupit: çfarë të mblidhni.'],
      mk: ['Дијаспора', 'Упатства за незгоди во странство.', 'Незгода во Германија со возило со скопски таблички: што да соберете.'] }
  ];
  var GROUPS = {
    sq: { title: 'Çfarë përfshin anëtarësia juaj', in: 'Në anëtarësim', pay: 'Me çmim anëtari, vetëm kur i kërkoni', soon: 'Në përgatitje',
      tagIn: 'Në anëtarësim', tagPay: 'Me çmim anëtari', tagSoon: 'Në përgatitje', free06: 'Falas edhe pa anëtarësim',
      payNote: 'Kostoja dhe autorizimi sqarohen para se të vendosni. Nuk nis asgjë me një prekje.', soonNote: 'Ky shërbim nuk është ende aktiv në pilot.',
      back: '← Të gjitha shërbimet', ask: 'Kërko bisedë me zyrën', asked: 'Kërkesën e morëm. Asgjë nuk ka nisur ende.', open: 'Hape' },
    mk: { title: 'Што вклучува вашето членство', in: 'Во членството', pay: 'Со цена за членови, само кога ќе побарате', soon: 'Во подготовка',
      tagIn: 'Во членството', tagPay: 'Цена за членови', tagSoon: 'Во подготовка', free06: 'Бесплатно и без членство',
      payNote: 'Трошокот и овластувањето се објаснуваат пред да одлучите. Ништо не почнува со еден допир.', soonNote: 'Оваа услуга сè уште не е активна во пилотот.',
      back: '← Сите услуги', ask: 'Побарајте разговор со канцеларијата', asked: 'Барањето е примено. Сè уште ништо не е започнато.', open: 'Отвори' }
  };
  function svc(id) { for (var i = 0; i < SVC.length; i++) if (SVC[i].id === id) return SVC[i]; return null; }
  function svcHref(sv, member) {
    if (!member) return '#s-' + sv.id;
    if (sv.m === 'help') return HELP;
    if (sv.m === 'svc01' || sv.m === 'svc02') return '../../../../../sherbimi-' + sv.m.slice(3) + '/?from=member&loc=' + LOC;
    return sv.m;
  }
  function shelf(member) {
    syncLoc();
    var out = shelfRaw(member);
    /* R15 pilot: pa çmim edhe te «Çfarë përfshihet» (Astra F14, 2026-12-10). */
    if (!member && typeof r15 === 'function' && (r15() === 'P' || r16() === 'P' || r17() === 'P')) out = out.replace(/\s*·\s*20\s*€\s*(në vit|годишно)/g, '').replace(/20\s*€\s*(në vit|годишно)/g, LOC === 'mk' ? 'важечко членство' : 'anëtarësim i vlefshëm');
    return out;
  }
  function shelfRaw(member) {
    var G = GROUPS[LOC];
    if (!member && r17()) {
      var K = R17[LOC], v = r17(), R10G = R10[LOC].g;
      var labels = {
        free: R10G.free,
        in: R10G.in,
        dia: LOC === 'mk' ? 'За дијаспората' : 'Për diasporën',
        pay: R10G.pay,
        soon: LOC === 'mk' ? 'Во подготовка' : 'Në përgatitje'
      };
      var diaSub = LOC === 'mk' ? 'Што користите денес · останатото сè уште не' : 'Çfarë përdorni sot · pjesa tjetër ende jo';
      var groupsHtml = ['free', 'in', 'dia', 'pay', 'soon'].map(function (g) {
        var inG = function (x) {
          if (g === 'free') return x.id === '06';
          if (g === 'dia') return x.id === 'dia';
          if (g === 'soon') return x.id === 'von';
          return x.g === g && x.id !== '06';
        };
        var note = g === 'pay' ? '<p class="v135-g17-note">' + esc(G.payNote) + '</p>' : '';
        return '<div class="v135-g17-group"><div class="v135-pick-tag-wrap"><h3 class="v135-shelf-g v135-pick-tag" id="v135-g-' + g + '">' + esc(labels[g]) + '</h3></div>' + note + '<ul class="v135-tiles v135-tiles-' + g + '">' + SVC.filter(inG).map(function (x) {
          var c = x[LOC], meta = Q17_SVC[x.id] || ['docs', 'cobalt'];
          var isSoon = x.id === 'von';
          var sub = x.id === '06'
            ? '<span class="v135-free-pill">' + esc(LOC === 'mk' ? 'Бесплатно, без најава' : 'Falas, pa hyrje') + '</span><small class="v135-g17-sub">' + esc(LOC === 'mk' ? 'Безбедносни упатства · бесплатно и без членство' : 'Udhëzimet e sigurisë · falas edhe pa anëtarësim') + '</small>'
            : x.id === 'dia'
              ? '<small class="v135-g17-sub">' + esc(diaSub) + '</small>'
              : isSoon
                ? '<small class="v135-soon-pill">' + esc(LOC === 'mk' ? 'Во подготовка' : 'Në përgatitje') + '</small>'
                : '';
          return '<li><a class="v135-pill-row v135-row17 v135-tone-' + meta[1] + (isSoon ? ' v135-tile-soon' : '') + '" href="' + svcHref(x, false) + '" data-v135-svc="' + x.id + '"><span class="v135-tile v135-circle-icon" aria-hidden="true">' + Q17[meta[0]] + '</span><span class="v135-g17-txt"><b>' + esc(c[0]) + '</b>' + sub + '</span><span class="v135-chev17" aria-hidden="true">›</span></a></li>';
        }).join('') + '</ul></div>';
      }).join('');
      return '<section class="v135-shelf v135-g17" aria-labelledby="h">' +
        '<header class="v135-hero-stage v135-g17-stage"><h2 id="v135-shelf-t">' + esc(G.title) + '</h2><p class="v135-sub">' + esc(K.sub) + '</p></header>' +
        '<div class="v135-picker-box v135-g17-picker">' + groupsHtml + '</div>' +
        cmpBlock() +
        r17CtaBlock(v) +
        '</section>';
    }
    var memberGroups = ['in', 'pay', 'dia', 'soon'];
    var diaLabel = LOC === 'mk' ? 'За дијаспората' : 'Për diasporën';
    var diaSubM = LOC === 'mk' ? 'Што користите денес · останатото сè уште не' : 'Çfarë përdorni sot · pjesa tjetër ende jo';
    var freeSubM = LOC === 'mk' ? 'Безбедносни упатства · бесплатно и без членство' : 'Udhëzime sigurie · falas edhe pa anëtarësim';
    return '<section class="v135-shelf" aria-labelledby="v135-shelf-t"><h2 id="v135-shelf-t">' + esc(G.title) + '</h2>' + (!member && (r6v() || r7v() || r8v() || r9v() || r10v()) ? cmpBlock() : '') +
      (member ? memberGroups : (!member && (r5v() || r6v() || r7v() || r8v() || r9v() || r10v()) ? ['free', 'in', 'pay', 'soon'] : ['in', 'pay', 'soon'])).map(function (g) {
        var R5G = !member && r10v() ? R10[LOC].g : !member && (r6v() || r7v() || r8v() || r9v()) ? R6[LOC].g : !member && r5v() ? R5[LOC].g : null;
        var inG = function (x) {
          if (member) {
            if (g === 'dia') return x.id === 'dia';
            if (g === 'soon') return x.id === 'von';
            return x.g === g;
          }
          return R5G ? (g === 'free' ? x.id === '06' : x.g === g && x.id !== '06') : x.g === g;
        };
        var heading = member ? (g === 'dia' ? diaLabel : G[g]) : (R5G ? R5G[g] : G[g]);
        return '<h3 class="v135-shelf-g" id="v135-g-' + g + (member ? '-m' : '') + '">' + esc(heading) + '</h3><ul class="v135-tiles v135-tiles-' + g + '">' + SVC.filter(inG).map(function (x) {
          var c = x[LOC];
          var small = x.id === '06'
            ? '<small>' + esc(member ? freeSubM : G.free06) + '</small>'
            : x.id === 'von'
              ? '<small>' + esc(LOC === 'mk' ? 'Во подготовка' : 'Në përgatitje') + '</small>'
              : x.id === 'dia'
                ? '<small>' + esc(member ? diaSubM : (LOC === 'mk' ? 'Што користите денес' : 'Çfarë përdorni sot')) + '</small>'
                : '';
          return '<li><a href="' + svcHref(x, member) + '" data-v135-svc="' + x.id + '"' + (x.m === 'help' && member ? ' data-urgent' : '') + '><span class="tile" data-icon="' + x.icon + '"></span><b>' + esc(c[0]) + '</b>' + small + '</a></li>';
        }).join('') + '</ul>';
      }).join('') + '</section>';
  }
  function summary() {
    var G = GROUPS[LOC], n = SVC.length;
    return '<p class="v135-summary"><a href="#guidance" data-v135-all><b>' + (LOC === 'mk' ? 'Погледнете ги сите ' + n + ' услуги' : 'Shiko të ' + n + ' shërbimet') + '</b> <span aria-hidden="true">→</span></a></p>';
  }
  function sheet(id, member) {
    if (!member && r11() && id === 'dia') return diaView();
    if (!member && r11() && id === 'von') return vonView();
    if (r17()) syncLoc(); /* R17m: gjuha e re para se të ndërtohet faqja */
    var x = svc(id), G = GROUPS[LOC]; if (!x) return '';
    var c = x[LOC];
    var diaTag = LOC === 'mk' ? 'Што користите денес' : 'Çfarë përdorni sot';
    var diaNote = LOC === 'mk' ? 'Денес: безбедносни упатства и Зелен картон во Скопје. Постапувањето во странство сè уште не е дел од членството.' : 'Sot: udhëzimet e sigurisë dhe Green Card në Shkup. Trajtimi i kërkesës jashtë vendit ende nuk është pjesë e anëtarësimit.';
    var tag = x.id === '06' ? G.free06 : x.id === 'dia' ? diaTag : x.g === 'in' ? G.tagIn : x.g === 'pay' ? G.tagPay : G.tagSoon;
    var freeTag = LOC === 'mk' ? 'Бесплатно, без најава' : 'Falas, pa hyrje';
    var h = '<p><a class="v135-back" href="' + (member ? '#aktiv' : '#' + (window.__v135from || 'entry')) + '" data-v135-back="' + x.id + '">' + esc(member ? T.back : r17() ? r17Back().label : G.back) + '</a></p>' +
      '<p><span class="tag">' + esc(tag) + '</span></p><h1 id="h" tabindex="-1" class="page">' + esc(c[0]) + '</h1>' + (!member && r17() && x.id === '01' ? '<p class="v135-safety17"><a href="' + HELP + '" data-urgent><span class="v135-free-pill">' + esc(freeTag) + '</span><span>' + esc(R11[LOC].help) + ' →</span></a></p>' : '') + '<p class="v135-sub">' + esc(c[1]) + '</p>';
    if (c[2]) h += '<figure class="card v135-office v135-example"><figcaption><span class="tag">' + esc(T.synth) + '</span></figcaption><blockquote>' + esc(c[2]) + '</blockquote></figure>';
    if (x.g === 'pay') h += '<p class="hint">' + esc(G.payNote) + '</p>';
    if (x.id === 'dia') h += '<p class="hint">' + esc(diaNote) + '</p>';
    else if (x.g === 'soon') h += '<p class="hint">' + esc(G.soonNote) + '</p>';
    if (!member) {
      var sale17 = r17() === 'S';
      h += '<div class="v135-actions"><a class="btn btn-pri" href="' + (sale17 ? 'member-join.html?loc=' + LOC + '&offer=synthetic' : 'member-135.html?' + PILOT + '#aktiv') + '" data-v135-cta>' + esc(sale17 ? R17[LOC].go : r17() === 'P' ? R17[LOC].pgo : T.cta) + '</a>' +
        (x.g === 'in' && x.m !== 'help' ? '' : x.m === 'help' ? '<a class="btn" href="' + HELP + '" data-urgent>' + esc(r17() ? R11[LOC].help : c[0]) + '</a>' : '') + '</div>';
    } else if (x.g === 'pay') {
      h += st.pay && st.pay[x.id] ? '<p class="note note-ok" role="status">' + esc(G.asked) + '</p>' : '<button class="btn" type="button" data-v135-pay="' + x.id + '">' + esc(G.ask) + '</button>';
    }
    return '<article class="v135" data-v135="s-' + x.id + '">' + h + '</article>';
  }

  /* ---------- Cikli i faqes së parë · faqja publike e shitjes, raundi 2 (GAZ135, 2026-12-09) ----------
     Mësimi i raundit 1 (pronari): pa çmim e pa «çfarë merrni» në titull; në sekondën e parë duket për çfarë aplikacioni bëhet fjalë;
     klienti e sheh vetë si ndihmon (show, jo tell). Vetëm prototip: ?shitje=A|B|C. Ballina e pilotit me ftesa nuk ndryshon. */
  var SALE = {
    sq: {
      price: 'Anëtarësia: 20 € në vit · pa periudhë pritjeje', cta: 'Anëtarësohu',
      fine: 'Zyra: hënë–premte, 08:00–16:00. Nuk është ndihmë në rrugë. Pa garanci dëmshpërblimi.', synth: 'Shembull sintetik',
      A: { h1: 'Aksident me makinë? Aplikacioni ju çon hap pas hapi deri te oferta.',
        steps: [['sos', 'Në vendin e aksidentit', 'Çfarë të bëni dhe çfarë të fotografoni'], ['folder', 'Dokumentet', 'Dosja ju tregon çfarë keni dhe çfarë mungon'], ['car', 'Oferta e siguruesit', 'Zyra në Shkup e shikon dhe ju thotë çfarë mungon']] },
      B: { h1: 'Aksident me makinë? Ja si ju ndihmon aplikacioni.', pick: 'Zgjidhni situatën tuaj',
        choose: [['sos', 'Sapo pata aksident', 'Udhëzimet e sigurisë, tani', 'help'], ['car', 'Më erdhi oferta e siguruesit', 'Shikoni si e kontrollon zyra · 30 sekonda', '#demo'], ['folder', 'Nuk di çfarë dokumentesh duhen', 'Lista për rastin tuaj', '#s-02']],
        after: 'Që ta keni gati kur t\'ju duhet, anëtarësohuni para aksidentit.' },
      C: { h1: 'Aplikacioni për aksidentin me makinë, me zyrë në Shkup.', sub: 'Kështu duket pas një aksidenti:',
        app: { office: 'Zyra është e hapur · deri në 16:00', go: ['Pata aksident', 'Më erdhi oferta', 'Dosja dhe dokumentet'], msgMeta: 'Zyra në Shkup · e hënë, 10:40', msg: '«Në ofertë mungon xhami i fenerit (fotoja 3).»' } }
    },
    mk: {
      price: 'Членство: 20 € годишно · без период на чекање', cta: 'Зачленете се',
      fine: 'Канцеларија: понеделник–петок, 08:00–16:00. Не е помош на пат. Без гаранција за обештетување.', synth: 'Синтетички пример',
      A: { h1: 'Сообраќајна незгода? Апликацијата ве води чекор по чекор до понудата.',
        steps: [['sos', 'На местото на незгодата', 'Што да направите и што да фотографирате'], ['folder', 'Документите', 'Предметот ви покажува што имате и што недостасува'], ['car', 'Понудата од осигурителот', 'Канцеларијата во Скопје ја прегледува и ви кажува што недостасува']] },
      B: { h1: 'Сообраќајна незгода? Еве како ви помага апликацијата.', pick: 'Изберете ја вашата ситуација',
        choose: [['sos', 'Штотуку имав незгода', 'Безбедносни упатства, веднаш', 'help'], ['car', 'Ми стигна понуда од осигурителот', 'Погледнете како ја проверува канцеларијата · 30 секунди', '#demo'], ['folder', 'Не знам кои документи се потребни', 'Листа за вашиот случај', '#s-02']],
        after: 'За да ви биде подготвено кога ќе ви треба, зачленете се пред незгодата.' },
      C: { h1: 'Апликација за сообраќајна незгода, со канцеларија во Скопје.', sub: 'Вака изгледа по незгода:',
        app: { office: 'Канцеларијата е отворена · до 16:00', go: ['Имав незгода', 'Ми стигна понуда', 'Предмет и документи'], msgMeta: 'Канцеларијата во Скопје · понеделник, 10:40', msg: '„Во понудата недостасува стаклото на фарот (фото 3).“' } }
    }
  };
  function saleHero(v) {
    var S = SALE[LOC], V = S[v], join = 'member-join.html?loc=' + LOC + '&offer=synthetic', ic = function (n) { return '<span class="tile" data-icon="' + n + '" aria-hidden="true"></span>'; };
    var act = '<div class="v135-actions"><a class="btn btn-pri" href="' + join + '" data-v135-cta>' + esc(S.cta) + '</a></div><p class="v135-price">' + esc(S.price) + '</p><p class="v135-fine">' + esc(S.fine) + '</p>';
    var mid;
    if (v === 'A') mid = '<ol class="v135-road">' + V.steps.map(function (x) { return '<li>' + ic(x[0]) + '<span><b>' + esc(x[1]) + '</b><small>' + esc(x[2]) + '</small></span></li>'; }).join('') + '</ol>' + act;
    else if (v === 'B') mid = '<ul class="v135-choose" aria-label="' + esc(V.pick) + '">' + V.choose.map(function (x) {
        var href = x[3] === 'help' ? HELP : x[3]; return '<li><a href="' + href + '"' + (x[3] === '#demo' ? ' data-v135-demo' : '') + '>' + ic(x[0]) + '<span><b>' + esc(x[1]) + '</b><small>' + esc(x[2]) + '</small></span></a></li>'; }).join('') + '</ul>' + act.replace('<p class="v135-price">', '<p class="v135-price">' + esc(V.after) + ' ');
    else mid = '<p class="v135-sub">' + esc(V.sub) + '</p><figure class="v135-phone" aria-label="' + esc(S.synth) + '"><figcaption><span class="tag">' + esc(S.synth) + '</span></figcaption>' +
        '<p class="v135-office-state"><span class="v135-dot open" aria-hidden="true"></span>' + esc(V.app.office) + '</p><ul>' + V.app.go.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('') + '</ul>' +
        '<div class="v135-msg"><small>' + esc(V.app.msgMeta) + '</small><p>' + esc(V.app.msg) + '</p></div></figure>' + act;
    return '<header class="public-intro pilot-value-hero v135" data-v135="entry" data-v135-sale="' + v + '">' + urgent() +
      '<h1 id="h" tabindex="-1" class="display">' + esc(V.h1) + '</h1>' + mid + summary() + '</header>';
  }
  /* ---------- Raundi 3 · ballina e pilotit me ftesa, baza B2 (GAZ135, 2026-12-09) ----------
     Pronari: B2 bazë; lart mesazhi i anëtarësimit + «Aktivizo ftesën»; feneri vetëm pas prekjes «Shiko një konsultë»; kartat pas demonstrimit;
     pa çmim, pa «pa periudhë pritjeje», pa «13 shërbime». Vetëm prototip: ?r3=A|B|C (ndryshon vetëm titulli). */
  var R3 = {
    sq: {
      urgent: 'Aksident tani? Udhëzime pa hyrje →',
      A: 'Anëtarësohuni para se t\'ju duhet ndihma.',
      B: 'Anëtarësohuni para aksidentit. Kur të vijë oferta e siguruesit, nuk e shqyrtoni vetëm.',
      C: 'Na njihni sot, që zyra në Shkup t\'ju njohë kur t\'ju duhet.',
      offer: 'Kur të vijë oferta e siguruesit, nuk e shqyrtoni vetëm. ',
      sub: 'Mund t\'i kërkoni zyrës në Shkup një konsultë: çfarë përputhet me dokumentet, çfarë mungon dhe cili është hapi i radhës.',
      cta: 'Aktivizo ftesën', ctaNote: 'Pa pagesë të re për të ftuarit.', when: 'Kur t\'ju duhet',
      cards: [['car', 'Më erdhi oferta e siguruesit', 'Krahasojeni me dokumentet dhe kërkoni konsultë', '#s-04'], ['folder', 'Nuk di çfarë dokumentesh duhen', 'Lista për rastin tuaj', '#s-02'], ['card', 'Pala tjetër ka targa të huaja', 'Çfarë të mblidhni', '#s-gc']],
      fine: 'Zyra: hënë–premte, 08:00–16:00. Nuk është ndihmë në rrugë. Ekspertiza dhe ndërmjetësimi: veç, me kosto dhe autorizim. Pa garanci dëmshpërblimi.',
      incl: 'Shiko çfarë përfshihet',
      demo1: ['Oferta krahasohet me fotot', 'Parakolpi ✓ · lyerja ✓. Shënimi: «Në ofertë nuk figuron feneri që shihet në foton 3. Para se të përgjigjeni, kërkoni sqarim për këtë zë.»']
    },
    mk: {
      urgent: 'Незгода сега? Упатства без најава →',
      A: 'Зачленете се пред да ви затреба помош.',
      B: 'Зачленете се пред незгодата. Кога ќе стигне понудата од осигурителот, не ја разгледувате сами.',
      C: 'Запознајте нè денес, за канцеларијата во Скопје да ве познава кога ќе ви треба.',
      offer: 'Кога ќе стигне понудата од осигурителот, не ја разгледувате сами. ',
      sub: 'Може да побарате консултација од канцеларијата во Скопје: што се совпаѓа со документите, што недостасува и кој е следниот чекор.',
      cta: 'Активирајте ја поканата', ctaNote: 'Без ново плаќање за поканетите.', when: 'Кога ќе ви треба',
      cards: [['car', 'Ми стигна понуда од осигурителот', 'Споредете ја со документите и побарајте консултација', '#s-04'], ['folder', 'Не знам кои документи се потребни', 'Листа за вашиот случај', '#s-02'], ['card', 'Другата страна има странски таблички', 'Што да соберете', '#s-gc']],
      fine: 'Канцеларија: понеделник–петок, 08:00–16:00. Не е помош на пат. Вештачење и посредување: посебно, со трошок и овластување. Без гаранција за обештетување.',
      incl: 'Погледнете што е вклучено',
      demo1: ['Понудата се споредува со фотографиите', 'Браник ✓ · лакирање ✓. Белешка: „Во понудата не фигурира фарот што се гледа на фотографија 3. Пред да одговорите, побарајте појаснување за оваа ставка.“']
    }
  };
  function r3v() { var v = new URLSearchParams(location.search).get('r3'); return v && R3.sq[v] && v.length === 1 ? v : null; }
  function r3Hero(v) {
    var X = R3[LOC], ic = function (n) { return '<span class="tile" data-icon="' + n + '" aria-hidden="true"></span>'; };
    return '<header class="public-intro pilot-value-hero v135" data-v135="entry" data-v135-r3="' + v + '">' +
      '<a class="v135-urgent" href="' + HELP + '" data-urgent>' + esc(X.urgent) + '</a>' +
      '<h1 id="h" tabindex="-1" class="display">' + esc(X[v]) + '</h1><p class="v135-sub">' + esc((v === 'B' ? '' : X.offer) + X.sub) + '</p>' +
      '<div class="v135-actions"><a class="btn btn-pri" href="member-135.html?' + PILOT + '#aktiv" data-v135-cta>' + esc(X.cta) + '</a></div><p class="v135-price">' + esc(X.ctaNote) + '</p>' +
      '<div class="v135-actions"><a class="btn" href="#demo" data-v135-demo>' + esc(T.demo) + '</a></div>' +
      '<h2 class="v135-pick">' + esc(X.when) + '</h2><ul class="v135-choose">' + X.cards.map(function (c) { return '<li><a href="' + c[3] + '">' + ic(c[0]) + '<span><b>' + esc(c[1]) + '</b><small>' + esc(c[2]) + '</small></span></a></li>'; }).join('') + '</ul>' +
      '<p class="v135-fine">' + esc(X.fine) + '</p><p class="v135-summary"><a href="#guidance" data-v135-all><b>' + esc(X.incl) + '</b> <span aria-hidden="true">→</span></a></p></header>';
  }
  /* ---------- Raundi 4 · faqja publike: një derë për dëmet dhe të drejtat (GAZ135, 2026-12-09) ----------
     Propozimi i ngjitur nga pronari: aksidenti me veturë është vetëm një nga hyrjet; 4 hyrje sipas nevojës; feneri brenda dëmit material;
     Green Card aty ku çështja është ndërkufitare. Vetëm prototip: ?r4=A|B|C (ndryshon vetëm titulli). */
  var R4 = {
    sq: {
      A: 'Dëmi ju shqetëson mjaft. S\'keni pse ta zgjidhni vetëm.',
      B: 'Një vend i vetëm për dëmet dhe të drejtat tuaja.',
      C: 'Dëmet dhe të drejtat tuaja, në një vend, me ekipin në Shkup.',
      sub: 'Me anëtarësimin Interdomestik keni një vend ku të drejtoheni për të kuptuar të drejtat tuaja, për të përgatitur kërkesën dhe për të kërkuar ndihmë nga ekipi ynë.',
      price: '20 € në vit', cta: 'Anëtarësohu', incl: 'Shiko çfarë përfshihet', need: 'Çfarë ju duhet?', open: 'Hap', synth: 'Shembull sintetik',
      doors: [
        ['other', 'Dua të di çfarë më takon', 'Kontroll paraprak i bazës juridike, udhëzime, afate dhe dokumente.', '#s-01'],
        ['injury', 'Kam pësuar një lëndim', 'Orientim për dokumentet mjekësore dhe kriteret e vlerësimit, pa diagnozë dhe pa premtim për shumë.', '#s-03'],
        ['car', 'Kam një dëm material', 'Orientim sipas llojit të dëmit; për automjetin, edhe kontroll orientues i vlerësimit.', '#s-04', '«Në ofertë nuk figuron feneri që shihet në foton 3. Para se të përgjigjeni, kërkoni sqarim për këtë zë.»', ['Pala tjetër ka targa të huaja? Green Card', '#s-gc']],
        ['court', 'Rasti im nuk po ecën', 'Kur ka kuptim një ekspertizë, shqyrtimi para gjyqit apo kalimi te avokati. Anëtarët kanë çmim anëtari; disa hapa kërkojnë marrëveshje ose autorizim më vete.', '#s-07']
      ],
      fine: 'Zyra: hënë–premte, 08:00–16:00. Nuk është ndihmë në rrugë. Pa garanci dëmshpërblimi.'
    },
    mk: {
      A: 'Штетата доволно ве загрижува. Не мора сами да ја решавате.',
      B: 'Едно место за вашите штети и права.',
      C: 'Вашите штети и права, на едно место, со тимот во Скопје.',
      sub: 'Со членството во Interdomestik имате место каде да се обратите за да ги разберете вашите права, да го подготвите барањето и да побарате помош од нашиот тим.',
      price: '20 € годишно', cta: 'Зачленете се', incl: 'Погледнете што е вклучено', need: 'Што ви треба?', open: 'Отвори', synth: 'Синтетички пример',
      doors: [
        ['other', 'Сакам да знам што ми следува', 'Прелиминарна проверка на правната основа, упатства, рокови и документи.', '#s-01'],
        ['injury', 'Имам повреда', 'Ориентација за медицинските документи и критериумите за проценка, без дијагноза и без ветување за износ.', '#s-03'],
        ['car', 'Имам материјална штета', 'Ориентација според видот на штетата; за возилото, и ориентациона проверка на проценката.', '#s-04', '„Во понудата не фигурира фарот што се гледа на фотографија 3. Пред да одговорите, побарајте појаснување за оваа ставка.“', ['Другата страна има странски таблички? Зелен картон', '#s-gc']],
        ['court', 'Мојот случај не напредува', 'Кога има смисла вештачење, разгледување пред суд или премин кај адвокат. Членовите имаат членска цена; некои чекори бараат посебен договор или овластување.', '#s-07']
      ],
      fine: 'Канцеларија: понеделник–петок, 08:00–16:00. Не е помош на пат. Без гаранција за обештетување.'
    }
  };
  function r4v() { var v = new URLSearchParams(location.search).get('r4'); return v && v.length === 1 && R4.sq[v] ? v : null; }
  function r4Hero(v) {
    var X = R4[LOC], join = 'member-join.html?loc=' + LOC + '&offer=synthetic', ic = function (n) { return '<span class="tile" data-icon="' + n + '" aria-hidden="true"></span>'; };
    return '<header class="public-intro pilot-value-hero v135" data-v135="entry" data-v135-r4="' + v + '">' + urgent() +
      '<h1 id="h" tabindex="-1" class="display">' + esc(X[v]) + '</h1><p class="v135-sub">' + esc(X.sub) + '</p>' +
      '<div class="v135-buy"><p class="v135-price"><b>' + esc(X.price) + '</b></p><a class="btn btn-pri" href="' + join + '" data-v135-cta>' + esc(X.cta) + '</a></div>' +
      '<p class="v135-summary"><a href="#guidance" data-v135-all><b>' + esc(X.incl) + '</b> <span aria-hidden="true">→</span></a></p>' +
      '<h2 class="v135-pick">' + esc(X.need) + '</h2><div class="v135-doors">' + X.doors.map(function (d) {
        return '<details><summary>' + ic(d[0]) + '<b>' + esc(d[1]) + '</b></summary><div><p>' + esc(d[2]) + '</p>' +
          (d[4] ? '<figure class="card v135-office v135-example"><figcaption><span class="tag">' + esc(X.synth) + '</span></figcaption><blockquote>' + esc(d[4]) + '</blockquote></figure>' : '') +
          '<p class="v135-door-links"><a href="' + d[3] + '">' + esc(X.open) + ' →</a>' + (d[5] ? '<a href="' + d[5][1] + '">' + esc(d[5][0]) + ' →</a>' : '') + '</p></div></details>';
      }).join('') + '</div><p class="v135-fine">' + esc(X.fine) + '</p></header>';
  }
  /* ---------- Raundi 5 · faqja publike e shitjes mbi B4 (GAZ135, 2026-12-09) ----------
     Mësimi i r4 (SRS v0.9 §10.4, §22): vlera para çmimit (tri përfitime pa hapur karta); hyrjet sipas katalogut S01–S10; S08 pranë çmimit;
     pa dëme në pronë. Vetëm prova e ekranit të shitjes, jo shitje aktive në pilot. ?r5=A|B|C: ndryshon vetëm vendi i çmimit/butonit. */
  var R5 = {
    sq: {
      h1: 'Një vend i vetëm për dëmet dhe të drejtat tuaja.', lead: 'Me anëtarësimin Interdomestik:',
      gets: ['Kuptoni të drejtat tuaja', 'Përgatitni kërkesën', 'Merrni orientim për dëmin ose lëndimin'],
      price: '20 € në vit', cta: 'Anëtarësohu', perks: 'Përfitimet dhe zbritjet e anëtarit', incl: 'Shiko çfarë përfshihet', need: 'Çfarë ju duhet?', synth: 'Shembull sintetik',
      doors: [
        ['other', 'Dua të di çfarë më takon', 'Kontroll paraprak i bazës juridike, procedura, afatet dhe dokumentet. Nuk është vendim juridik përfundimtar.', [['Baza e kërkesës', '#s-01'], ['Procedura dhe afatet', '#s-02']]],
        ['injury', 'Kam pësuar një lëndim', 'Kategorizim i lëndimeve dhe orientim për koeficientin e invaliditetit, me pëlqimin tuaj dhe shqyrtim profesional. Pa diagnozë dhe pa përcaktim automatik.', [['Dokumentet e lëndimit', '#s-03'], ['Invaliditeti', '#s-05']]],
        ['car', 'Kontrollo vlerësimin e dëmit në automjet', 'Krahasoni ofertën e siguruesit me fotot dhe dokumentet tuaja.', [['Konsultë për ofertën', '#s-04'], ['Pala tjetër ka targa të huaja? Green Card, rrugë më vete', '#s-gc']], '«Në ofertë nuk figuron feneri që shihet në foton 3. Para se të përgjigjeni, kërkoni sqarim për këtë zë.»'],
        ['court', 'Rasti im nuk po ecën', 'Hapa të mundshëm: ekspertizë, shqyrtim i kalimit në gjykatë, kalim te avokati. Nuk përfshihen automatikisht në çmim; secili ka kushte dhe autorizim më vete.', [['Ekspertizë', '#s-07'], ['Avokat dhe gjykatë', '#s-09']]]
      ],
      fine: 'Zyra: hënë–premte, 08:00–16:00. Nuk është ndihmë në rrugë. Pa garanci dëmshpërblimi.',
      g: { free: 'Udhëzim falas edhe pa anëtarësim', in: 'Asistenca e anëtarit', pay: 'Hapa profesionalë, me kushte dhe autorizim më vete', soon: 'Shërbime më vete, jo pjesë e dhjetë shërbimeve' }
    },
    mk: {
      h1: 'Едно место за вашите штети и права.', lead: 'Со членството во Interdomestik:',
      gets: ['Ги разбирате вашите права', 'Го подготвувате барањето', 'Добивате ориентација за штетата или повредата'],
      price: '20 € годишно', cta: 'Зачленете се', perks: 'Придобивки и попусти за членови', incl: 'Погледнете што е вклучено', need: 'Што ви треба?', synth: 'Синтетички пример',
      doors: [
        ['other', 'Сакам да знам што ми следува', 'Прелиминарна проверка на правната основа, постапката, роковите и документите. Не е конечна правна одлука.', [['Основа на барањето', '#s-01'], ['Постапка и рокови', '#s-02']]],
        ['injury', 'Имам повреда', 'Категоризација на повредите и ориентација за коефициентот на инвалидитет, со ваша согласност и стручен преглед. Без дијагноза и без автоматско утврдување.', [['Документи за повреда', '#s-03'], ['Инвалидитет', '#s-05']]],
        ['car', 'Проверете ја проценката на штетата на возилото', 'Споредете ја понудата од осигурителот со вашите фотографии и документи.', [['Консултација за понудата', '#s-04'], ['Другата страна има странски таблички? Зелен картон, посебен пат', '#s-gc']], '„Во понудата не фигурира фарот што се гледа на фотографија 3. Пред да одговорите, побарајте појаснување за оваа ставка.“'],
        ['court', 'Мојот случај не напредува', 'Можни чекори: вештачење, разгледување на премин во суд, премин кај адвокат. Не се вклучени автоматски во цената; секој има посебни услови и овластување.', [['Вештачење', '#s-07'], ['Адвокат и суд', '#s-09']]]
      ],
      fine: 'Канцеларија: понеделник–петок, 08:00–16:00. Не е помош на пат. Без гаранција за обештетување.',
      g: { free: 'Бесплатни упатства, и без членство', in: 'Асистенција за членови', pay: 'Професионални чекори, со посебни услови и овластување', soon: 'Посебни услуги, не се дел од десетте услуги' }
    }
  };
  function r5v() { var v = new URLSearchParams(location.search).get('r5'); return v && v.length === 1 && 'ABC'.indexOf(v) >= 0 ? v : null; }
  function r5Hero(v) {
    var X = R5[LOC], join = 'member-join.html?loc=' + LOC + '&offer=synthetic', ic = function (n) { return '<span class="tile" data-icon="' + n + '" aria-hidden="true"></span>'; };
    var gets = '<p class="v135-sub">' + esc(X.lead) + '</p><ul class="v135-gets">' + X.gets.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('') + '</ul>';
    var perks = '<p class="v135-perks"><a href="#guidance" data-v135-all>' + esc(X.perks) + ' →</a></p>';
    var buy = '<div class="v135-buy"><p class="v135-price"><b>' + esc(X.price) + '</b></p><a class="btn btn-pri" href="' + join + '" data-v135-cta>' + esc(X.cta) + '</a></div>' + perks;
    var incl = '<p class="v135-summary"><a href="#guidance" data-v135-all><b>' + esc(X.incl) + '</b> <span aria-hidden="true">→</span></a></p>';
    var inclPri = '<div class="v135-actions"><a class="btn btn-pri" href="#guidance" data-v135-all>' + esc(X.incl) + '</a></div>' +
      '<p class="v135-buyline"><b>' + esc(X.price) + '</b> · <a href="' + join + '" data-v135-cta>' + esc(X.cta) + ' →</a></p>' + perks;
    var doors = '<h2 class="v135-pick">' + esc(X.need) + '</h2><div class="v135-doors">' + X.doors.map(function (d) {
      return '<details><summary>' + ic(d[0]) + '<b>' + esc(d[1]) + '</b></summary><div><p>' + esc(d[2]) + '</p>' +
        (d[4] ? '<figure class="card v135-office v135-example"><figcaption><span class="tag">' + esc(X.synth) + '</span></figcaption><blockquote>' + esc(d[4]) + '</blockquote></figure>' : '') +
        '<p class="v135-door-links">' + d[3].map(function (l) { return '<a href="' + l[1] + '">' + esc(l[0]) + ' →</a>'; }).join('') + '</p></div></details>';
    }).join('') + '</div>';
    var body = v === 'A' ? buy + incl + doors : v === 'B' ? incl + doors + buy : inclPri + doors;
    return '<header class="public-intro pilot-value-hero v135" data-v135="entry" data-v135-r5="' + v + '">' + urgent() +
      '<h1 id="h" tabindex="-1" class="display">' + esc(X.h1) + '</h1>' + gets + body + '<p class="v135-fine">' + esc(X.fine) + '</p></header>';
  }
  /* ---------- Raundi 6 · ekrani i shitjes, A5 i shkurtuar (GAZ135, 2026-12-09) ----------
     Shënimi i r5: pamja e parë = koka, urgjentja + 112, titulli, një fjali vlere, 20 € + Anëtarësohu, «Shiko çfarë përfshihet»;
     3 pyetje të mbyllura poshtë; dallimi anëtarësim · sigurim · marrëveshje më vete; kushtet kryesore para pagesës.
     ?r6=A|B|C: ndryshon vetëm si/ku dalin kushtet kryesore. Vetëm prova e ekranit të shitjes, jo shitje aktive në pilot. */
  var R6 = {
    sq: {
      urgent: 'Aksident tani? Udhëzime falas →', h1: 'Një vend i vetëm për dëmet dhe të drejtat tuaja.',
      sub: 'Ndihmë për të drejtat tuaja, dokumentet e kërkesës dhe vlerësimin e dëmit. Kur s\'dini si të vazhdoni, mund të kërkoni konsultë nga ekipi ynë.',
      price: '20 € në vit', cta: 'Anëtarësohu', incl: 'Shiko çfarë përfshihet', synth: 'Shembull sintetik', open: 'Hap',
      termsT: 'Kushtet kryesore', terms: 'Anëtarësim vjetor, jo sigurim. Zyra: hënë–premte, 08:00–16:00. Ekspertiza, ndërmjetësimi dhe avokati: me marrëveshje më vete. Pa garanci dëmshpërblimi.',
      qs: [
        ['other', 'Dua të di çfarë më takon', 'Kontroll paraprak i bazës juridike, afateve dhe dokumenteve. Jo vendim juridik përfundimtar.', '«Pala tjetër e pranoi fajin në procesverbal: kjo e mbështet kërkesën.»', [['Hap', '#s-01']]],
        ['injury', 'Kam pësuar një lëndim', 'Orientim për dokumentet mjekësore dhe kriteret e vlerësimit, me pëlqimin tuaj. Pa diagnozë.', '«Mungon fatura e fizioterapisë.»', [['Hap', '#s-03']]],
        ['car', 'Kontrollo vlerësimin e dëmit në automjet', 'Krahasoni ofertën e siguruesit me fotot tuaja.', '«Në ofertë nuk figuron feneri që shihet në foton 3. Para se të përgjigjeni, kërkoni sqarim për këtë zë.»', [['Hap', '#s-04'], ['Pala tjetër ka targa të huaja? Green Card, rrugë më vete', '#s-gc']]]
      ],
      g: { free: 'Udhëzim falas edhe pa anëtarësim', in: 'Në anëtarësim · 20 € në vit', pay: 'Me marrëveshje më vete · zbritje për anëtarët', soon: 'Shërbime më vete, jo pjesë e dhjetë shërbimeve' },
      cmpT: 'Anëtarësim, sigurim apo marrëveshje më vete?',
      cmp: [['Sigurimi', 'Siguruesi vendos dhe paguan dëmin sipas policës.'], ['Anëtarësimi · 20 € në vit', 'Ju ndihmon të kuptoni të drejtat, të përgatitni kërkesën dhe të kontrolloni vlerësimin. Nuk e paguan dëmin.'], ['Me marrëveshje më vete', 'Ekspertizë, ndërmjetësim, avokat: kostoja sqarohet dhe nënshkruhet autorizimi para se të nisë.']]
    },
    mk: {
      urgent: 'Незгода сега? Бесплатни упатства →', h1: 'Едно место за вашите штети и права.',
      sub: 'Помош за вашите права, документите за барањето и проценката на штетата. Кога не знаете како да продолжите, може да побарате консултација од нашиот тим.',
      price: '20 € годишно', cta: 'Зачленете се', incl: 'Погледнете што е вклучено', synth: 'Синтетички пример', open: 'Отвори',
      termsT: 'Главни услови', terms: 'Годишно членство, не осигурување. Канцеларија: понеделник–петок, 08:00–16:00. Вештачење, посредување и адвокат: со посебен договор. Без гаранција за обештетување.',
      qs: [
        ['other', 'Сакам да знам што ми следува', 'Прелиминарна проверка на правната основа, роковите и документите. Не е конечна правна одлука.', '„Другата страна ја призна вината во извештајот: тоа го поддржува барањето.“', [['Отвори', '#s-01']]],
        ['injury', 'Имам повреда', 'Ориентација за медицинските документи и критериумите за проценка, со ваша согласност. Без дијагноза.', '„Недостасува фактурата за физиотерапија.“', [['Отвори', '#s-03']]],
        ['car', 'Проверете ја проценката на штетата на возилото', 'Споредете ја понудата од осигурителот со вашите фотографии.', '„Во понудата не фигурира фарот што се гледа на фотографија 3. Пред да одговорите, побарајте појаснување за оваа ставка.“', [['Отвори', '#s-04'], ['Другата страна има странски таблички? Зелен картон, посебен пат', '#s-gc']]]
      ],
      g: { free: 'Бесплатни упатства, и без членство', in: 'Во членството · 20 € годишно', pay: 'Со посебен договор · попуст за членови', soon: 'Посебни услуги, не се дел од десетте услуги' },
      cmpT: 'Членство, осигурување или посебен договор?',
      cmp: [['Осигурување', 'Осигурителот одлучува и ја плаќа штетата според полисата.'], ['Членство · 20 € годишно', 'Ви помага да ги разберете правата, да го подготвите барањето и да ја проверите проценката. Не ја плаќа штетата.'], ['Со посебен договор', 'Вештачење, посредување, адвокат: трошокот се објаснува и се потпишува овластување пред да почне.']]
    }
  };
  function r6v() { var v = new URLSearchParams(location.search).get('r6'); return v && v.length === 1 && 'ABC'.indexOf(v) >= 0 ? v : null; }
  function r6Hero(v) {
    var X = R6[LOC], join = 'member-join.html?loc=' + LOC + '&offer=synthetic', ic = function (n) { return '<span class="tile" data-icon="' + n + '" aria-hidden="true"></span>'; };
    document.documentElement.setAttribute('data-v135-r6', v);
    var termsLine = '<p class="v135-fine v135-terms"><b>' + esc(X.termsT) + ':</b> ' + esc(X.terms) + '</p>';
    var termsBox = '<details class="v135-termsbox"><summary>' + esc(X.termsT) + '</summary><p>' + esc(X.terms) + '</p></details>';
    var buy = '<div class="v135-buy"><p class="v135-price"><b>' + esc(X.price) + '</b></p><a class="btn btn-pri" href="' + join + '" data-v135-cta>' + esc(X.cta) + '</a></div>';
    var incl = '<p class="v135-summary"><a href="#guidance" data-v135-all><b>' + esc(X.incl) + '</b> <span aria-hidden="true">→</span></a></p>';
    var qs = '<div class="v135-doors v135-qs">' + X.qs.map(function (d) {
      return '<details><summary>' + ic(d[0]) + '<b>' + esc(d[1]) + '</b></summary><div><p>' + esc(d[2]) + '</p><figure class="card v135-office v135-example"><figcaption><span class="tag">' + esc(X.synth) + '</span></figcaption><blockquote>' + esc(d[3]) + '</blockquote></figure>' +
        '<p class="v135-door-links">' + d[4].map(function (l) { return '<a href="' + l[1] + '">' + esc(l[0]) + ' →</a>'; }).join('') + '</p></div></details>';
    }).join('') + '</div>';
    var body = v === 'A' ? buy + termsLine + incl : v === 'B' ? termsLine + buy + incl : buy + termsBox + incl;
    return '<header class="public-intro pilot-value-hero v135" data-v135="entry" data-v135-r6="' + v + '">' +
      '<p class="v135-urgent v135-urgent2"><a href="' + HELP + '" data-urgent>' + esc(X.urgent) + '</a><span aria-hidden="true">·</span><a href="tel:112" class="v135-112">112</a></p>' +
      '<h1 id="h" tabindex="-1" class="display">' + esc(X.h1) + '</h1><p class="v135-sub">' + esc(X.sub) + '</p>' + body + qs + '</header>';
  }
  function cmpBlock() {
    var X = R6[LOC];
    if (r17()) {
      var lead = LOC === 'mk'
        ? '<b>Осигурување</b>: осигурителот одлучува и ја плаќа штетата според полисата. Членството ви помага со правата и документите — <b>не ја плаќа штетата.</b>'
        : '<b>Sigurimi</b>: siguruesi vendos dhe paguan dëmin sipas policës. Anëtarësimi ju ndihmon me të drejtat dhe dokumentet — <b>nuk e paguan dëmin.</b>';
      var sum = esc(X.cmpT) + ' · ' + esc(X.termsT);
      return '<section class="card v135-cmp" aria-labelledby="v135-cmp-h"><h2 id="v135-cmp-h">' + esc(R17[LOC].calm) + '</h2><p class="v135-cmp-lead">' + lead + '</p>' +
        '<details class="v135-cmp-det"><summary><span>' + sum + '</span><span class="v135-cmp-chev" aria-hidden="true">▾</span></summary>' +
        '<div class="v135-cmp-body"><dl>' + X.cmp.map(function (c) { return '<div><dt>' + esc(c[0]) + '</dt><dd>' + esc(c[1]) + '</dd></div>'; }).join('') + '</dl>' +
        '<p class="v135-terms"><b>' + esc(X.termsT) + ':</b> ' + esc(X.terms) + '</p></div></details></section>';
    }
    return '<section class="card v135-cmp"><h2>' + esc(X.cmpT) + '</h2><dl>' + X.cmp.map(function (c) { return '<div><dt>' + esc(c[0]) + '</dt><dd>' + esc(c[1]) + '</dd></div>'; }).join('') + '</dl>' + (r9v() || r10v() ? '<p class="v135-terms"><b>' + esc(X.termsT) + ':</b> ' + esc(X.terms) + '</p>' : '') + '</section>';
  }
  /* ---------- Raundi 7 · faqja e plotë sipas shënimit të ngjitur nga pronari (GAZ135, 2026-12-09) ----------
     ?r7=S: prova e ekranit të shitjes (20 € · Anëtarësohu). ?r7=P: pilot, vetëm blloku i shitjes zëvendësohet me «Aktivizo ftesën · pa pagesë të re». */
  var R7 = {
    sq: {
      urgent: 'Aksident tani? Udhëzime sigurie falas, pa hyrje →', sos: '112 · Emergjencë', h1: 'Një vend i vetëm për dëmet dhe të drejtat tuaja.',
      sub: 'Me anëtarësimin Interdomestik keni ku të drejtoheni kur nuk dini si ta nisni një kërkesë për dëm ose si të vazhdoni me të. Kur hapi i radhës nuk është i qartë, mund të kërkoni konsultë nga ekipi ynë.',
      synth: 'Shembull sintetik', open: 'Hap',
      qs: [
        ['A kam të drejtë të kërkoj dëmshpërblim?', 'Një përgjigje orientuese dhe një listë me dokumentet e hapat që ju duhen.', 'list', ['Procesverbali europian ose raporti i policisë', 'Polica dhe leja e qarkullimit', 'Fotot e vendit dhe të dëmeve', 'Të dhënat e palës tjetër'], 'Përgjigjja orientuese nuk është vendim juridik përfundimtar.', [['Hap', '#s-01']]],
        ['A mungon ndonjë dëmtim në vlerësimin e siguruesit?', 'Një krahasim mes vlerësimit të dëmit në veturë dhe asaj që tregojnë fotot e dokumentet.', 'ex', '«Në ofertë nuk figuron feneri që shihet në foton 3. Para se të përgjigjeni, kërkoni sqarim për këtë zë.»', 'Kontroll orientues. Vendimi për ofertën është i juaji.', [['Hap', '#s-04'], ['Pala tjetër ka targa të huaja? Green Card, rrugë më vete', '#s-gc']]],
        ['Kam pësuar lëndim. Çfarë më duhet?', 'Udhëzime për raportet mjekësore që ju duhen dhe çfarë shqyrton profesionisti.', 'ex', '«Raporti i urgjencës e vërteton lëndimin dhe datën. Mungon raporti i kontrollit pasues: kërkojeni te mjeku juaj.»', 'Pa diagnozë. Dokumentet mjekësore i sheh profesionisti vetëm me pëlqimin tuaj.', [['Hap', '#s-03']]]
      ],
      price: '20 € në vit', cta: 'Anëtarësohu', tag: 'Anëtarësim para se t\'ju duhet ndihma.', pcta: 'Aktivizo ftesën', pnote: 'Pa pagesë të re.',
      incl: 'Shiko çfarë përfshihet', perks: 'Përfitimet dhe zbritjet',
      moreQ: 'Po nëse çështja ime kërkon më shumë?', more: 'Ekspertiza, ndërmjetësimi dhe përfaqësimi juridik janë hapa më vete. Para se të vendosni, ju tregohen kushtet, kostot dhe autorizimi që duhet.',
      fine: 'Nuk është sigurim apo ndihmë në rrugë. Nuk garanton dëmshpërblim.'
    },
    mk: {
      urgent: 'Незгода сега? Бесплатни безбедносни упатства, без најава →', sos: '112 · Итен случај', h1: 'Едно место за вашите штети и права.',
      sub: 'Со членството во Interdomestik имате каде да се обратите кога не знаете како да започнете барање за штета или како да продолжите. Кога следниот чекор не е јасен, може да побарате консултација од нашиот тим.',
      synth: 'Синтетички пример', open: 'Отвори',
      qs: [
        ['Дали имам право да барам обештетување?', 'Ориентационен одговор и листа со документите и чекорите што ви се потребни.', 'list', ['Европскиот извештај или полицискиот извештај', 'Полисата и сообраќајната дозвола', 'Фотографии од местото и штетите', 'Податоците за другата страна'], 'Ориентациониот одговор не е конечна правна одлука.', [['Отвори', '#s-01']]],
        ['Дали недостасува некое оштетување во проценката на осигурителот?', 'Споредба меѓу проценката на штетата на возилото и она што го покажуваат фотографиите и документите.', 'ex', '„Во понудата не фигурира фарот што се гледа на фотографија 3. Пред да одговорите, побарајте појаснување за оваа ставка.“', 'Ориентациона проверка. Одлуката за понудата е ваша.', [['Отвори', '#s-04'], ['Другата страна има странски таблички? Зелен картон, посебен пат', '#s-gc']]],
        ['Имав повреда. Што ми треба?', 'Упатства за медицинските извештаи што ви се потребни и што разгледува стручното лице.', 'ex', '„Извештајот од итна помош ја потврдува повредата и датумот. Недостасува извештајот од контролниот преглед: побарајте го од вашиот лекар.“', 'Без дијагноза. Медицинските документи ги гледа стручно лице само со ваша согласност.', [['Отвори', '#s-03']]]
      ],
      price: '20 € годишно', cta: 'Зачленете се', tag: 'Членство пред да ви затреба помош.', pcta: 'Активирајте ја поканата', pnote: 'Без ново плаќање.',
      incl: 'Погледнете што е вклучено', perks: 'Придобивки и попусти',
      moreQ: 'Што ако мојот случај бара повеќе?', more: 'Вештачењето, посредувањето и правното застапување се посебни чекори. Пред да одлучите, ви се покажуваат условите, трошоците и овластувањето што е потребно.',
      fine: 'Не е осигурување ниту помош на пат. Не гарантира обештетување.'
    }
  };
  function r7v() { var v = new URLSearchParams(location.search).get('r7'); return v === 'S' || v === 'P' ? v : null; }
  function r7Hero(v) {
    var X = R7[LOC], join = 'member-join.html?loc=' + LOC + '&offer=synthetic';
    document.documentElement.setAttribute('data-v135-r7', v);
    var q = function (d) {
      return '<details class="v135-q"><summary><span><b>' + esc(d[0]) + ' →</b><small>' + esc(d[1]) + '</small></span></summary><div>' +
        (d[2] === 'list' ? '<ul class="v135-docs">' + d[3].map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'
          : '<figure class="card v135-office v135-example"><figcaption><span class="tag">' + esc(X.synth) + '</span></figcaption><blockquote>' + esc(d[3]) + '</blockquote></figure>') +
        '<p class="hint">' + esc(d[4]) + '</p><p class="v135-door-links">' + d[5].map(function (l) { return '<a href="' + l[1] + '">' + esc(l[0]) + ' →</a>'; }).join('') + '</p></div></details>';
    };
    var block = v === 'S'
      ? '<div class="v135-buy"><p class="v135-price"><b>' + esc(X.price) + '</b></p><a class="btn btn-pri" href="' + join + '" data-v135-cta>' + esc(X.cta) + '</a></div>'
      : '<div class="v135-actions"><a class="btn btn-pri" href="member-135.html?' + PILOT + '#aktiv" data-v135-cta>' + esc(X.pcta) + '</a></div><p class="v135-price">' + esc(X.pnote) + '</p>';
    return '<header class="public-intro pilot-value-hero v135" data-v135="entry" data-v135-r7="' + v + '">' +
      '<div class="v135-urgent v135-urgent7"><a href="' + HELP + '" data-urgent>' + esc(X.urgent) + '</a><a href="tel:112" class="v135-112">' + esc(X.sos) + '</a></div>' +
      '<h1 id="h" tabindex="-1" class="display">' + esc(X.h1) + '</h1><p class="v135-sub">' + esc(X.sub) + '</p>' +
      '<div class="v135-qs7">' + X.qs.map(q).join('') + '</div>' +
      '<section class="v135-sell">' + block + '<p class="v135-tagline">' + esc(X.tag) + '</p>' +
      '<p class="v135-links7"><a href="#guidance" data-v135-all>' + esc(X.incl) + ' →</a><a href="#guidance">' + esc(X.perks) + ' →</a></p></section>' +
      '<details class="v135-q v135-more"><summary><span><b>' + esc(X.moreQ) + ' →</b></span></summary><div><p>' + esc(X.more) + '</p><p class="v135-door-links"><a href="#s-07">' + esc(X.open) + ' →</a></p></div></details>' +
      '<p class="v135-fine">' + esc(X.fine) + '</p></header>';
  }
  /* ---------- Raundi 8 · një ikonë, një pyetje, një prekje (GAZ135, 2026-12-09) ----------
     Shënimi i pronarit: pa paragraf hyrës; pas prekjes së pari një fjali përgjigje; shembulli, dokumentet dhe kushtet vetëm në nivelin e dytë; ikona të thjeshta.
     ?r8=S: prova e shitjes. ?r8=P: pilot («Aktivizo ftesën · Pa pagesë të re»). */
  var R8 = {
    sq: {
      h1: 'Ndihmë për dëmet dhe të drejtat tuaja.', more: 'Shembulli dhe kushtet',
      qs: [
        ['folder', 'A kam të drejtë për dëmshpërblim?', 'Ju tregojmë nëse kërkesa juaj ka bazë dhe çfarë ju duhet për ta nisur.', 'list', ['Procesverbali europian ose raporti i policisë', 'Polica dhe leja e qarkullimit', 'Fotot e vendit dhe të dëmeve', 'Të dhënat e palës tjetër'], 'Orientim, jo vendim juridik përfundimtar.', [['Hap', '#s-01']]],
        ['car', 'A është llogaritur i gjithë dëmi?', 'Krahasojmë vlerësimin e siguruesit me fotot dhe dokumentet tuaja.', 'ex', '«Në ofertë nuk figuron feneri që shihet në foton 3. Para se të përgjigjeni, kërkoni sqarim për këtë zë.»', 'Kontroll orientues. Vendimi për ofertën është i juaji.', [['Hap', '#s-04'], ['Pala tjetër ka targa të huaja? Green Card, rrugë më vete', '#s-gc']]],
        ['injury', 'Jam lënduar. Çfarë më duhet?', 'Ju tregojmë cilat raporte mjekësore ju duhen dhe çfarë shqyrton profesionisti.', 'ex', '«Raporti i urgjencës e vërteton lëndimin dhe datën. Mungon raporti i kontrollit pasues: kërkojeni te mjeku juaj.»', 'Pa diagnozë. Dokumentet mjekësore i sheh profesionisti vetëm me pëlqimin tuaj.', [['Hap', '#s-03']]]
      ]
    },
    mk: {
      h1: 'Помош за вашите штети и права.', more: 'Пример и услови',
      qs: [
        ['folder', 'Дали имам право на обештетување?', 'Ви кажуваме дали вашето барање има основа и што ви треба за да го започнете.', 'list', ['Европскиот извештај или полицискиот извештај', 'Полисата и сообраќајната дозвола', 'Фотографии од местото и штетите', 'Податоците за другата страна'], 'Ориентација, не конечна правна одлука.', [['Отвори', '#s-01']]],
        ['car', 'Дали е пресметана целата штета?', 'Ја споредуваме проценката на осигурителот со вашите фотографии и документи.', 'ex', '„Во понудата не фигурира фарот што се гледа на фотографија 3. Пред да одговорите, побарајте појаснување за оваа ставка.“', 'Ориентациона проверка. Одлуката за понудата е ваша.', [['Отвори', '#s-04'], ['Другата страна има странски таблички? Зелен картон, посебен пат', '#s-gc']]],
        ['injury', 'Повреден сум. Што ми треба?', 'Ви кажуваме кои медицински извештаи ви требаат и што разгледува стручното лице.', 'ex', '„Извештајот од итна помош ја потврдува повредата и датумот. Недостасува извештајот од контролниот преглед: побарајте го од вашиот лекар.“', 'Без дијагноза. Медицинските документи ги гледа стручно лице само со ваша согласност.', [['Отвори', '#s-03']]]
      ]
    }
  };
  function r8v() { var v = new URLSearchParams(location.search).get('r8'); return v === 'S' || v === 'P' ? v : null; }
  function r8Hero(v) {
    var X = R8[LOC], Y = R7[LOC], join = 'member-join.html?loc=' + LOC + '&offer=synthetic', ic = function (n) { return '<span class="tile" data-icon="' + n + '" aria-hidden="true"></span>'; };
    document.documentElement.setAttribute('data-v135-r7', v);
    var q = function (d) {
      return '<details class="v135-q8"><summary>' + ic(d[0]) + '<b>' + esc(d[1]) + '</b></summary><div><p class="v135-ans">' + esc(d[2]) + '</p>' +
        '<details class="v135-more8"><summary>' + esc(X.more) + '</summary><div>' +
        (d[3] === 'list' ? '<ul class="v135-docs">' + d[4].map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'
          : '<figure class="card v135-office v135-example"><figcaption><span class="tag">' + esc(Y.synth) + '</span></figcaption><blockquote>' + esc(d[4]) + '</blockquote></figure>') +
        '<p class="hint">' + esc(d[5]) + '</p><p class="v135-door-links">' + d[6].map(function (l) { return '<a href="' + l[1] + '">' + esc(l[0]) + ' →</a>'; }).join('') + '</p></div></details></div></details>';
    };
    var block = v === 'S'
      ? '<div class="v135-buy"><p class="v135-price"><b>' + esc(Y.price) + '</b></p><a class="btn btn-pri" href="' + join + '" data-v135-cta>' + esc(Y.cta) + '</a></div>'
      : '<div class="v135-actions"><a class="btn btn-pri" href="member-135.html?' + PILOT + '#aktiv" data-v135-cta>' + esc(Y.pcta) + '</a></div><p class="v135-price">' + esc(Y.pnote) + '</p>';
    return '<header class="public-intro pilot-value-hero v135" data-v135="entry" data-v135-r8="' + v + '">' +
      '<div class="v135-urgent v135-urgent7"><a href="' + HELP + '" data-urgent>' + esc(Y.urgent) + '</a><a href="tel:112" class="v135-112">' + esc(Y.sos) + '</a></div>' +
      '<h1 id="h" tabindex="-1" class="display">' + esc(X.h1) + '</h1>' +
      '<div class="v135-qs8">' + X.qs.map(q).join('') + '</div>' +
      '<section class="v135-sell">' + block + '<p class="v135-links7"><a href="#guidance" data-v135-all>' + esc(Y.incl) + ' →</a></p></section>' +
      '<p class="v135-fine">' + esc(Y.fine) + '</p></header>';
  }
  /* ---------- Raundi 9 · «e shoh dhe e provoj» mbi S8/P8 (GAZ135, 2026-12-09) ----------
     Udhëzimi i pronarit: demonstrimi i dukshëm pa klikuar; veprimi menjëherë pas tij; tri pyetjet e mbyllura poshtë lidhjes «Shiko çfarë përfshihet»;
     pa emër punonjësi, pa orë, pa të dhëna reale; pa Shkupin në titull. ?r9=S: prova e shitjes (nuk hap shitje reale). ?r9=P: pilot. */
  var R9 = {
    sq: {
      urgent: 'Aksident tani? Udhëzime falas →', sos: '112 · Emergjencë', h1: 'Një vend i vetëm për dëmet dhe të drejtat tuaja.',
      demoTag: 'Shembull demonstrues', demoQ: 'Çfarë ka përfshirë siguruesi?', demoOk: ['Pjesën plastike përpara veturës', 'Lyerjen'],
      demoAsk: 'Po dritën e përparme?', demoAns: 'Në foto, drita e përparme është e dëmtuar, por siguruesi nuk e ka përfshirë në llogaritje.',
      price: '20 € në vit', cta: 'Anëtarësohu', pcta: 'Aktivizo ftesën · pa pagesë të re', incl: 'Shiko çfarë përfshihet',
      qs: [
        ['folder', 'A kam të drejtë të kërkoj dëmshpërblim?', 'Ju japim një orientim paraprak nëse kërkesa juaj ka bazë dhe cilat dokumente ju duhen.',
          ['Cilat dokumente duhen?', ['Procesverbali europian ose raporti i policisë', 'Polica dhe leja e qarkullimit', 'Fotot e vendit dhe të dëmeve', 'Të dhënat e palës tjetër'], 'Orientim, jo vendim juridik përfundimtar.'],
          [['Udhëzimi: baza e kërkesës', '#s-01'], ['Udhëzimi: procedura dhe afatet', '#s-02']]],
        ['car', 'A e ka llogaritur siguruesi gjithë dëmin e veturës?', 'Krahasojmë llogaritjen e siguruesit me fotot dhe dokumentet tuaja, si te shembulli më lart.',
          null, [['Shiko shembullin më lart ↑', '#v135-demo9'], ['Udhëzimi: kontrolli i llogaritjes', '#s-04']]],
        ['injury', 'Jam lënduar. Çfarë më duhet?', 'Ju tregojmë cilat raporte mjekësore ju duhen. Nuk japim diagnozë dhe as shumë dëmshpërblimi.',
          ['Cilat raporte duhen?', ['Raporti i urgjencës', 'Raportet e kontrolleve pasuese', 'Faturat e trajtimit'], 'Dokumentet mjekësore i sheh profesionisti vetëm me pëlqimin tuaj.'],
          [['Udhëzimi: dokumentet e lëndimit', '#s-03'], ['Invaliditeti: shqyrtim profesional', '#s-05']]]
      ],
      fine: 'Nuk është sigurim apo ndihmë në rrugë. Nuk garanton dëmshpërblim.'
    },
    mk: {
      urgent: 'Незгода сега? Бесплатни упатства →', sos: '112 · Итен случај', h1: 'Едно место за вашите штети и права.',
      demoTag: 'Демонстративен пример', demoQ: 'Што вклучил осигурителот?', demoOk: ['Пластичниот дел напред на возилото', 'Лакирањето'],
      demoAsk: 'А предното светло?', demoAns: 'На фотографијата предното светло е оштетено, но осигурителот не го вклучил во пресметката.',
      price: '20 € годишно', cta: 'Зачленете се', pcta: 'Активирајте ја поканата · без ново плаќање', incl: 'Погледнете што е вклучено',
      qs: [
        ['folder', 'Дали имам право да барам обештетување?', 'Ви даваме прелиминарна ориентација дали вашето барање има основа и кои документи ви требаат.',
          ['Кои документи се потребни?', ['Европскиот извештај или полицискиот извештај', 'Полисата и сообраќајната дозвола', 'Фотографии од местото и штетите', 'Податоците за другата страна'], 'Ориентација, не конечна правна одлука.'],
          [['Упатство: основа на барањето', '#s-01'], ['Упатство: постапка и рокови', '#s-02']]],
        ['car', 'Дали осигурителот ја пресметал целата штета на возилото?', 'Ја споредуваме пресметката на осигурителот со вашите фотографии и документи, како во примерот погоре.',
          null, [['Погледнете го примерот погоре ↑', '#v135-demo9'], ['Упатство: проверка на пресметката', '#s-04']]],
        ['injury', 'Повреден сум. Што ми треба?', 'Ви кажуваме кои медицински извештаи ви требаат. Не даваме дијагноза ниту износ на обештетување.',
          ['Кои извештаи се потребни?', ['Извештајот од итна помош', 'Извештаите од контролните прегледи', 'Сметките за лекувањето'], 'Медицинските документи ги гледа стручно лице само со ваша согласност.'],
          [['Упатство: документи за повреда', '#s-03'], ['Инвалидитет: стручен преглед', '#s-05']]]
      ],
      fine: 'Не е осигурување ниту помош на пат. Не гарантира обештетување.'
    }
  };
  function r9v() { var v = new URLSearchParams(location.search).get('r9'); return v === 'S' || v === 'P' ? v : null; }
  function r9Hero(v) {
    var X = R9[LOC], join = 'member-join.html?loc=' + LOC + '&offer=synthetic', ic = function (n) { return '<span class="tile" data-icon="' + n + '" aria-hidden="true"></span>'; };
    document.documentElement.setAttribute('data-v135-r7', v);
    var demo = '<section class="v135-demo9" id="v135-demo9" aria-labelledby="v135-demo9-q"><p class="v135-demo9-tag"><span class="tag">' + esc(X.demoTag) + '</span></p>' +
      '<h2 id="v135-demo9-q">' + esc(X.demoQ) + '</h2><ul>' + X.demoOk.map(function (x) { return '<li><span aria-hidden="true">✓</span> ' + esc(x) + '</li>'; }).join('') + '</ul>' +
      '<button type="button" class="v135-demo9-ask" data-v135-reveal aria-expanded="false" aria-controls="v135-demo9-a">' + esc(X.demoAsk) + ' <span aria-hidden="true">→</span></button>' +
      '<p class="v135-demo9-a" id="v135-demo9-a" role="status" hidden>' + esc(X.demoAns) + '</p></section>';
    var block = v === 'S'
      ? '<div class="v135-buy"><p class="v135-price"><b>' + esc(X.price) + '</b></p><a class="btn btn-pri" href="' + join + '" data-v135-cta>' + esc(X.cta) + '</a></div>'
      : '<div class="v135-actions"><a class="btn btn-pri" href="member-135.html?' + PILOT + '#aktiv" data-v135-cta>' + esc(X.pcta) + '</a></div>';
    var q = function (d) {
      return '<details class="v135-q8" name="v135q9"><summary>' + ic(d[0]) + '<b>' + esc(d[1]) + '</b></summary><div><p class="v135-ans">' + esc(d[2]) + '</p>' +
        (d[3] ? '<details class="v135-more8"><summary>' + esc(d[3][0]) + '</summary><div><ul class="v135-docs">' + d[3][1].map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul><p class="hint">' + esc(d[3][2]) + '</p></div></details>' : '') +
        '<p class="v135-door-links">' + d[4].map(function (l) { return '<a href="' + l[1] + '"' + (l[1] === '#v135-demo9' ? ' data-v135-todemo' : '') + '>' + esc(l[0]) + (l[1] === '#v135-demo9' ? '' : ' →') + '</a>'; }).join('') + '</p></div></details>';
    };
    return '<header class="public-intro pilot-value-hero v135" data-v135="entry" data-v135-r9="' + v + '">' +
      '<div class="v135-strip9"><a href="' + HELP + '" data-urgent>' + esc(X.urgent) + '</a><a href="tel:112" class="v135-112">' + esc(X.sos) + '</a></div>' +
      '<h1 id="h" tabindex="-1" class="display">' + esc(X.h1) + '</h1>' + demo +
      '<section class="v135-sell9">' + block + '<p class="v135-links7"><a href="#guidance" data-v135-all>' + esc(X.incl) + ' →</a></p></section>' +
      '<div class="v135-qs8 v135-qs9">' + X.qs.map(q).join('') + '</div><p class="v135-fine">' + esc(X.fine) + '</p></header>';
  }
  /* ---------- Raundi 10 · prova pa veturë në demonstrimin kryesor (GAZ135, 2026-12-09) ----------
     Udhëzimi i pronarit: thjeshtësia e S8/P8 + demonstrimi i r9; demonstrimi për dokumentet e një kërkese (çdo lloj rasti); «Ndihmë urgjente» e vogël;
     feneri vetëm te pyetja e tretë; pa lloje të reja dëmesh. ?r10=S: prova e shitjes (nuk hap shitje reale). ?r10=P: pilot. */
  var R10 = {
    sq: {
      urgent: 'Ndihmë urgjente', h1: 'Një vend i vetëm për dëmet dhe të drejtat tuaja.', sub: 'Orientim për të drejtat, dokumentet dhe hapat e kërkesës.',
      demoTag: 'Shembull demonstrues', demoQ: 'A i kam dokumentet gati për kërkesën time?', demoOk: ['Dëshmia e dëmit', 'Kërkesa e dërguar'], demoAsk: 'Çfarë mungon?',
      demoAns: 'Për këtë rast mungon përgjigjja me shkrim e siguruesit. Nëse nuk e keni marrë ende, hapi i radhës është ta kërkoni.', demoNote: 'Shembull i një rasti. Dokumentet ndryshojnë nga rasti në rast.',
      price: '20 € në vit', cta: 'Anëtarësohu', pcta: 'Aktivizo ftesën · pa pagesë të re', incl: 'Shiko çfarë përfshihet',
      qs: [
        ['folder', 'A mund të kërkoj dëmshpërblim?', 'Ju japim një orientim paraprak nëse kërkesa juaj ka bazë dhe cilat dokumente ju duhen.',
          ['Cilat dokumente duhen zakonisht?', ['Dëshmitë e dëmit: foto, fatura ose raporte', 'Polica ose kontrata, nëse ka', 'Letërkëmbimi me siguruesin ose me palën tjetër'], 'Orientim, jo vendim juridik përfundimtar.'],
          [['Udhëzimi: baza e kërkesës', '#s-01'], ['Udhëzimi: procedura dhe afatet', '#s-02']]],
        ['injury', 'Jam lënduar. Çfarë dokumentesh më duhen?', 'Ju tregojmë cilat raporte mjekësore ju duhen. Nuk japim diagnozë dhe as shumë dëmshpërblimi.',
          ['Cilat raporte duhen?', ['Raporti i urgjencës', 'Raportet e kontrolleve pasuese', 'Faturat e trajtimit'], 'Dokumentet mjekësore i sheh profesionisti vetëm me pëlqimin tuaj.'],
          [['Udhëzimi: dokumentet e lëndimit', '#s-03'], ['Invaliditeti: shqyrtim profesional', '#s-05']]],
        ['car', 'A e ka llogaritur siguruesi gjithë dëmin e veturës?', 'Krahasojmë llogaritjen e siguruesit me fotot dhe dokumentet tuaja.',
          ['Shiko një shembull', null, null, { q: 'Çfarë ka përfshirë siguruesi?', ok: ['Pjesën plastike përpara veturës', 'Lyerjen'], ans: 'Në foto, drita e përparme është e dëmtuar, por siguruesi nuk e ka përfshirë në llogaritje.' }],
          [['Udhëzimi: kontrolli i llogaritjes', '#s-04']]]
      ],
      g: { free: 'Udhëzim falas edhe pa anëtarësim', in: 'Asistenca e anëtarit', pay: 'Ekspertizë, ndërmjetësim, përfaqësim: me kushte më vete', soon: 'Shërbime më vete, jo pjesë e dhjetë shërbimeve' },
      fine: 'Nuk është sigurim apo ndihmë në rrugë. Nuk garanton dëmshpërblim.'
    },
    mk: {
      urgent: 'Итна помош', h1: 'Едно место за вашите штети и права.', sub: 'Ориентација за правата, документите и чекорите на барањето.',
      demoTag: 'Демонстративен пример', demoQ: 'Дали ги имам документите подготвени за моето барање?', demoOk: ['Доказ за штетата', 'Испратено барање'], demoAsk: 'Што недостасува?',
      demoAns: 'За овој случај недостасува писмениот одговор од осигурителот. Ако сè уште не сте го добиле, следниот чекор е да го побарате.', demoNote: 'Пример за еден случај. Документите се разликуваат од случај до случај.',
      price: '20 € годишно', cta: 'Зачленете се', pcta: 'Активирајте ја поканата · без ново плаќање', incl: 'Погледнете што е вклучено',
      qs: [
        ['folder', 'Дали можам да барам обештетување?', 'Ви даваме прелиминарна ориентација дали вашето барање има основа и кои документи ви требаат.',
          ['Кои документи обично се потребни?', ['Докази за штетата: фотографии, сметки или извештаи', 'Полиса или договор, ако има', 'Преписка со осигурителот или со другата страна'], 'Ориентација, не конечна правна одлука.'],
          [['Упатство: основа на барањето', '#s-01'], ['Упатство: постапка и рокови', '#s-02']]],
        ['injury', 'Повреден сум. Кои документи ми требаат?', 'Ви кажуваме кои медицински извештаи ви требаат. Не даваме дијагноза ниту износ на обештетување.',
          ['Кои извештаи се потребни?', ['Извештајот од итна помош', 'Извештаите од контролните прегледи', 'Сметките за лекувањето'], 'Медицинските документи ги гледа стручно лице само со ваша согласност.'],
          [['Упатство: документи за повреда', '#s-03'], ['Инвалидитет: стручен преглед', '#s-05']]],
        ['car', 'Дали осигурителот ја пресметал целата штета на возилото?', 'Ја споредуваме пресметката на осигурителот со вашите фотографии и документи.',
          ['Погледнете пример', null, null, { q: 'Што вклучил осигурителот?', ok: ['Пластичниот дел напред на возилото', 'Лакирањето'], ans: 'На фотографијата предното светло е оштетено, но осигурителот не го вклучил во пресметката.' }],
          [['Упатство: проверка на пресметката', '#s-04']]]
      ],
      g: { free: 'Бесплатни упатства, и без членство', in: 'Асистенција за членови', pay: 'Вештачење, посредување, застапување: со посебни услови', soon: 'Посебни услуги, не се дел од десетте услуги' },
      fine: 'Не е осигурување ниту помош на пат. Не гарантира обештетување.'
    }
  };
  function r10v() { var q = new URLSearchParams(location.search), v = q.get('r10') || q.get('r11') || q.get('r12') || q.get('r13') || q.get('r14') || q.get('r15') || q.get('r16') || q.get('r17'); return v === 'S' || v === 'P' ? v : null; }
  function r10Hero(v) {
    var X = R10[LOC]; if (r11()) X = Object.assign({}, X, { urgent: R11[LOC].urgent, demoAns: R11[LOC].demoAns }); var Y11 = r11() ? R11[LOC] : null;
    var join = 'member-join.html?loc=' + LOC + '&offer=synthetic', ic = function (n) { return '<span class="tile" data-icon="' + n + '" aria-hidden="true"></span>'; };
    document.documentElement.setAttribute('data-v135-r7', v);
    var demo = '<section class="v135-demo9" id="v135-demo9" aria-labelledby="v135-demo9-q"><p class="v135-demo9-tag"><span class="tag">' + esc(X.demoTag) + '</span></p>' +
      '<h2 id="v135-demo9-q">' + esc(X.demoQ) + '</h2><ul>' + X.demoOk.map(function (x) { return '<li><span aria-hidden="true">✓</span> ' + esc(x) + '</li>'; }).join('') + '</ul>' +
      '<button type="button" class="v135-demo9-ask" data-v135-reveal aria-expanded="false" aria-controls="v135-demo9-a">' + esc(X.demoAsk) + ' <span aria-hidden="true">→</span></button>' +
      '<div id="v135-demo9-a" role="status" hidden><p class="v135-demo9-a">' + esc(X.demoAns) + '</p><p class="hint v135-demo9-note">' + esc(X.demoNote) + '</p></div></section>';
    var block = v === 'S'
      ? '<div class="v135-buy"><p class="v135-price"><b>' + esc(X.price) + '</b></p><a class="btn btn-pri" href="' + join + '" data-v135-cta>' + esc(X.cta) + '</a></div>' + (Y11 ? '<p class="v135-member11">' + esc(Y11.member) + '</p>' : '')
      : '<div class="v135-actions"><a class="btn btn-pri" href="member-135.html?' + PILOT + '#aktiv" data-v135-cta>' + esc(X.pcta) + '</a></div>';
    var q = function (d) {
      var det = d[3] ? (d[3][3]
        ? '<details class="v135-more8"><summary>' + esc(d[3][0]) + '</summary><div class="v135-demo10-in"><p class="v135-demo9-tag"><span class="tag">' + esc(X.demoTag) + '</span></p><p><b>' + esc(d[3][3].q) + '</b></p><ul class="v135-ok10">' + d[3][3].ok.map(function (x) { return '<li><span aria-hidden="true">✓</span> ' + esc(x) + '</li>'; }).join('') + '</ul><p class="v135-demo9-a">' + esc(d[3][3].ans) + '</p></div></details>'
        : '<details class="v135-more8"><summary>' + esc(d[3][0]) + '</summary><div><ul class="v135-docs">' + d[3][1].map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul><p class="hint">' + esc(d[3][2]) + '</p></div></details>') : '';
      return '<details class="v135-q8" name="v135q9"><summary>' + ic(d[0]) + '<b>' + esc(d[1]) + '</b></summary><div><p class="v135-ans">' + esc(d[2]) + '</p>' + det +
        '<p class="v135-door-links">' + d[4].map(function (l) { return '<a href="' + l[1] + '">' + esc(l[0]) + ' →</a>'; }).join('') + '</p></div></details>';
    };
    return '<header class="public-intro pilot-value-hero v135" data-v135="entry" ' + (r11() ? 'data-v135-r11' : 'data-v135-r10') + '="' + v + '">' +
      '<p class="v135-urg10"><a href="' + HELP + '" data-urgent><span class="v135-dot10" aria-hidden="true"></span>' + esc(X.urgent) + ' →</a>' + (Y11 ? '<a href="tel:112" class="v135-112s">' + esc(Y11.sos) + '</a>' : '') + '</p>' +
      '<h1 id="h" tabindex="-1" class="display">' + esc(X.h1) + '</h1><p class="v135-sub v135-sub10">' + esc(X.sub) + '</p>' + demo +
      '<section class="v135-sell9">' + block + '<p class="v135-links7"><a href="#guidance" data-v135-all>' + esc(X.incl) + ' →</a></p></section>' + (r11() ? r11Links() : '') +
      '<div class="v135-qs8 v135-qs9">' + X.qs.map(q).join('') + '</div><p class="v135-fine">' + esc(X.fine) + '</p></header>';
  }
  /* ---------- Raundi 11 · r10 + dy hyrje pas butonit: diaspora dhe VONESA (GAZ135, 2026-12-09) ----------
     Udhëzimi i pronarit: dy lidhje të shkurtra me ikonë, menjëherë pas butonit dhe para tri pyetjeve; diaspora: zgjidh vendin → çfarë ka tani / çfarë ende jo,
     Green Card vetëm kur i përshtatet rastit; VONESA: vetëm shpjegim, pa buton kërkese, jo pjesë e 20 €. ?r11=S|P. */
  function r11() { var q = new URLSearchParams(location.search), v = q.get('r11') || q.get('r12') || q.get('r13') || q.get('r14') || q.get('r15') || q.get('r16') || q.get('r17'); return v === 'S' || v === 'P' ? v : null; }
  var R11 = {
    sq: {
      dia: 'Për diasporën', von: 'Vonesë fluturimi · Në përgatitje', urgent: 'Udhëzime pas aksidentit', sos: '112', member: 'Anëtarësim për asistencë, jo sigurim.',
      demoAns: 'Mungon përgjigjja e siguruesit. Hapi i radhës: kërkojeni me shkrim.', back: '← Kthehu te ballina',
      diaT: 'Jetoni jashtë ose udhëtoni mes vendeve?', pickC: '1. Zgjidhni vendin', pickW: '2. Ku ndodhi aksidenti?',
      countries: ['Gjermani', 'Zvicër', 'Austri', 'Itali', 'Slloveni', 'Vend tjetër'], other: 'një vend tjetër',
      here: 'Këtu, pala tjetër kishte targa nga %c', there: 'Në %c',
      nowT: 'Çfarë ka tani', notT: 'Çfarë ende jo',
      nowHere: ['Udhëzimet falas të sigurisë pas aksidentit.', 'Green Card në Shkup: zyra e shqyrton dosjen dhe vendos nëse dhe kujt i drejtohet. Pa premtim mbulimi.'],
      nowThere: ['Udhëzimet falas të sigurisë: çfarë të bëni dhe çfarë të fotografoni, kudo që jeni.', 'Lista e dokumenteve që duhet t\'i ruani.'],
      notThere: ['Trajtimi i kërkesës në %c dhe kontakti me siguruesit atje.', 'Ndihmë në gjuhën e atij vendi.'],
      notNote: 'Po e përgatisim. Sot nuk është pjesë e anëtarësimit.', gcLink: 'Udhëzimi: Green Card në Shkup', help: 'Udhëzimet falas të sigurisë',
      vonT: 'Vonesë fluturimi', vonTag: 'Në përgatitje', vonText: 'Po përgatisim një shërbim të veçantë për të drejtat e pasagjerëve.', vonNot: 'Ende nuk pranohen kërkesa. Nuk është pjesë e anëtarësimit.'
    },
    mk: {
      dia: 'За дијаспората', von: 'Доцнење на лет · Во подготовка', urgent: 'Упатства по сообраќајна незгода', sos: '112', member: 'Членство за асистенција, не осигурување.',
      demoAns: 'Недостасува одговорот од осигурителот. Следен чекор: побарајте го писмено.', back: '← Назад кон почетната',
      diaT: 'Живеете во странство или патувате меѓу земји?', pickC: '1. Изберете ја земјата', pickW: '2. Каде се случи незгодата?',
      countries: ['Германија', 'Швајцарија', 'Австрија', 'Италија', 'Словенија', 'Друга земја'], other: 'друга земја',
      here: 'Овде, другата страна имаше таблички од %c', there: 'Во %c',
      nowT: 'Што има сега', notT: 'Што сè уште нема',
      nowHere: ['Бесплатни безбедносни упатства по незгодата.', 'Зелен картон во Скопје: канцеларијата го разгледува предметот и одлучува дали и до кого се обраќа. Без ветување за покритие.'],
      nowThere: ['Бесплатни безбедносни упатства: што да направите и што да фотографирате, каде и да сте.', 'Листа на документи што треба да ги чувате.'],
      notThere: ['Постапување по барањето во %c и контакт со осигурителите таму.', 'Помош на јазикот на таа земја.'],
      notNote: 'Го подготвуваме. Денес не е дел од членството.', gcLink: 'Упатство: Зелен картон во Скопје', help: 'Бесплатни безбедносни упатства',
      vonT: 'Доцнење на лет', vonTag: 'Во подготовка', vonText: 'Подготвуваме посебна услуга за правата на патниците.', vonNot: 'Сè уште не се примаат барања. Не е дел од членството.'
    }
  };
  var dia = { c: null, w: null };
  function r11Links() {
    var X = R11[LOC];
    return '<ul class="v135-more11"><li><a href="#s-dia" data-v135-svc="dia"><span class="tile" data-icon="people" aria-hidden="true"></span><b>' + esc(X.dia) + '</b><span aria-hidden="true">→</span></a></li>' +
      '<li><a href="#s-von" data-v135-svc="von"><span class="tile" data-icon="flight" aria-hidden="true"></span><b>' + esc(X.von) + '</b><span aria-hidden="true">→</span></a></li></ul>';
  }
  function diaResult() {
    var X = R11[LOC]; if (dia.c === null || !dia.w) return '';
    var cn = dia.c === X.countries.length - 1 ? X.other : X.countries[dia.c], li = function (a) { return '<ul>' + a.map(function (x) { return '<li>' + esc(x.replace('%c', cn)) + '</li>'; }).join('') + '</ul>'; };
    if (dia.w === 'here') return '<section class="card v135-dia-now" data-v135-dia-res="here"><h2>' + esc(r12() ? R12[LOC].nowT : X.nowT) + '</h2>' + li(X.nowHere) + '<p class="v135-door-links"><a href="#s-gc">' + esc(X.gcLink) + ' →</a><a href="' + HELP + '" data-urgent>' + esc(X.help) + ' →</a></p></section>';
    return '<section class="card v135-dia-now" data-v135-dia-res="there"><h2>' + esc(r12() ? R12[LOC].nowT : X.nowT) + '</h2>' + li(X.nowThere) + '<p class="v135-door-links"><a href="' + HELP + '" data-urgent>' + esc(X.help) + ' →</a></p></section>' +
      '<section class="card v135-dia-not"><h2>' + esc(X.notT) + '</h2>' + li(X.notThere) + '<p class="hint">' + esc(X.notNote) + '</p></section>';
  }
  /* R17m (Lead 25, 1b1faab): kthimi emërtohet sipas origjinës: «Kthehu te ballina» nga faqja e parë, «Të gjitha shërbimet» nga Shërbimet */
  function r17Back() { var g = window.__v135from === 'guidance'; return g ? { href: '#guidance', label: GROUPS[LOC].back } : { href: '#entry', label: LOC === 'mk' ? '← Назад кон почетната' : '← Kthehu te ballina' }; }
  function backLink(X) { if (r17()) { var b = r17Back(); return '<a class="v135-back" href="' + b.href + '">' + esc(b.label) + '</a>'; } return '<a class="v135-back" href="#entry">' + esc(X.back) + '</a>'; }
  function diaView() { if (r17()) syncLoc();
    var X = R11[LOC], cn = dia.c === null ? '…' : dia.c === X.countries.length - 1 ? X.other : X.countries[dia.c];
    return '<article class="v135" data-v135="s-dia" data-v135-r11dia><p>' + backLink(X) + '</p><h1 id="h" tabindex="-1" class="page">' + esc(X.diaT) + '</h1>' +
      (r16() ? '<p class="v135-fly16"><a href="#s-von" data-v135-svc="von"><span class="tile" data-icon="flight" aria-hidden="true"></span><b>' + esc(R16[LOC].fly) + '</b><small>' + esc(R16[LOC].flySub) + ' →</small></a></p>' : '') +
      '<h2 class="v135-pick">' + esc(X.pickC) + '</h2><div class="v135-chips" role="group" aria-label="' + esc(X.pickC) + '">' + X.countries.map(function (c, i) { return '<button type="button" data-v135-dia-c="' + i + '" aria-pressed="' + (dia.c === i) + '">' + esc(c) + '</button>'; }).join('') + '</div>' +
      (dia.c === null ? '' : '<h2 class="v135-pick">' + esc(X.pickW) + '</h2><div class="v135-chips v135-chips-w" role="group" aria-label="' + esc(X.pickW) + '"><button type="button" data-v135-dia-w="here" aria-pressed="' + (dia.w === 'here') + '">' + esc(X.here.replace('%c', cn)) + '</button><button type="button" data-v135-dia-w="there" aria-pressed="' + (dia.w === 'there') + '">' + esc(X.there.replace('%c', cn)) + '</button></div>') +
      '<div id="v135-dia-res" aria-live="polite">' + diaResult() + '</div></article>';
  }
  function vonView() { if (r17()) syncLoc();
    var X = R11[LOC];
    return '<article class="v135" data-v135="s-von" data-v135-r11von><p>' + backLink(X) + '</p><p><span class="tag">' + esc(X.vonTag) + '</span></p><h1 id="h" tabindex="-1" class="page">' + esc(X.vonT) + '</h1>' +
      (r12() ? '<p class="v135-vonstatus" role="note">' + esc(X.vonNot) + '</p><p class="v135-sub">' + esc(X.vonText) + '</p>' : '<p class="v135-sub">' + esc(X.vonText) + '</p><p class="hint">' + esc(X.vonNot) + '</p>') + '</article>';
  }
  /* ---------- Raundi 12 · R11 + 5 modele × 100 + tri korrigjimet e pronarit (GAZ135, 2026-12-09) ----------
     «Emergjencë: 112» i dukshëm dhe i ndarë nga «Udhëzime pas aksidentit»; para butonit tri pyetje me ikona (përgjigje me një prekje);
     pranë butonit «asistencë» me sqarim + «Nuk është sigurim apo ndihmë në rrugë»; pilot: «Anëtarësimi juaj është tashmë i vlefshëm…»;
     demonstrimi me hapin konkret; «Jetoni jashtë? Për diasporën»; VONESA me statusin në rreshtin e parë. R11 mbetet pa ndryshim. ?r12=S|P. */
  function r12() { var q = new URLSearchParams(location.search), v = q.get('r12') || q.get('r13') || q.get('r14') || q.get('r15') || q.get('r16') || q.get('r17'); return v === 'S' || v === 'P' ? v : null; }
  function r13() { var v = new URLSearchParams(location.search).get('r13'); return v === 'S' || v === 'P' ? v : null; }
  var R12 = {
    sq: {
      sos: 'Emergjencë: 112', urgent: 'Udhëzime pas aksidentit',
      demoAns: 'Mungon përgjigjja e siguruesit. Kërkojeni përgjigjen me shkrim dhe ruani kopjen.',
      pre: [
        ['folder', 'A mund të kërkoj dëmshpërblim?', 'Ju japim një orientim paraprak nëse kërkesa juaj ka bazë dhe cili është hapi i parë.', [['Udhëzimi: baza e kërkesës', '#s-01']]],
        ['other', 'Cilat dokumente më duhen?', 'Ju tregojmë cilat dokumente duhen për rastin tuaj dhe çfarë mungon.', [['Udhëzimi: procedura dhe afatet', '#s-02']]],
        ['people', 'Kur mund të flas me zyrën?', 'Hënë–premte, 08:00–16:00. Konsulta me zyrën përfshihet në anëtarësim. Jashtë orarit ju presin udhëzimet falas.', [['Udhëzimi: konsulta me zyrën', '#s-04']]]
      ],
      assist: 'Anëtarësim për asistencë: orientim, dokumente dhe konsultë me zyrën.', notIns: 'Nuk është sigurim apo ndihmë në rrugë.',
      pilotNote: 'Anëtarësimi juaj është tashmë i vlefshëm. Aktivizimi nuk kërkon pagesë të re.',
      dia: 'Jetoni jashtë? Për diasporën', nowT: 'Çfarë mund të përdorni sot',
      more: [
        ['injury', 'Jam lënduar. Çfarë dokumentesh më duhen?'], ['car', 'A e ka llogaritur siguruesi gjithë dëmin e veturës?']
      ]
    },
    mk: {
      sos: 'Итен случај: 112', urgent: 'Упатства по сообраќајна незгода',
      demoAns: 'Недостасува одговорот од осигурителот. Побарајте го одговорот писмено и чувајте копија.',
      pre: [
        ['folder', 'Дали можам да барам обештетување?', 'Ви даваме прелиминарна ориентација дали вашето барање има основа и кој е првиот чекор.', [['Упатство: основа на барањето', '#s-01']]],
        ['other', 'Кои документи ми требаат?', 'Ви кажуваме кои документи се потребни за вашиот случај и што недостасува.', [['Упатство: постапка и рокови', '#s-02']]],
        ['people', 'Кога можам да зборувам со канцеларијата?', 'Понеделник–петок, 08:00–16:00. Консултацијата со канцеларијата е вклучена во членството. Надвор од работното време ве чекаат бесплатните упатства.', [['Упатство: консултација со канцеларијата', '#s-04']]]
      ],
      assist: 'Членство за асистенција: ориентација, документи и консултација со канцеларијата.', notIns: 'Не е осигурување ниту помош на пат.',
      pilotNote: 'Вашето членство е веќе важечко. Активирањето не бара ново плаќање.',
      dia: 'Живеете во странство? За дијаспората', nowT: 'Што можете да користите денес'
    }
  };
  function r12Hero(v) {
    var X = R10[LOC], Z = R12[LOC], Y = R11[LOC], join = 'member-join.html?loc=' + LOC + '&offer=synthetic', ic = function (n) { return '<span class="tile" data-icon="' + n + '" aria-hidden="true"></span>'; };
    document.documentElement.setAttribute('data-v135-r7', v);
    var demo = '<section class="v135-demo9" id="v135-demo9" aria-labelledby="v135-demo9-q"><p class="v135-demo9-tag"><span class="tag">' + esc(X.demoTag) + '</span></p>' +
      '<h2 id="v135-demo9-q">' + esc(X.demoQ) + '</h2><ul>' + X.demoOk.map(function (x) { return '<li><span aria-hidden="true">✓</span> ' + esc(x) + '</li>'; }).join('') + '</ul>' +
      '<button type="button" class="v135-demo9-ask" data-v135-reveal aria-expanded="false" aria-controls="v135-demo9-a">' + esc(X.demoAsk) + ' <span aria-hidden="true">→</span></button>' +
      '<div id="v135-demo9-a" role="status" hidden><p class="v135-demo9-a">' + esc(Z.demoAns) + '</p><p class="hint v135-demo9-note">' + esc(X.demoNote) + '</p></div></section>';
    var pre = '<div class="v135-qs8 v135-qs9 v135-pre12">' + Z.pre.map(function (d) {
      return '<details class="v135-q8" name="v135q9"><summary>' + ic(d[0]) + '<b>' + esc(d[1]) + '</b></summary><div><p class="v135-ans">' + esc(d[2]) + '</p>' +
        '<p class="v135-door-links">' + d[3].map(function (l) { return '<a href="' + l[1] + '">' + esc(l[0]) + ' →</a>'; }).join('') + '</p></div></details>';
    }).join('') + '</div>';
    var note = '<p class="v135-note12">' + (v === 'P' ? '<b>' + esc(Z.pilotNote) + '</b> ' : '') + esc(Z.assist) + ' <b>' + esc(Z.notIns) + '</b></p>';
    var block = v === 'S'
      ? '<div class="v135-buy"><p class="v135-price"><b>' + esc(X.price) + '</b></p><a class="btn btn-pri" href="' + join + '" data-v135-cta>' + esc(X.cta) + '</a></div>'
      : '<div class="v135-actions"><a class="btn btn-pri" href="member-135.html?' + PILOT + '#aktiv" data-v135-cta>' + esc(X.pcta) + '</a></div>';
    var links = '<ul class="v135-more11"><li><a href="#s-dia" data-v135-svc="dia"><span class="tile" data-icon="people" aria-hidden="true"></span><b>' + esc(Z.dia) + '</b><span aria-hidden="true">→</span></a></li>' +
      '<li><a href="#s-von" data-v135-svc="von"><span class="tile" data-icon="flight" aria-hidden="true"></span><b>' + esc(Y.von) + '</b><span aria-hidden="true">→</span></a></li></ul>';
    var later = X.qs.slice(1).map(function (d) {
      var det = d[3] ? (d[3][3]
        ? '<details class="v135-more8"><summary>' + esc(d[3][0]) + '</summary><div class="v135-demo10-in"><p class="v135-demo9-tag"><span class="tag">' + esc(X.demoTag) + '</span></p><p><b>' + esc(d[3][3].q) + '</b></p><ul class="v135-ok10">' + d[3][3].ok.map(function (x) { return '<li><span aria-hidden="true">✓</span> ' + esc(x) + '</li>'; }).join('') + '</ul><p class="v135-demo9-a">' + esc(d[3][3].ans) + '</p></div></details>'
        : '<details class="v135-more8"><summary>' + esc(d[3][0]) + '</summary><div><ul class="v135-docs">' + d[3][1].map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul><p class="hint">' + esc(d[3][2]) + '</p></div></details>') : '';
      return '<details class="v135-q8" name="v135q9"><summary>' + ic(d[0]) + '<b>' + esc(d[1]) + '</b></summary><div><p class="v135-ans">' + esc(d[2]) + '</p>' + det +
        '<p class="v135-door-links">' + d[4].map(function (l) { return '<a href="' + l[1] + '">' + esc(l[0]) + ' →</a>'; }).join('') + '</p></div></details>';
    }).join('');
    return '<header class="public-intro pilot-value-hero v135" data-v135="entry" ' + (r13() ? 'data-v135-r13' : 'data-v135-r12') + '="' + v + '">' +
      '<p class="v135-top12"><a href="tel:112" class="v135-sos12">' + esc(Z.sos) + '</a><a href="' + HELP + '" data-urgent class="v135-guide12">' + esc(Z.urgent) + ' →</a></p>' +
      '<h1 id="h" tabindex="-1" class="display">' + esc(X.h1) + '</h1>' + (r13() ? links.replace('class="v135-more11"', 'class="v135-more11 v135-top13"') : '') + demo + pre +
      '<section class="v135-sell9">' + block + note + '<p class="v135-links7"><a href="#guidance" data-v135-all>' + esc(X.incl) + ' →</a></p></section>' + (r13() ? '' : links) +
      '<div class="v135-qs8 v135-qs9 v135-later12">' + later + '</div><p class="v135-fine">' + esc(X.fine) + '</p></header>';
  }
  /* ---------- Raundi 14 · mbi R12: më pak tekst, më shumë ikona (GAZ135, 2026-12-10) ----------
     Pronari: zgjidhet kuptimi i përgjithshëm (R12), jo hyrjet lart (R13). Nën titull tri ikona «çfarë merrni» që hapen me një prekje;
     shembulli i ngjeshur; shënim i shkurtër pranë butonit; diaspora dhe fluturimi si pllaka me ikonë poshtë butonit. ?r14=S|P. */
  function r14() { var v = new URLSearchParams(location.search).get('r14'); return v === 'S' || v === 'P' ? v : null; }
  var R14 = {
    sq: {
      gets: [['court', 'Të drejtat', 'Ju themi nëse kërkesa juaj ka bazë dhe cili është hapi i parë.', '#s-01'], ['folder', 'Dokumentet', 'Ju tregojmë cilat dokumente duhen për rastin tuaj dhe çfarë mungon.', '#s-02'], ['people', 'Zyra', 'Konsultë me zyrën, hënë–premte 08:00–16:00. Përfshihet në anëtarësim.', '#s-04']],
      more: 'Më shumë', note: 'Asistencë: orientim, dokumente, konsultë. Jo sigurim, jo ndihmë në rrugë.',
      dia: 'Jetoni jashtë?', diaSub: 'Për diasporën', fly: 'Vonesë fluturimi', flySub: 'Në përgatitje'
    },
    mk: {
      gets: [['court', 'Права', 'Ви кажуваме дали вашето барање има основа и кој е првиот чекор.', '#s-01'], ['folder', 'Документи', 'Ви кажуваме кои документи се потребни за вашиот случај и што недостасува.', '#s-02'], ['people', 'Канцеларија', 'Консултација со канцеларијата, понеделник–петок 08:00–16:00. Вклучена во членството.', '#s-04']],
      more: 'Повеќе', note: 'Асистенција: ориентација, документи, консултација. Не е осигурување ниту помош на пат.',
      dia: 'Живеете во странство?', diaSub: 'За дијаспората', fly: 'Доцнење на лет', flySub: 'Во подготовка'
    }
  };
  window.V135R14 = function () { return R14[LOC].gets; }; window.V135R14more = function () { return R14[LOC].more; };
  function r14Hero(v) {
    var X = R10[LOC], Z = R12[LOC], W = R14[LOC], join = 'member-join.html?loc=' + LOC + '&offer=synthetic', ic = function (n) { return '<span class="tile" data-icon="' + n + '" aria-hidden="true"></span>'; };
    document.documentElement.setAttribute('data-v135-r7', v);
    var gets = '<div class="v135-gets14" role="group">' + W.gets.map(function (g, i) {
      return '<button type="button" class="v135-get14" data-v135-get="' + i + '" aria-expanded="false" aria-controls="v135-get14-a">' + ic(g[0]) + '<span>' + esc(g[1]) + '</span></button>';
    }).join('') + '</div><div id="v135-get14-a" class="v135-get14-a" role="status" hidden></div>';
    var demo = '<section class="v135-demo9" id="v135-demo9" aria-labelledby="v135-demo9-q"><p class="v135-demo9-tag"><span class="tag">' + esc(X.demoTag) + '</span></p>' +
      '<h2 id="v135-demo9-q">' + esc(X.demoQ) + '</h2><ul>' + X.demoOk.map(function (x) { return '<li><span aria-hidden="true">✓</span> ' + esc(x) + '</li>'; }).join('') + '</ul>' +
      '<button type="button" class="v135-demo9-ask" data-v135-reveal aria-expanded="false" aria-controls="v135-demo9-a">' + esc(X.demoAsk) + ' <span aria-hidden="true">→</span></button>' +
      '<div id="v135-demo9-a" role="status" hidden><p class="v135-demo9-a">' + esc(Z.demoAns) + '</p></div></section>';
    var block = v === 'S'
      ? '<div class="v135-buy"><p class="v135-price"><b>' + esc(X.price) + '</b></p><a class="btn btn-pri" href="' + join + '" data-v135-cta>' + esc(X.cta) + '</a></div>'
      : '<p class="v135-pilot14"><b>' + esc(Z.pilotNote) + '</b></p><div class="v135-actions"><a class="btn btn-pri" href="member-135.html?' + PILOT + '#aktiv" data-v135-cta>' + esc(X.pcta) + '</a></div>';
    var tiles = '<ul class="v135-more11 v135-tiles14"><li><a href="#s-dia" data-v135-svc="dia">' + ic('people') + '<b>' + esc(W.dia) + '</b><small>' + esc(W.diaSub) + ' →</small></a></li>' +
      '<li><a href="#s-von" data-v135-svc="von">' + ic('flight') + '<b>' + esc(W.fly) + '</b><small>' + esc(W.flySub) + ' →</small></a></li></ul>';
    var later = X.qs.slice(1).map(function (d) {
      var det = d[3] ? (d[3][3]
        ? '<details class="v135-more8"><summary>' + esc(d[3][0]) + '</summary><div class="v135-demo10-in"><p class="v135-demo9-tag"><span class="tag">' + esc(X.demoTag) + '</span></p><p><b>' + esc(d[3][3].q) + '</b></p><ul class="v135-ok10">' + d[3][3].ok.map(function (x) { return '<li><span aria-hidden="true">✓</span> ' + esc(x) + '</li>'; }).join('') + '</ul><p class="v135-demo9-a">' + esc(d[3][3].ans) + '</p></div></details>'
        : '<details class="v135-more8"><summary>' + esc(d[3][0]) + '</summary><div><ul class="v135-docs">' + d[3][1].map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul><p class="hint">' + esc(d[3][2]) + '</p></div></details>') : '';
      return '<details class="v135-q8" name="v135q9"><summary>' + ic(d[0]) + '<b>' + esc(d[1]) + '</b></summary><div><p class="v135-ans">' + esc(d[2]) + '</p>' + det +
        '<p class="v135-door-links">' + d[4].map(function (l) { return '<a href="' + l[1] + '">' + esc(l[0]) + ' →</a>'; }).join('') + '</p></div></details>';
    }).join('');
    return '<header class="public-intro pilot-value-hero v135" data-v135="entry" data-v135-r14="' + v + '">' +
      '<p class="v135-top12"><a href="tel:112" class="v135-sos12">' + esc(Z.sos) + '</a><a href="' + HELP + '" data-urgent class="v135-guide12">' + esc(Z.urgent) + ' →</a></p>' +
      '<h1 id="h" tabindex="-1" class="display">' + esc(X.h1) + '</h1>' + gets + demo +
      '<section class="v135-sell9">' + block + '<p class="v135-note12">' + esc(W.note) + '</p><p class="v135-links7"><a href="#guidance" data-v135-all>' + esc(X.incl) + ' →</a></p></section>' + tiles +
      '<div class="v135-qs8 v135-qs9 v135-later12">' + later + '</div><p class="v135-fine">' + esc(X.fine) + '</p></header>';
  }
  /* ---------- Raundi 15 · mbi R14, nga 10 000 persona GPT (Terra, Luna 6, Luna 5.6) (GAZ135, 2026-12-10) ----------
     Asnjë tekst nën 16 px në pamjen e parë; kufijtë si etiketa me ikonë; «Anëtarësohuni para se t'ju duhet ndihma.» para butonit (shitje);
     emrat e ikonave më të qartë; pilot «✓ … tashmë i vlefshëm» më i madh; pllakat e diasporës/fluturimit më të mëdha dhe mbi shiritin. ?r15=S|P. */
  function r15() { var v = new URLSearchParams(location.search).get('r15'); return v === 'S' || v === 'P' ? v : null; }
  /* ---------- Raundi 16 · mbi R15 (GAZ135, 2026-12-10) ----------
     Pronari mbi skicën 1+2+3: 112 në kokë (mes emrit dhe «Hyr»), pa rreshtin e urgjencës; etiketa «Demo» dhe pyetja «I kam gati dokumentet?»;
     pa «Shiko çfarë përfshihet» (skeda Shërbimet) dhe pa pllakat: skeda e pestë «Jashtë» (diaspora + vonesa e fluturimit); shirit me 5 skeda të njëtrajtshme. ?r16=S|P. */
  function r16() { var v = new URLSearchParams(location.search).get('r16'); return v === 'S' || v === 'P' ? v : null; }
  if (r15()) document.documentElement.setAttribute('data-v135-r15p', r15());
  if (r16()) { document.documentElement.setAttribute('data-v135-r15p', r16()); document.documentElement.setAttribute('data-v135-r16p', r16()); }
  var R16 = { sq: { tag: 'Demo', q: 'I kam gati dokumentet?', abroad: 'Jashtë', fly: 'Vonesë fluturimi', flySub: 'Në përgatitje' }, mk: { tag: 'Демо', q: 'Ги имам ли подготвени документите?', abroad: 'Странство', fly: 'Доцнење на лет', flySub: 'Во подготовка' } };
  /* ---------- Raundi 17 · dizajni i pronarit (kartë e errët + «Çfarë ju ka ndodhur?»), me 5 pllaka me një kuptim (GAZ135, 2026-12-11) ----------
     Pamja vjen nga cikli gaz/135-loop (worktree g1-v15-anetari, pa commit); këtu me portat e R15/R16: tekst ≥16 px, piloti pa çmim, 112 në kokë,
     «Në përgatitje» vetëm një herë, pa «13 shërbime», pa garanci në pamjen e parë. ?r17=S|P. */
  function r17() { var v = new URLSearchParams(location.search).get('r17'); return v === 'S' || v === 'P' ? v : null; }
  if (r17()) { document.documentElement.setAttribute('data-v135-r7', r17()); document.documentElement.setAttribute('data-v135-r15p', r17()); document.documentElement.setAttribute('data-v135-r16p', r17()); document.documentElement.setAttribute('data-v135-r17p', r17()); }
  var Q17 = {
    injury: '<svg width="26" height="26" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M59 40C66.732 40 73 33.732 73 26C73 18.268 66.732 12 59 12C51.268 12 45 18.268 45 26C45 33.732 51.268 40 59 40Z" fill="currentColor" fill-opacity="0.18" stroke-width="5" stroke="currentColor"/><path d="M79 50C73 47 67 46 59 46C39 46 25 58 25 77V103C25 109 29 113 35 113H83C89 113 93 109 93 103V76" fill="currentColor" fill-opacity="0.1" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M79 50L82 79" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M36 75L82 79L78 92C77 97 73 99 68 97L46 88C41 86 38 81 36 75Z" fill="currentColor" fill-opacity="0.28" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M37 67L41 76L69 84C74 85 78 83 79 79C80 75 78 71 74 70L50 63" fill="currentColor" fill-opacity="0.16" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M58 67L54 79M67 70L63 82" stroke-width="3.5" stroke-linecap="round" stroke="currentColor"/><path d="M101 42V60M92 51H110" stroke-width="6" stroke-linecap="round" stroke="currentColor"/></svg>',
    home: '<svg width="26" height="26" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M24 55L64 22L104 55V99C104 103.667 101.667 106 97 106H31C26.3333 106 24 103.667 24 99V55Z" fill="currentColor" fill-opacity="0.12"/><path d="M64 22L104 55H24L64 22Z" fill="currentColor" fill-opacity="0.1"/><path d="M17 59L60 23C62.6667 20.3333 65.3333 20.3333 68 23L111 59M25 60V99C25 103.667 27.3333 106 32 106H96C100.667 106 103 103.667 103 99V60" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M40 104V80C40 77.3333 41.3333 76 44 76H54C56.6667 76 58 77.3333 58 80V104" fill="currentColor" fill-opacity="0.18" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M59 33L44 52H53L49 65L68 44H58L63 33H59Z" fill="currentColor" fill-opacity="0.45"/><path d="M85 39L77 57L86 64L74 80L83 88L77 105" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/></svg>',
    offer: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h8l4 4v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" fill="currentColor" fill-opacity=".15" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M14 3.5v4h4M8 11.5h4.5M8 15h3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="15.5" cy="15.5" r="3" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="1.7"/><path d="m17.8 17.8 2 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    car: '<svg width="26" height="26" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M64 43V31" stroke-width="4" stroke-linecap="round" stroke="currentColor"/><path d="M54 47L47 37" stroke-width="4" stroke-linecap="round" stroke="currentColor"/><path d="M74 47L81 37" stroke-width="4" stroke-linecap="round" stroke="currentColor"/><path d="M9.75031 80.7187L10.6219 70.7568C10.8543 68.1003 12.3278 66.5561 15.0424 66.1244L20.895 56.5983C21.7334 54.664 23.4809 53.813 26.1374 54.0455L37.0955 55.0042C39.7521 55.2366 41.9603 56.7682 43.7203 59.599L49.8221 70.1711L58.6135 72.9479C61.2119 73.8444 62.3949 75.6209 62.1625 78.2775L61.5524 85.2508C61.32 87.9073 59.8756 89.1194 57.219 88.887L13.3865 85.0521C10.7299 84.8197 9.5179 83.3753 9.75031 80.7187Z" fill="currentColor" fill-opacity="0.16" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M20.9324 67.6436L48.8259 70.0839M35.016 55.8261L33.8829 68.7766" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M55.1021 78.6636L61.0792 79.1865" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M20.8767 91.2285C23.9027 91.4932 26.5704 89.2547 26.8351 86.2287C27.0998 83.2027 24.8614 80.5351 21.8354 80.2703C18.8094 80.0056 16.1417 82.244 15.877 85.27C15.6122 88.296 17.8507 90.9637 20.8767 91.2285Z" fill="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M47.7739 93.5817C50.7999 93.8464 53.4676 91.6079 53.7323 88.5819C53.9971 85.5559 51.7586 82.8883 48.7326 82.6235C45.7066 82.3588 43.0389 84.5972 42.7742 87.6232C42.5094 90.6492 44.7479 93.3169 47.7739 93.5817Z" fill="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M118.25 80.7187L117.378 70.7568C117.146 68.1003 115.672 66.5561 112.958 66.1244L107.105 56.5983C106.267 54.664 104.519 53.813 101.863 54.0455L90.9045 55.0042C88.2479 55.2366 86.0397 56.7682 84.2797 59.599L78.1779 70.1711L69.3865 72.9479C66.7881 73.8444 65.6051 75.6209 65.8375 78.2775L66.4476 85.2508C66.68 87.9073 68.1244 89.1194 70.781 88.887L114.614 85.0521C117.27 84.8197 118.482 83.3752 118.25 80.7187Z" fill="currentColor" fill-opacity="0.16" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M107.068 67.6436L79.1742 70.0839M92.9841 55.8261L94.1171 68.7766" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M72.8979 78.6636L66.9208 79.1865" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M107.123 91.2284C110.149 90.9637 112.388 88.296 112.123 85.27C111.858 82.244 109.191 80.0056 106.165 80.2703C103.139 80.535 100.9 83.2027 101.165 86.2287C101.43 89.2547 104.097 91.4932 107.123 91.2284Z" fill="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/><path d="M80.2261 93.5817C83.2521 93.3169 85.4906 90.6492 85.2258 87.6232C84.9611 84.5972 82.2934 82.3588 79.2674 82.6235C76.2414 82.8883 74.0029 85.5559 74.2677 88.5819C74.5324 91.6079 77.2001 93.8464 80.2261 93.5817Z" fill="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor"/></svg>',
    docs: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3.5" width="16" height="17" rx="2.5" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="1.8"/><path d="m7.5 9 1.3 1.3L11.2 7.8M13.5 9H17M7.5 13.5l1.3 1.3 2.4-2.5M13.5 13.5H17M7.5 17.5H15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    sos: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8.8" cy="8" r="3" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 19a5.3 5.3 0 0 1 10.6 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="16.4" cy="9" r="2.4" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="1.8"/><path d="M15.8 14.3a4.5 4.5 0 0 1 4.7 4.7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    diaspora: '<svg width="26" height="26" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M79 105C104 101 117 79 107 58" stroke-width="3" stroke-linecap="round" stroke="currentColor" stroke-opacity="0.65"/><path d="M52 109C72.4345 109 89 92.4345 89 72C89 51.5655 72.4345 35 52 35C31.5655 35 15 51.5655 15 72C15 92.4345 31.5655 109 52 109Z" fill="currentColor" fill-opacity="0.12" stroke-width="3.5" stroke="currentColor"/><path d="M68 72C68 92.4345 60.8366 109 52 109C43.1634 109 36 92.4345 36 72C36 51.5655 43.1634 35 52 35C60.8366 35 68 51.5655 68 72Z" stroke-width="2.5" stroke="currentColor" stroke-opacity="0.45"/><path d="M15 72H89M22 51C39 60 65 60 82 51M22 93C39 84 65 84 82 93" stroke-width="2.5" stroke-linecap="round" stroke="currentColor" stroke-opacity="0.45"/><path d="M98 15C88.6 15 81 22.4 81 31.5C81 42 98 55 98 55C98 55 115 42 115 31.5C115 22.4 107.4 15 98 15ZM104 31.5C104 33.0913 103.368 34.6174 102.243 35.7426C101.117 36.8679 99.5913 37.5 98 37.5C96.4087 37.5 94.8826 36.8679 93.7574 35.7426C92.6321 34.6174 92 33.0913 92 31.5C92 29.9087 92.6321 28.3826 93.7574 27.2574C94.8826 26.1321 96.4087 25.5 98 25.5C99.5913 25.5 101.117 26.1321 102.243 27.2574C103.368 28.3826 104 29.9087 104 31.5Z" fill-rule="evenodd" clip-rule="evenodd" fill="currentColor" stroke-width="3" stroke-linejoin="round" stroke="currentColor"/></svg>',
    flight: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 7.2 12.2 10 8.5 14.5l-1.8-.4 1.6-4.4-4-1.3-1.3 1.7-1.3-.4L3 7.5 1.8 5l1.3-.4 2.2 1.2 4.8-1.4L8 1.5l1.8-.4 3.8 3.7 4.5-1.3a1.4 1.4 0 0 1 1.4 2.7Z" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="17.5" cy="17.5" r="4" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="1.7"/><path d="M17.5 15.6v2l1.4.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    phone: '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h3.5l1.7 4.6-2.3 1.7a11.5 11.5 0 0 0 5.8 5.8l1.7-2.3L21 14.5V18a2 2 0 0 1-2 2A15.5 15.5 0 0 1 4 5a2 2 0 0 1 2-2Z" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    alert: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.7 7.5 9.5 4.3-.8 7.5-4.9 7.5-9.5V6L12 3Z" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 8.5v4.5M12 16.2h.01" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    folder: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.2a2 2 0 0 1 2-2H9.6l2 2h6.9a2 2 0 0 1 2 2v8.3a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.2Z" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="m9.2 13.8 1.8 1.8 3.8-3.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    card: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.8" y="5" width="18.4" height="14" rx="2.5" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="1.8"/><path d="M2.8 9.5h18.4" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="7.8" cy="14.2" r="2.1" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="1.5"/><path d="M12.5 13.2h5.2M12.5 15.8h3.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    expert: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="1.8"/><path d="m15.8 15.8 4.4 4.4M8.2 11l1.8 1.8 3.6-3.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    court: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.8v16.4M7.2 20.2h9.6M4.8 7h14.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="m6 7-2.4 5.8h4.8L6 7Zm12 0-2.4 5.8h4.8L18 7Z" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"/></svg>',
    wa: '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a8 8 0 0 1-11.8 7L4 20l1.5-4.1A8 8 0 1 1 20 11.5Z" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.5 9.2c.2-.4.5-.4.8-.2l1 1c.2.2.2.5 0 .8l-.5.6c.5.9 1.2 1.6 2.1 2.1l.6-.5c.3-.2.6-.2.8 0l1 1c.2.3.2.6-.2.8-.6.4-1.5.5-2.3.1-1.6-.7-3.1-2.2-3.8-3.8-.4-.8-.3-1.7.1-2.3Z" fill="currentColor"/></svg>'
  };
  var Q17_SVC = { '06': ['docs', 'teal'], '04': ['offer', 'cobalt'], '02': ['docs', 'cobalt'], '01': ['car', 'cobalt'], dosja: ['folder', 'teal'], '03': ['injury', 'amber'], gc: ['card', 'teal'], '07': ['expert', 'indigo'], med: ['sos', 'indigo'], '05': ['injury', 'amber'], '09': ['court', 'indigo'], von: ['flight', 'indigo'], dia: ['diaspora', 'teal'] };
  var R17 = {
    sq: { h1a: 'Ndihmë praktike kur pësoni ', h1b: 'dëm ose humbje', sub: 'Një vend i vetëm për dëmet dhe të drejtat tuaja — kontroll i pavarur dhe dokumentet e sakta.',
      pick: 'Si mund t\'ju ndihmojmë?', top: 'ANËTARËSIMI VJETOR', go: 'Anëtarësohu', pgo: 'Aktivizo ftesën', price: '20 €', per: ' / vit', demo: 'Shiko shembullin (30 sek)',
      calm: 'Asistencë, jo sigurim.', hours: 'Orari i zyrës', hoursT: 'Zyra punon hënë–premte 08:00–16:00; jashtë orarit vlejnë udhëzimet e sigurisë.',
      ben: ['Dokumentet e nevojshme për rastin tuaj', 'Kontroll i ofertës para pranimit', 'Shqyrtim i rastit nga ekipi ynë'],
      tiles: [['#s-01', 'car', 'Aksident me automjet', 'Dokumentet për kërkesën', 'cobalt'], ['#home', 'home', 'Dëm në banesë', 'Fotot dhe faturat', 'teal'], ['#s-03', 'injury', 'Lëndim', 'Raportet mjekësore', 'amber'], ['#s-dia', 'diaspora', 'Diaspora', 'Jetoni jashtë vendit', 'teal']],
      soon: ['#s-von', 'flight', 'Vonesë fluturimi', 'Në përgatitje', 'indigo'], sos: '112 · Emergjencë', help: 'Ndihmë IDA', invite: 'Keni marrë ftesë për pilotin IDA? Aktivizojeni këtu.', cq: 'Keni pyetje për rastin tuaj?', ct: 'Flisni me zyrën në Shkup në shqip ose maqedonisht.', cgo: 'Kontakto zyrën', ch: 'Hënë–premte 08:00–16:00' },
    mk: { h1a: 'Практична помош при ', h1b: 'штета или загуба', sub: 'Едно место за вашите штети и права — независна проверка и точни документи.',
      pick: 'Како можеме да ви помогнеме?', top: 'ГОДИШНО ЧЛЕНСТВО', go: 'Зачлени се', pgo: 'Активирајте ја поканата', price: '20 €', per: ' / годишно', demo: 'Погледнете пример (30 сек)',
      calm: 'Асистенција, не осигурување.', hours: 'Работно време на канцеларијата', hoursT: 'Канцеларијата работи пон–пет 08:00–16:00; вон работно време важат безбедносните упатства.',
      ben: ['Потребните документи за вашиот случај', 'Проверка на понудата пред прифаќање', 'Преглед на случајот од нашиот тим'],
      tiles: [['#s-01', 'car', 'Незгода со возило', 'Документи за барањето', 'cobalt'], ['#home', 'home', 'Штета во домот', 'Фотографии и сметки', 'teal'], ['#s-03', 'injury', 'Повреда', 'Медицински извештаи', 'amber'], ['#s-dia', 'diaspora', 'Дијаспора', 'Живеете во странство', 'teal']],
      soon: ['#s-von', 'flight', 'Доцнење на лет', 'Во подготовка', 'indigo'], sos: '112 · Итно', help: 'Помош IDA', invite: 'Добивте покана за пилотот IDA? Активирајте ја тука.', cq: 'Имате прашање за вашиот случај?', ct: 'Разговарајте со канцеларијата во Скопје на албански или македонски.', cgo: 'Контактирајте ја канцеларијата', ch: 'Пон–пет 08:00–16:00' }
  };
  var HELP17 = {
    sq: {
      title: 'Ndihmë IDA',
      sub: 'Zyra në Shkup ju ndihmon në shqip ose maqedonisht.',
      hours: 'Hënë–premte, 08:00–16:00 (ora e Shkupit)',
      after: 'Jashtë orarit: vetëm udhëzime sigurie; shqyrtimi ditën e ardhshme të punës.',
      note: 'Biseda nuk hap rast dhe nuk krijon përfaqësim ligjor. Kanali i drejtpërdrejtë i zyrës aktivizohet me numrin zyrtar të publikimit.',
      nowT: 'Çfarë mund të bëni tani',
      s1tag: 'Falas, pa hyrje',
      s1t: 'Udhëzimet falas të sigurisë pas aksidentit',
      s1d: 'Lista praktike hap pas hapi (për emergjencë telefononi 112 në kokën e faqes).',
      s2t: 'Jashtë orarit të zyrës?',
      s2d: 'Jashtë orarit: vetëm udhëzime sigurie; shqyrtimi ditën e ardhshme të punës. Anëtarët mund të lënë kërkesë në portal.',
      s3t: 'Jeni anëtar? Hyni në portal',
      s3dP: 'Hyni te dosja dhe kërkesat tuaja në pilot.',
      s3dS: 'Hyni në llogari për dosjen dhe kërkesat.',
      rightsT: 'Të drejtat dhe privatësia',
      privacy: 'Privatësia dhe të dhënat',
      terms: 'Kushtet e anëtarësisë'
    },
    mk: {
      title: 'Помош IDA',
      sub: 'Канцеларијата во Скопје ви помага на албански или македонски.',
      hours: 'Понеделник–петок, 08:00–16:00 (скопско време)',
      after: 'Надвор од работното време: само безбедносни упатства; разгледување следниот работен ден.',
      note: 'Разговорот не отвора предмет и не создава правно застапување. Директниот канал на канцеларијата се активира со официјалниот број при објавување.',
      nowT: 'Што можете да направите сега',
      s1tag: 'Бесплатно, без најава',
      s1t: 'Бесплатни безбедносни упатства по незгода',
      s1d: 'Практична листа чекор по чекор (за итен случај јавете се на 112 во заглавието).',
      s2t: 'Надвор од работното време?',
      s2d: 'Надвор од работното време: само безбедносни упатства; разгледување следниот работен ден. Членовите можат да остават барање на порталот.',
      s3t: 'Веќе сте член? Влез во порталот',
      s3dP: 'Отворете ги вашиот предмет и барања во пилотот.',
      s3dS: 'Најавете се на сметката за предметот и барањата.',
      rightsT: 'Права и приватност',
      privacy: 'Приватност и податоци',
      terms: 'Услови за членство'
    }
  };
  function helpView() {
    syncLoc();
    var H = HELP17[LOC], pilot = r17() === 'P';
    var memberHref = pilot ? 'member-135.html?' + PILOT + '#aktiv' : 'member-join.html?pilot=shkup&loc=' + LOC + '#signin';
    return '<article class="v135 v135-help17" data-v135="help">' +
      '<header class="v135-hero-stage v135-help17-stage">' +
        '<h1 id="h" tabindex="-1" class="page">' + esc(H.title) + '</h1>' +
        '<p class="v135-sub">' + esc(H.sub) + '</p>' +
        '<div class="v135-help17-status">' +
          '<p class="v135-help17-hours"><span class="v135-c17-dot ' + (OPEN ? 'open' : 'closed') + '" aria-hidden="true"></span><span>' + esc(H.hours) + '</span></p>' +
          '<p class="v135-help17-after">' + esc(H.after) + '</p>' +
        '</div>' +
        '<p class="v135-help17-note">' + esc(H.note) + '</p>' +
      '</header>' +
      '<section class="v135-picker-box v135-help17-box" aria-labelledby="v135-h17-now">' +
        '<div class="v135-pick-tag-wrap"><h2 id="v135-h17-now" class="v135-pick-tag">' + esc(H.nowT) + '</h2></div>' +
        '<ul class="v135-help17-list">' +
          '<li><a class="v135-pill-row v135-row17 v135-tone-teal" href="' + HELP + '" data-urgent><span class="v135-tile v135-circle-icon" aria-hidden="true">' + Q17.docs + '</span><span class="v135-g17-txt"><span class="v135-free-pill">' + esc(H.s1tag) + '</span><b>' + esc(H.s1t) + '</b><small class="v135-g17-sub">' + esc(H.s1d) + '</small></span><span class="v135-chev17" aria-hidden="true">›</span></a></li>' +
          '<li><div class="v135-pill-row v135-row17 v135-row17-info v135-tone-slate"><span class="v135-tile v135-circle-icon" aria-hidden="true">' + Q17.offer + '</span><span class="v135-g17-txt"><b>' + esc(H.s2t) + '</b><small class="v135-g17-sub">' + esc(H.s2d) + '</small></span></div></li>' +
          '<li><a class="v135-pill-row v135-row17 v135-tone-cobalt" href="' + memberHref + '"><span class="v135-tile v135-circle-icon" aria-hidden="true">' + Q17.folder + '</span><span class="v135-g17-txt"><b>' + esc(H.s3t) + '</b><small class="v135-g17-sub">' + esc(pilot ? H.s3dP : H.s3dS) + '</small></span><span class="v135-chev17" aria-hidden="true">›</span></a></li>' +
        '</ul>' +
      '</section>' +
      '<section class="v135-picker-box v135-help17-box" aria-labelledby="v135-h17-rights">' +
        '<div class="v135-pick-tag-wrap"><h2 id="v135-h17-rights" class="v135-pick-tag">' + esc(H.rightsT) + '</h2></div>' +
        '<ul class="v135-help17-list v135-help17-links">' +
          '<li><a class="v135-pill-row v135-row17 v135-tone-cobalt" href="#privacy"><span class="v135-tile v135-circle-icon" aria-hidden="true">' + Q17.docs + '</span><span class="v135-g17-txt"><b>' + esc(H.privacy) + '</b></span><span class="v135-chev17" aria-hidden="true">›</span></a></li>' +
          '<li><a class="v135-pill-row v135-row17 v135-tone-cobalt" href="#terms"><span class="v135-tile v135-circle-icon" aria-hidden="true">' + Q17.court + '</span><span class="v135-g17-txt"><b>' + esc(H.terms) + '</b></span><span class="v135-chev17" aria-hidden="true">›</span></a></li>' +
        '</ul>' +
      '</section>' +
    '</article>';
  }
  function r17CtaBlock(v) {
    var K = R17[LOC], pilot = v === 'P';
    var href = pilot ? 'member-135.html?' + PILOT + '#aktiv' : 'member-join.html?loc=' + LOC + '&offer=synthetic';
    var card = '<section class="v135-id-card-btn v135-id-card17" aria-labelledby="v135-id17"><span class="v135-id-top" id="v135-id17"><span>' + esc(K.top) + '</span><span class="v135-id-mark">IDA</span></span>' +
      '<span class="v135-id-list">' + K.ben.map(function (b, i) { return '<span class="v135-id-li"><span class="v135-id-bico" aria-hidden="true">' + Q17[['docs', 'offer', 'sos'][i]] + '</span><span>' + esc(b) + '</span></span>'; }).join('') + '</span>' +
      (pilot ? '<span class="v135-id-invite">' + esc(K.invite) + '</span>' : '') + '<span class="v135-id-foot">' + (pilot ? '<span class="v135-id-cost"></span>' : '<span class="v135-id-cost"><b>' + esc(K.price) + '</b>' + esc(K.per) + '</span>') + '<a class="v135-id-go" href="' + href + '" data-v135-cta>' + esc(pilot ? K.pgo : K.go) + ' <span aria-hidden="true">→</span></a></span></section>';
    return '<div class="v135-hero-cta">' + card + '<p class="v135-calm">' + esc(K.calm) + '</p><a class="v135-demo-link v135-demo17" href="#demo" data-v135-demo><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="10" opacity="0.16"/><path d="M10 8.5v7l6-3.5Z"/></svg><span>' + esc(K.demo) + '</span></a></div>';
  }
  function r17Contact() {
    var K = R17[LOC];
    return '<section class="v135-contact17" aria-labelledby="v135-c17"><div class="v135-c17-head"><span class="v135-c17-ico" aria-hidden="true">' + Q17.phone + '</span><div><h2 id="v135-c17">' + esc(K.cq) + '</h2><p>' + esc(K.ct) + '</p></div></div>' +
      '<div class="v135-c17-foot"><a class="v135-c17-go" href="#help" data-v135-contact><span>' + esc(K.cgo) + '</span><span aria-hidden="true">→</span></a><p class="v135-c17-h"><span class="v135-c17-dot" aria-hidden="true"></span>' + esc(K.ch) + '</p></div></section>';
  }
  function r17Hero(v) {
    var K = R17[LOC];
    document.documentElement.setAttribute('data-v135-r7', v);
    var swoosh = '<svg class="v135-swoosh" viewBox="0 0 180 14" fill="none" aria-hidden="true"><path d="M3 10.5C45 3.5 125 2.5 177 8.5" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/></svg>';
    var row = function (it) { return '<a data-v135-tile17 data-v135-svc="' + it[0].replace(/^#(s-)?/, '') + '" class="v135-pill-row v135-row17 v135-tone-' + it[4] + '" href="' + it[0] + '"><span class="v135-tile v135-circle-icon" aria-hidden="true">' + Q17[it[1]] + '</span><span class="v135-pill-title">' + esc(it[2]) + '</span><span class="v135-chev17" aria-hidden="true">›</span></a>'; };
    var soon = '<a class="v135-pill-row v135-soon-strip v135-tone-' + K.soon[4] + ' v135-tile-soon" href="' + K.soon[0] + '"><span class="v135-tile v135-circle-icon" aria-hidden="true">' + Q17[K.soon[1]] + '</span><span class="v135-pill-title">' + esc(K.soon[2]) + '</span><span class="v135-soon-pill">' + esc(K.soon[3]) + '</span></a>';
    return '<header class="public-intro pilot-value-hero v135 v135-clean-hero" data-v135="entry" data-v135-r17="' + v + '">' +
      '<h1 id="h" tabindex="-1" class="display v135-h17">' + esc(K.h1a) + '<span class="v135-accent-word">' + esc(K.h1b) + swoosh + '</span>.</h1>' +
      '<section class="v135-picker-box" aria-labelledby="v135-quick-t"><div class="v135-pick-tag-wrap"><h2 id="v135-quick-t" class="v135-pick-tag">' + esc(K.pick) + '</h2></div>' +
      '<nav class="v135-pill-list" aria-label="' + esc(K.pick) + '">' + K.tiles.map(row).join('') + '</nav></section>' + /* pronari 2026-12-11: vonesa hiqet derisa produkti të jetë gati */
      r17CtaBlock(v) +
      r17Contact() + '</header>';
  }
  function r16Dock() {
    var rp = r16() ? 'r16' : r17() ? 'r17' : null, rv = r16() || r17(); if (!rp) return; if (rp === 'r17') syncLoc();
    if (rp === 'r17') { var K0 = R17[LOC], so = document.querySelector('.m-top .ng-sos-top'); if (so && so.textContent !== K0.sos) so.textContent = K0.sos;
      var row0 = document.querySelector('.m-top .row'); if (row0 && !row0.querySelector('[data-v135-svc17]')) { var sv = document.createElement('a'); sv.setAttribute('data-v135-svc17', ''); sv.className = 'v135-svc17'; sv.href = '#guidance'; sv.textContent = LOC === 'mk' ? 'Услуги' : 'Shërbimet'; row0.insertBefore(sv, row0.firstChild); }
      var sv0 = row0 && row0.querySelector('[data-v135-svc17]'), on0 = location.hash === '#guidance' || (/^#(s-|home)/.test(location.hash) && window.__v135from === 'guidance'); if (sv0) { if (on0 && sv0.getAttribute('aria-current') !== 'page') sv0.setAttribute('aria-current', 'page'); else if (!on0 && sv0.hasAttribute('aria-current')) sv0.removeAttribute('aria-current'); }
      if (window.__v135tile && (location.hash === '#entry' || location.hash === '')) { var tl = document.querySelector('[data-v135-tile17][href="' + window.__v135tile + '"]'); if (tl) { window.__v135tile = null; setTimeout(function () { tl.focus({ preventScroll: false }); }, 0); } } }
    var nav = document.querySelector('nav.m-nav.ng-pwa-dock'); if (!nav) return;
    var links = [].slice.call(nav.querySelectorAll('a'));
    /* lidhjet e shiritit për public.html mbajnë variantin ?r16 */
    links.forEach(function (a) { var h = a.getAttribute('href') || ''; if (/public\.html/.test(h) && !new RegExp('[?&]' + rp + '=').test(h)) { var u = new URL(h, location.href); u.searchParams.set(rp, rv); if (!u.searchParams.get('loc')) u.searchParams.set('loc', LOC); a.setAttribute('href', u.href); } });
    if (rp === 'r17') { var K7 = R17[LOC], sos = document.querySelector('.m-top .ng-sos-top'); if (sos && sos.textContent !== K7.sos) sos.textContent = K7.sos;
      var hl = links.filter(function (a) { return /#help/.test(a.getAttribute('href') || ''); })[0], lb = hl && hl.querySelector('.tab-label'); if (lb && lb.textContent !== K7.help) lb.textContent = K7.help; }
    if (rp !== 'r16') return;
    var ab = nav.querySelector('[data-v135-abroad]');
    if (!ab) { var help = links.filter(function (a) { return /#help/.test(a.getAttribute('href') || ''); })[0]; if (!help) return;
      ab = document.createElement('a'); ab.setAttribute('href', '#s-dia'); ab.setAttribute('data-v135-abroad', '');
      ab.innerHTML = '<svg class="ng-pwa-ico" viewBox="0 0 24 24" aria-hidden="true"><circle fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8" cx="12" cy="12" r="9"></circle><path fill="none" stroke="currentColor" stroke-width="1.5" d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"></path></svg><span class="tab-label">' + esc(R16[LOC].abroad) + '</span>';
      nav.insertBefore(ab, help); }
    var onAbroad = /^#s-(dia|von)/.test(location.hash);
    if (onAbroad && (ab.getAttribute('aria-current') !== 'page' || nav.querySelectorAll('a[aria-current]').length > 1)) { nav.querySelectorAll('a[aria-current]').forEach(function (x) { if (x !== ab) x.removeAttribute('aria-current'); }); if (ab.getAttribute('aria-current') !== 'page') ab.setAttribute('aria-current', 'page'); }
    if (!onAbroad && ab.hasAttribute('aria-current')) ab.removeAttribute('aria-current');
  }
  if (r17()) document.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-v135-tile17]'); if (t) window.__v135tile = t.getAttribute('href'); }, true);
  if (r16() || r17()) { new MutationObserver(function () { r16Dock(); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current'] }); addEventListener('hashchange', function () { setTimeout(r16Dock, 0); }); }
  var R15 = {
    sq: {
      gets: ['Të drejtat tuaja', 'Dokumentet që duhen', 'Konsultë me zyrën'], before: 'Anëtarësohuni para se t\'ju duhet ndihma.',
      yes: 'Asistencë', no: ['Jo sigurim', 'Jo ndihmë në rrugë'], limLabel: 'Çfarë është dhe çfarë nuk është',
      pilotOk: 'Anëtarësimi juaj është tashmë i vlefshëm.', pilotPay: 'Aktivizimi nuk kërkon pagesë të re.', close: 'Mbyll përgjigjen', pcta: 'Aktivizo ftesën'
    },
    mk: {
      gets: ['Вашите права', 'Потребни документи', 'Совет од канцеларија'], before: 'Зачленете се пред да ви затреба помош.',
      yes: 'Асистенција', no: ['Не е осигурување', 'Не е помош на пат'], limLabel: 'Што е и што не е',
      pilotOk: 'Вашето членство е веќе важечко.', pilotPay: 'Активирањето не бара ново плаќање.', close: 'Затвори го одговорот', pcta: 'Активирајте ја поканата'
    }
  };
  function r15Hero(v, six) {
    var X = R10[LOC], Z = R12[LOC], W = R14[LOC], V = R15[LOC], U = R16[LOC], join = 'member-join.html?loc=' + LOC + '&offer=synthetic', ic = function (n) { return '<span class="tile" data-icon="' + n + '" aria-hidden="true"></span>'; };
    document.documentElement.setAttribute('data-v135-r7', v);
    var gets = '<div class="v135-gets14" role="group">' + W.gets.map(function (g, i) {
      return '<button type="button" class="v135-get14" data-v135-get="' + i + '" aria-expanded="false" aria-controls="v135-get14-a">' + ic(g[0]) + '<span>' + esc(V.gets[i]) + '</span></button>';
    }).join('') + '</div><div id="v135-get14-a" class="v135-get14-a" role="status" hidden></div>';
    var demo = '<section class="v135-demo9" id="v135-demo9" aria-labelledby="v135-demo9-q"><p class="v135-demo9-tag"><span class="tag">' + esc(six ? U.tag : X.demoTag) + '</span></p>' +
      '<h2 id="v135-demo9-q">' + esc(six ? U.q : X.demoQ) + '</h2><ul>' + X.demoOk.map(function (x) { return '<li><span aria-hidden="true">✓</span> ' + esc(x) + '</li>'; }).join('') + '</ul>' +
      '<button type="button" class="v135-demo9-ask" data-v135-reveal data-v135-open="' + esc(X.demoAsk) + '" data-v135-close="' + esc(V.close) + '" aria-expanded="false" aria-controls="v135-demo9-a"><span class="v135-ask-t">' + esc(X.demoAsk) + '</span> <span aria-hidden="true">→</span></button>' +
      '<div id="v135-demo9-a" role="status" hidden><p class="v135-demo9-a">' + esc(Z.demoAns) + '</p></div></section>';
    var block = v === 'S'
      ? '<p class="v135-before15">' + esc(V.before) + '</p><div class="v135-buy"><p class="v135-price"><b>' + esc(X.price) + '</b></p><a class="btn btn-pri" href="' + join + '" data-v135-cta>' + esc(X.cta) + '</a></div>'
      : '<div class="v135-actions"><a class="btn btn-pri" href="member-135.html?' + PILOT + '#aktiv" data-v135-cta>' + esc(V.pcta) + '</a></div>'; /* pronari: ftesa e njofton që anëtarësimi është paguar; pa shënim shtesë */
    var lim = '<ul class="v135-lim15" aria-label="' + esc(V.limLabel) + '"><li class="v135-lim15-yes"><span aria-hidden="true">✓</span> ' + esc(V.yes) + '</li>' +
      V.no.map(function (x) { return '<li><span aria-hidden="true">✕</span> ' + esc(x) + '</li>'; }).join('') + '</ul>';
    var tiles = '<ul class="v135-more11 v135-tiles14 v135-tiles15"><li><a href="#s-dia" data-v135-svc="dia">' + ic('people') + '<b>' + esc(W.dia) + '</b><small>' + esc(W.diaSub) + ' →</small></a></li>' +
      '<li><a href="#s-von" data-v135-svc="von">' + ic('flight') + '<b>' + esc(W.fly) + '</b><small>' + esc(W.flySub) + ' →</small></a></li></ul>';
    var later = X.qs.slice(1).map(function (d) {
      var det = d[3] ? (d[3][3]
        ? '<details class="v135-more8"><summary>' + esc(d[3][0]) + '</summary><div class="v135-demo10-in"><p class="v135-demo9-tag"><span class="tag">' + esc(X.demoTag) + '</span></p><p><b>' + esc(d[3][3].q) + '</b></p><ul class="v135-ok10">' + d[3][3].ok.map(function (x) { return '<li><span aria-hidden="true">✓</span> ' + esc(x) + '</li>'; }).join('') + '</ul><p class="v135-demo9-a">' + esc(d[3][3].ans) + '</p></div></details>'
        : '<details class="v135-more8"><summary>' + esc(d[3][0]) + '</summary><div><ul class="v135-docs">' + d[3][1].map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul><p class="hint">' + esc(d[3][2]) + '</p></div></details>') : '';
      return '<details class="v135-q8" name="v135q9"><summary>' + ic(d[0]) + '<b>' + esc(d[1]) + '</b></summary><div><p class="v135-ans">' + esc(d[2]) + '</p>' + det +
        '<p class="v135-door-links">' + d[4].map(function (l) { return '<a href="' + l[1] + '">' + esc(l[0]) + ' →</a>'; }).join('') + '</p></div></details>';
    }).join('');
    if (six) return '<header class="public-intro pilot-value-hero v135" data-v135="entry" data-v135-r15="' + v + '" data-v135-r16="' + v + '">' +
      '<h1 id="h" tabindex="-1" class="display">' + esc(X.h1) + '</h1>' + gets + demo +
      '<section class="v135-sell9">' + block + lim + '</section>' +
      '<div class="v135-qs8 v135-qs9 v135-later12">' + later + '</div></header>'; /* pronari: garancia tregohet më vonë; këtu do dilte në pamjen e parë */
    return '<header class="public-intro pilot-value-hero v135" data-v135="entry" data-v135-r15="' + v + '">' +
      '<p class="v135-top12"><a href="tel:112" class="v135-sos12">' + esc(Z.sos) + '</a><a href="' + HELP + '" data-urgent class="v135-guide12">' + esc(Z.urgent) + ' →</a></p>' +
      '<h1 id="h" tabindex="-1" class="display">' + esc(X.h1) + '</h1>' + gets + demo +
      '<section class="v135-sell9">' + block + lim + '</section>' + tiles + '<p class="v135-links7"><a href="#guidance" data-v135-all>' + esc(X.incl) + ' →</a></p>' +
      '<div class="v135-qs8 v135-qs9 v135-later12">' + later + '</div><p class="v135-fine">' + esc(X.fine) + '</p></header>';
  }
  /* ---------- Ballina e pilotit (brenda guaskës së Gemini-t, pilot-public.js) ---------- */
  function hero() { syncLoc();
    var sv = new URLSearchParams(location.search).get('shitje'); if (sv && SALE.sq[sv]) return saleHero(sv);
    var rv = r3v(); if (rv) return r3Hero(rv);
    var r4 = r4v(); if (r4) return r4Hero(r4);
    var r5 = r5v(); if (r5) return r5Hero(r5);
    var r6 = r6v(); if (r6) return r6Hero(r6);
    var r7 = r7v(); if (r7) return r7Hero(r7);
    var r8 = r8v(); if (r8) return r8Hero(r8);
    var r9 = r9v(); if (r9) return r9Hero(r9);
    if (r17()) return r17Hero(r17());
    if (r16()) return r15Hero(r16(), true);
    if (r15()) return r15Hero(r15());
    if (r14()) return r14Hero(r14());
    if (r12()) return r12Hero(r12());
    var r10 = r10v(); if (r10) return r10Hero(r10);
    return '<header class="public-intro pilot-value-hero v135" data-v135="entry">' + urgent() +
      '<h1 id="h" tabindex="-1" class="display">' + esc(T.h1) + '</h1><p class="v135-sub">' + T.sub + '</p>' +
      '<div class="v135-actions"><a class="btn btn-pri" href="member-135.html?' + PILOT + '#aktiv" data-v135-cta>' + esc(T.cta) + '</a>' +
      '<a class="btn" href="#demo" data-v135-demo>' + esc(T.demo) + '</a></div>' +
      '<figure class="card v135-office v135-example"><figcaption><span class="tag">' + esc(T.exLabel) + '</span></figcaption><blockquote>' + esc(T.exText) + '</blockquote><p class="hint">' + esc(T.exMeta) + '</p></figure>' + summary() + '</header>';
  }
  var demoStep = 0;
  function demo() { syncLoc();
    var s = demoStep === 0 && r3v() ? R3[LOC].demo1 : T.demoSteps[demoStep];
    return '<article class="v135" data-v135="demo">' + synth() + '<h1 id="h" tabindex="-1" class="page">' + esc(T.demoTitle) + '</h1>' +
      '<p class="v135-progress">' + esc(T.step.replace('%1', demoStep + 1)) + '</p>' +
      '<section class="card v135-office"><h2>' + esc(s[0]) + '</h2><p>' + esc(s[1]) + '</p></section>' +
      '<div class="v135-steps">' + (demoStep > 0 ? '<button class="btn" type="button" data-v135-prev>' + esc(T.prev) + '</button>' : '') +
      (demoStep < 3 ? '<button class="btn btn-pri" type="button" data-v135-next>' + esc(T.next) + '</button>' : '<a class="btn btn-pri" href="#entry" data-v135-done>' + esc(T.close) + '</a>') + '</div></article>';
  }
  function bindDemo(main, rerender) {
    if (main.__v135) return; main.__v135 = true;
    main.addEventListener('toggle', function (e) {
      var d = e.target; if (!d.matches || !d.matches('details[name="v135q9"]') || !d.open) return;
      main.querySelectorAll('details[name="v135q9"][open]').forEach(function (o) { if (o !== d) o.open = false; });
    }, true);
    main.addEventListener('click', function (e) {
      var dc = e.target.closest('[data-v135-dia-c],[data-v135-dia-w]');
      if (dc) { if (dc.hasAttribute('data-v135-dia-c')) { dia.c = +dc.getAttribute('data-v135-dia-c'); dia.w = null; } else dia.w = dc.getAttribute('data-v135-dia-w');
        var art = main.querySelector('[data-v135-r11dia]'); if (art) { var tmp = document.createElement('div'); tmp.innerHTML = diaView(); art.replaceWith(tmp.firstChild); if (window.Radha && window.Radha.hydrate) window.Radha.hydrate(main);
          var f = main.querySelector(dc.hasAttribute('data-v135-dia-c') ? '[data-v135-dia-w]' : '#v135-dia-res'); if (f) { if (!f.matches('button')) f.setAttribute('tabindex', '-1'); f.focus({ preventScroll: false }); }
          if (r17() && dia.w) { var rs = main.querySelector('#v135-dia-res'); announce(((rs && rs.innerText) || '').replace(/\s+/g, ' ').trim().slice(0, 300)); } } return; }
      var gt = e.target.closest('[data-v135-get]');
      if (gt && window.V135R14) { var ans = document.getElementById('v135-get14-a'), was = gt.getAttribute('aria-expanded') === 'true';
        main.querySelectorAll('[data-v135-get]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
        if (was) { ans.hidden = true; return; } var g = window.V135R14()[+gt.getAttribute('data-v135-get')];
        ans.innerHTML = '<p>' + esc(g[2]) + '</p><p class="v135-door-links"><a href="' + g[3] + '">' + esc(window.V135R14more()) + ' →</a></p>'; ans.hidden = false; gt.setAttribute('aria-expanded', 'true'); return; }
      var rv = e.target.closest('[data-v135-reveal]');
      if (rv) { var a = document.getElementById('v135-demo9-a'); var open = rv.getAttribute('aria-expanded') !== 'true'; rv.setAttribute('aria-expanded', String(open)); a.hidden = !open; var at = rv.querySelector('.v135-ask-t'); if (at && rv.hasAttribute('data-v135-close')) at.textContent = rv.getAttribute(open ? 'data-v135-close' : 'data-v135-open'); return; }
      var td = e.target.closest('[data-v135-todemo]');
      if (td) { e.preventDefault(); var dm = document.getElementById('v135-demo9'); if (dm) { dm.scrollIntoView({ block: 'center' }); var b = dm.querySelector('[data-v135-reveal]'); if (b) b.focus({ preventScroll: true }); } return; }
      var j = e.target.closest('[data-v135-jump]');
      if (j) { e.preventDefault(); var hd = document.getElementById('v135-g-' + j.getAttribute('data-v135-jump')); if (hd) { hd.setAttribute('tabindex', '-1'); hd.scrollIntoView({ block: 'start' }); hd.focus({ preventScroll: true }); } return; }
      var t = e.target.closest('[data-v135-next],[data-v135-prev]'); if (!t) return;
      demoStep += t.hasAttribute('data-v135-next') ? 1 : -1; rerender();
      focusEl(main.querySelector(t.hasAttribute('data-v135-next') ? '[data-v135-next],[data-v135-done]' : '[data-v135-prev],[data-v135-next]'));
      announce(T.step.replace('%1', demoStep + 1));
    });
  }
  function resetDemo() { demoStep = 0; }

  /* ---------- Rrjedha e anëtarit (member-135.html, guaska e Gemini-t) ---------- */
  var st = { asked: false, sent: false, med: false, ans: 0, gc: [false, false] }, from = null;
  try { Object.assign(st, JSON.parse(sessionStorage.getItem('v135-state') || '{}')); } catch (e) { /* prototip */ }
  function save() { try { sessionStorage.setItem('v135-state', JSON.stringify(st)); } catch (e) { /* prototip */ } }
  // Si shiriti PWA i Gemini-t: në faqet e anëtarit seksioni aktiv është «Llogaria» / «Сметка».
  function markNav() {
    var nav = document.querySelector('.m-top-nav'); if (!nav) return;
    var L = LOC === 'mk' ? ['Почетна', 'Услуги', R17.mk.help, 'Сметка'] : ['Ballina', 'Shërbimet', R17.sq.help, 'Llogaria'];
    var base = 'public.html?pilot=shkup&loc=' + LOC;
    var items = [[base + '#entry', 'house'], [base + '#guidance', 'cases'], [base + '#help', 'help'], ['member-135.html?pilot=shkup&loc=' + LOC + '#aktiv', 'person']];
    nav.setAttribute('aria-label', LOC === 'mk' ? 'Главна навигација' : 'Navigimi kryesor');
    nav.innerHTML = items.map(function (it, i) { return '<a href="' + it[0] + '" data-icon="' + it[1] + '"' + (i === 3 ? ' aria-current="page"' : '') + '>' + esc(L[i]) + '</a>'; }).join('');
    if (window.Radha && window.Radha.hydrate) window.Radha.hydrate(nav);
  }
  function syncMemberDock() {
    var nav = document.querySelector('nav.ng-pwa-dock'); if (!nav) return;
    var lb = nav.querySelector('a[href*="#help"] .tab-label');
    if (lb && lb.textContent !== R17[LOC].help) lb.textContent = R17[LOC].help;
  }
  var back = function () { return '<p class="v135-m-backrow"><a class="v135-back" href="#aktiv">' + esc(T.back) + '</a></p>'; };
  function mItems(list) {
    return '<ul class="v135-items">' + list.map(function (i) {
      var tone = i[0] === '✓' ? 'ok' : i[0] === '?' ? 'warn' : 'miss';
      return '<li class="v135-item-' + tone + '"><span class="v135-mark v135-mark-' + tone + '" aria-hidden="true">' + esc(i[0]) + '</span><span class="v135-item-body"><span class="v135-state">' + esc(i[1]) + '</span><span class="v135-item-desc">' + esc(i[2]) + '</span></span></li>';
    }).join('') + '</ul>';
  }
  var R = {
    aktiv: function () {
      return '<section class="v135-m-stage v135-m-aktiv-stage" aria-labelledby="h">' +
        '<div class="v135-m-stage-meta">' + synth() + '<p class="note note-ok v135-activated" role="status">' + esc(T.activated) + '</p></div>' +
        '<h1 id="h" tabindex="-1" class="page">' + esc(T.turnTitle) + '</h1>' +
        '<p class="card v135-you v135-m-turn"><b>' + esc(T.turnNone) + '</b></p>' +
        '<div class="v135-m-office-bar"><p class="v135-office-state"><span class="v135-dot ' + (OPEN ? 'open' : 'closed') + '" aria-hidden="true"></span><span>' + esc(OPEN ? T.officeOpen : T.officeClosed) + '</span></p></div>' +
        '</section>' +
        '<div class="v135-m-picker">' + shelf(true) + '</div>' +
        '<section class="v135-m-idcard" aria-label="IDA"><div class="v135-m-idtop" aria-hidden="true"><span class="v135-m-idmark">IDA</span><span class="v135-m-iddot"></span></div><p class="v135-m-idbody">' + T.active + '</p><p class="hint v135-m-idfoot">' + esc(T.family) + '</p></section>' +
        '<section class="v135-m-docs-panel" aria-labelledby="v135-m-docs-t"><h2 id="v135-m-docs-t">' + esc(T.docsTitle) + '</h2><ul class="v135-docs">' + T.docs.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul></section>';
    },
    oferta: function () {
      var check = '<section class="v135-m-picker v135-m-check" aria-labelledby="v135-off-t"><div class="v135-m-tag-wrap"><h2 id="v135-off-t" class="v135-m-tag-h">' + esc(T.offIntro) + '</h2></div><div class="card v135-m-checklist">' + mItems(T.offItems) + '</div><p class="v135-m-callout"><b>' + esc(T.offQ) + '</b></p><p class="hint v135-m-note">' + esc(T.offL) + '</p></section>';
      if (!st.asked) {
        return back() +
          '<section class="v135-m-stage" aria-labelledby="h">' + synth() + '<h1 id="h" tabindex="-1" class="page">' + esc(T.offTitle) + '</h1>' +
          '<section class="card v135-office v135-ask"><h2>' + esc(T.askTitle) + '</h2><button class="btn btn-pri" type="button" data-ask>' + esc(T.ask) + '</button><p class="hint">' + esc(T.askNote) + '</p></section></section>' +
          check;
      }
      return back() +
        '<section class="v135-m-stage" aria-labelledby="h">' + synth() + '<h1 id="h" tabindex="-1" class="page">' + esc(T.offTitle) + '</h1>' +
        '<section class="card v135-office v135-m-rec" aria-labelledby="rec-t"><h2 id="rec-t" tabindex="-1">' + esc(T.recTitle) + '</h2><p class="v135-m-status-bar" role="status"><span class="v135-m-sdot" aria-hidden="true"></span><span>' + esc(T.recNow) + '</span></p><h3>' + esc(T.recNext) + '</h3><ol class="v135-timeline">' + T.rec.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ol><p class="hint">' + esc(T.recNoSla) + '</p></section></section>' +
        '<section class="card v135-m-ans" data-ans-active="' + st.ans + '">' + synth() + '<h2 id="ans-t">' + esc(T.ansTitle) + '</h2><div class="v135-tabs" role="tablist" aria-labelledby="ans-t">' + T.ansTabs.map(function (t, i) { return '<button type="button" role="tab" id="tab-' + i + '" aria-controls="ans-p" aria-selected="' + (st.ans === i) + '" tabindex="' + (st.ans === i ? '0' : '-1') + '" data-ans="' + i + '">' + esc(t) + '</button>'; }).join('') + '</div><p id="ans-p" class="v135-m-ans-panel" role="tabpanel" aria-labelledby="tab-' + st.ans + '">' + esc(T.ans[st.ans]) + '</p></section>' +
        check;
    },
    dosja: function () {
      var hist = (st.sent ? [T.histSent] : []).concat(T.hist);
      return back() +
        '<section class="v135-m-stage" aria-labelledby="h">' +
        '<div class="v135-m-stage-meta">' + synth() + '<p class="v135-m-chip-wrap"><span class="v135-chip ' + (st.sent ? 'office' : 'you') + '" role="status">' + esc(st.sent ? T.chipOffice : T.chipYou) + '</span></p></div>' +
        '<h1 id="h" tabindex="-1" class="page">' + esc(T.fileTitle) + '</h1>' +
        '<p class="v135-m-filesummary">' + esc(st.sent ? T.fileCame2 : T.fileCame) + '<br><b>' + esc(st.sent ? T.fileMiss2 : T.fileMiss) + '</b></p>' +
        (st.sent ? '' : '<p class="v135-gap"><button class="btn btn-pri" type="button" data-send>' + esc(T.send) + '</button></p>') +
        '</section>' +
        '<section class="v135-m-picker v135-m-dates-wrap"><dl class="v135-dates">' + T.dates.map(function (d, i) { return '<div class="v135-date-item v135-date-' + i + (i === 0 && st.sent ? ' v135-date-done' : '') + '"><dt>' + esc(d[0]) + '</dt><dd>' + esc(i === 0 && st.sent ? T.dateDone : d[1]) + '</dd></div>'; }).join('') + '</dl></section>' +
        '<section class="v135-m-hist-wrap" aria-labelledby="v135-hist-t"><h2 id="v135-hist-t">' + esc(T.histTitle) + '</h2><ol class="v135-history">' + hist.map(function (h, idx) { return '<li class="card v135-office' + (st.sent && idx === 0 ? ' v135-m-hist-you' : '') + '"><p class="hint">' + esc(h[0]) + '</p><p>' + esc(h[1]) + '</p></li>'; }).join('') + '</ol></section>';
    },
    lendimi: function () {
      return back() +
        '<section class="v135-m-stage" aria-labelledby="h">' + synth() + '<h1 id="h" tabindex="-1" class="page">' + esc(T.injTitle) + '</h1></section>' +
        '<section class="v135-m-picker"><div class="card v135-m-checklist">' + mItems(T.inj) + '</div></section>' +
        '<section class="v135-m-panel"><p class="v135-m-panel-lead"><b>' + esc(T.injDoc) + '</b></p><p class="hint v135-m-panel-foot">' + esc(T.injL) + '</p></section>';
    },
    ndermjetesim: function () {
      return back() +
        '<section class="v135-m-stage" aria-labelledby="h">' + synth() + '<h1 id="h" tabindex="-1" class="page">' + esc(T.medTitle) + '</h1>' +
        '<p class="v135-m-lead">' + esc(T.med) + '</p>' +
        (st.med ? '<p class="note note-ok v135-m-med-ok" role="status">' + esc(T.medDone) + '</p>' : '<p class="v135-gap"><button class="btn" type="button" data-med>' + esc(T.medBtn) + '</button></p>') +
        '</section>';
    },
    's-07': function () { return sheet('07', true); }, 's-05': function () { return sheet('05', true); }, 's-09': function () { return sheet('09', true); },
    's-von': function () { return sheet('von', true); }, 's-dia': function () { return sheet('dia', true); },
    greencard: function () {
      return back() +
        '<section class="v135-m-stage" aria-labelledby="h">' + synth() + '<h1 id="h" tabindex="-1" class="page">' + esc(T.gcTitle) + '</h1><p class="v135-m-lead">' + esc(T.gcIntro) + '</p>' +
        '<p class="card v135-you v135-m-safety"><b>' + esc(T.gcSafety) + '</b></p></section>' +
        '<section class="card v135-m-gc-info"><p>' + esc(T.gcCollect) + '</p><p class="v135-m-gc-office">' + esc(T.gcOffice) + '</p></section>' +
        '<section class="v135-m-picker"><fieldset class="card v135-consents"><legend><b>' + esc(T.gcConsTitle) + '</b></legend><div class="v135-m-consent-list">' + T.gcCons.map(function (c, i) { return '<label class="v135-consent"><input type="checkbox" data-gc="' + i + '"' + (st.gc[i] ? ' checked' : '') + '><span class="v135-consent-body"><b>' + esc(c[0]) + '</b><span class="hint">' + esc(c[1]) + '</span></span></label>'; }).join('') + '</div><p class="hint v135-m-note">' + esc(T.gcConsNote) + '</p></fieldset></section>' +
        '<p class="hint v135-m-foot-note">' + esc(T.gcL) + '</p>';
    }
  };
  function memberMount(main) {
    function route(keepFocus) {
      var id = location.hash.slice(1); if (!R[id]) id = 'aktiv';
      main.innerHTML = '<div class="v135" data-v135="' + id + '">' + R[id]() + '</div>';
      markNav(id); syncMemberDock(); save();
      if (window.Radha && window.Radha.hydrate) window.Radha.hydrate(main);
      document.title = main.querySelector('h1').textContent + ' · ' + T.mtitle;
      if (keepFocus) return;
      if (id === 'aktiv' && from) { var a = main.querySelector('a[href="#' + from + '"]'); from = null; if (a) { a.focus(); return; } }
      if (location.hash) focusEl(main.querySelector('h1'));
    }
    if (!document.body.__v135mdock) {
      document.body.__v135mdock = true;
      new MutationObserver(function () { syncMemberDock(); }).observe(document.body, { childList: true, subtree: true });
    }
    function pick(i) { st.ans = i; route(true); focusEl(document.getElementById('tab-' + st.ans)); }
    main.addEventListener('change', function (e) {
      var c = e.target.closest('[data-gc]'); if (!c) return;
      st.gc[+c.getAttribute('data-gc')] = c.checked; save();
    });
    main.addEventListener('keydown', function (e) {
      var tab = e.target.closest('[data-ans]'); if (!tab) return;
      var n = T.ansTabs.length, i = +tab.getAttribute('data-ans');
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); pick((i + 1) % n); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); pick((i - 1 + n) % n); }
      else if (e.key === 'Home') { e.preventDefault(); pick(0); } else if (e.key === 'End') { e.preventDefault(); pick(n - 1); }
    });
    main.addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest('[data-ans]')) { pick(+t.closest('[data-ans]').getAttribute('data-ans')); return; }
      var pay = t.closest('[data-v135-pay]'); if (pay) { st.pay = st.pay || {}; st.pay[pay.getAttribute('data-v135-pay')] = true; route(true); announce(GROUPS[LOC].asked); focusEl(main.querySelector('[role="status"]')); return; }
      var go = t.closest('a[href="#aktiv"]'); if (go) from = location.hash.slice(1);
      if (t.closest('[data-ask]')) { st.asked = true; route(true); focusEl(document.getElementById('rec-t')); announce(T.recNow); }
      else if (false) { st.ans = +t.closest('[data-ans]').getAttribute('data-ans'); route(true); focusEl(document.getElementById('tab-' + st.ans)); }
      else if (t.closest('[data-send]')) { st.sent = true; route(true); announce(T.sent); focusEl(main.querySelector('.v135-chip')); }
      else if (t.closest('[data-med]')) { st.med = true; route(true); announce(T.medDone); focusEl(main.querySelector('[role="status"]')); }
    });
    window.addEventListener('hashchange', function () { syncLoc(); route(false); });
    window.RadhaRerender = function () { syncLoc(); route(true); };
    route(!location.hash);
  }

  window.V135 = { r17: r17, helpView: helpView, backLink: function () { syncLoc(); var b = r17Back(); return '<p><a class="v135-back" href="' + b.href + '">' + esc(b.label) + '</a></p>'; }, sheet: sheet, shelf: shelf, serviceStates: SVC.map(function (x) { return 's-' + x.id; }), get T() { syncLoc(); return T; }, get LOC() { return LOC; }, hero: hero, demo: demo, bindDemo: bindDemo, resetDemo: resetDemo, memberMount: memberMount, help: HELP };
})();
