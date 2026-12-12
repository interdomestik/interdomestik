(function () {
  'use strict';

  var R = window.Radha;
  var M = window.RadhaMatrix;
  var app = document.getElementById('agent-workspace');
  var communicationCopy = {
    'Gjendja e ruajtur nuk u lexua.': ['Saved data could not be read.', 'Зачуваните податоци не можеа да се прочитаат.'],
    'Po shfaqet gjendja e lexuar më parë.': ['Showing the previously loaded data.', 'Се прикажуваат претходно вчитаните податоци.'],
    'Provo leximin përsëri': ['Try reading again', 'Обидете се повторно да вчитате'],
    'Ruajtja nuk u konfirmua. Provoni përsëri.': ['Saving was not confirmed. Try again.', 'Зачувувањето не е потврдено. Обидете се повторно.'],
    'Gjendja e kontaktit': ['Contact status', 'Статус на контактот'],
    'Si komunikuat?': ['How did you make contact?', 'Како стапивте во контакт?'],
    'Zgjidhni kanalin': ['Choose a channel', 'Изберете канал'],
    'Çfarë u komunikua?': ['What was communicated?', 'Што беше соопштено?'],
    'Afati i ri i ndjekjes (opsional)': ['New follow-up date (optional)', 'Нов датум за следење (по избор)'],
    'Shënimi ruhet për këtë profil në këtë shfletues.': ['This note is saved for this profile in this browser.', 'Белешката се зачувува за овој профил во овој прелистувач.'],
    'Ruaj ndjekjen': ['Save follow-up', 'Зачувајте го следењето'],
    'Ndjekja': ['Follow-up', 'Следење'],
    'Historiku i komunikimit': ['Communication history', 'Историја на комуникацијата'],
    'Afati i ndjekjes': ['Follow-up date', 'Датум за следење'],
    'Asnjë komunikim i regjistruar.': ['No contact has been recorded.', 'Нема евидентирана комуникација.'],
    'Asnjë rezultat me këta filtra.': ['No results for these filters.', 'Нема резултати за овие филтри.'],
    'I ri': ['New', 'Нов'],
    'U kontaktua': ['Contacted', 'Контактиран'],
    'Pret përgjigje': ['Awaiting a response', 'Чека одговор'],
    'I mbyllur': ['Closed', 'Затворен'],
    'Telefon': ['Phone', 'Телефон'],
    'Në zyrë': ['In the office', 'Во канцеларија'],
    'Gjendja e ndjekjes së shërbimit nuk u lexua. Hapni ndjekjen për ta kontrolluar.': [
      'The service follow-up status could not be read. Open the follow-up to check it.',
      'Статусот на следењето не може да се прочита. Отворете го следењето за да го проверите.'
    ],
    'Ndjekjet në CRM': ['CRM follow-ups', 'Следења во CRM'],
    'Rezultatet': ['Results', 'Резултати'],
    'nga': ['of', 'од'],
    'Faqja': ['Page', 'Страница'],
    'Faqet e anëtarëve': ['Member pages', 'Страници со членови'],
    'Faqja e mëparshme': ['Previous page', 'Претходна страница'],
    'Faqja tjetër': ['Next page', 'Следна страница'],
    'Për': ['For', 'За'],
    'Afati': ['Due date', 'Рок'],
    'Gjendja': ['Status', 'Статус'],
    'Veprimi': ['Action', 'Дејство'],
    'Hap ndjekjen e shërbimit': ['Open service follow-up', 'Отворете го следењето'],
    'Kontrollo ndjekjen e shërbimit': ['Check service follow-up', 'Проверете го следењето'],
    'Rihap ndjekjen': ['Reopen follow-up', 'Повторно отворете го следењето'],
    'Përfundo ndjekjen': ['Complete follow-up', 'Завршете го следењето'],
    'Rihap': ['Reopen', 'Отворете повторно'],
    'Përfundo': ['Complete', 'Завршете'],
    'Rezultat i pakonfirmuar': ['Unconfirmed result', 'Непотврден резултат'],
    'E përfunduar': ['Completed', 'Завршено'],
    'E hapur': ['Open', 'Отворено'],
    'Prova e fundit e kontaktit': ['Last contact attempt', 'Последен обид за контакт'],
    'Ndjekje të hapura': ['Open follow-ups', 'Отворени следења'],
    'Të përfunduara': ['Completed', 'Завршени'],
    'Klientë potencialë': ['Leads', 'Потенцијални клиенти'],
    'Klientët potencialë': ['Leads', 'Потенцијални клиенти'],
    'Dosje të lidhura': ['Linked cases', 'Поврзани предмети'],
    'Dosjet e lidhura': ['Linked cases', 'Поврзани предмети'],
    'Për konfirmim': ['Awaiting confirmation', 'Чека потврда'],
    'Radha e shërbimit': ['Service queue', 'Работна листа за услуги'],
    'Ndjekjet e mia': ['My follow-ups', 'Мои следења'],
    'Filtri i ndjekjeve': ['Follow-up filter', 'Филтер за следењата'],
    'Të hapura dhe për kontroll': ['Open and to be checked', 'Отворени и за проверка'],
    'Të gjitha': ['All', 'Сите'],
    'Ndjekja u përfundua.': ['Follow-up was completed.', 'Следењето е завршено.'],
    'Ndjekja u rihap.': ['Follow-up was reopened.', 'Следењето е повторно отворено.'],
    'Zgjidhni kanalin, shkruani shënimin dhe kontrolloni afatin nëse e keni vendosur.': [
      'Choose a channel, write a note and check the date if you entered one.',
      'Изберете канал, внесете белешка и проверете го датумот ако сте го внесле.'
    ],
    'Komunikimi u regjistrua.': ['Contact was recorded.', 'Комуникацијата е евидентирана.'],
    'Gjendja e kontaktit u ruajt.': ['Contact status was saved.', 'Статусот на контактот е зачуван.'],
    'Kujtesë për aktivizimin': ['Activation reminder', 'Потсетник за активирање'],
    'Përgjigjuni pyetjes për hyrjen': ['Answer the sign-in question', 'Одговорете на прашањето за најава'],
    'Kontrolloni orarin e kontaktit': ['Check the contact time', 'Проверете го времето за контакт'],
    'Referenca': ['Reference', 'Референца'],
    'Burimi': ['Source', 'Извор'],
    'Kërkesë për informacion': ['Information request', 'Барање за информации'],
    'Kërkesë e përcjellë nga zyra': ['Request forwarded by the office', 'Барање препратено од канцеларијата'],
    'Shpjegoni si funksionon hyrja me ftesë.': ['Explain how invitation-based sign-in works.', 'Објаснете како функционира најавата со покана.'],
    'Prisni që personi të konfirmojë një kohë kontakti.': ['Wait for the person to confirm a suitable time.', 'Почекајте лицето да потврди соодветно време за контакт.'],
    'Kthehu te klientët potencialë': ['Back to leads', 'Назад кон потенцијалните клиенти'],
    'Përditësimi i miratuar nuk u lexua.': ['The approved update could not be read.', 'Одобреното ажурирање не може да се прочита.'],
    'Përditësimi i planifikuar': ['Scheduled update', 'Планирано ажурирање'],
    'Në shqyrtim': ['Under review', 'Во разгледување'],
    'Pret dokument': ['Awaiting a document', 'Чека документ'],
    'Presim palën tjetër': ['Awaiting the other party', 'Се чека другата страна'],
    'Mbyllur': ['Closed', 'Затворено'],
    'Hapi i radhës': ['Next step', 'Следен чекор'],
    'Zyra po shqyrton dosjen. Data e përditësimit të radhës shfaqet më sipër.': [
      'The office is reviewing the case. The date of the next update is shown above.',
      'Канцеларијата го разгледува предметот. Датумот на следното ажурирање е прикажан погоре.'
    ],
    'Zyra pret dokumentin e kërkuar nga anëtarja.': [
      'The office is waiting for the requested document from the member.', 'Канцеларијата го чека побараниот документ од членката.'
    ],
    'Zyra po shqyrton dokumentet e paraqitura.': [
      'The office is reviewing the submitted documents.', 'Канцеларијата ги разгледува поднесените документи.'
    ],
    'Zyra do të japë përditësimin e radhës.': [
      'The office will provide the next update.', 'Канцеларијата ќе го даде следното ажурирање.'
    ],
    'Asnjë veprim për agjentin.': ['No action for the agent.', 'Нема дејство за агентот.'],
    'Kategoria': ['Category', 'Категорија'],
    'Kërko sipas kategorisë ose referencës': ['Search by category or reference', 'Пребарајте по категорија или референца'],
    'Të gjitha gjendjet': ['All statuses', 'Сите статуси'],
    'Aksident me veturë': ['Vehicle accident', 'Сообраќајна несреќа'],
    'Dëm në pronë': ['Property damage', 'Штета на имот'],
    'Bagazh i humbur': ['Lost luggage', 'Изгубен багаж'],
    'Lëndim në punë': ['Workplace injury', 'Повреда на работното место']
  };

  var serbianCopy = {
    "Gjendja e ruajtur nuk u lexua.": "Sačuvani podaci nisu učitani.",
    "Po shfaqet gjendja e lexuar më parë.": "Prikazani su prethodno učitani podaci.",
    "Provo leximin përsëri": "Pokušajte ponovo da učitate",
    "Ruajtja nuk u konfirmua. Provoni përsëri.": "Čuvanje nije potvrđeno. Pokušajte ponovo.",
    "Gjendja e kontaktit": "Status kontakta",
    "Si komunikuat?": "Kako ste stupili u kontakt?",
    "Zgjidhni kanalin": "Izaberite način kontakta",
    "Çfarë u komunikua?": "Šta je saopšteno?",
    "Afati i ri i ndjekjes (opsional)": "Novi rok za praćenje (opciono)",
    "Shënimi ruhet për këtë profil në këtë shfletues.": "Beleška se čuva za ovaj profil u ovom pregledaču.",
    "Ruaj ndjekjen": "Sačuvajte praćenje",
    "Ndjekja": "Praćenje",
    "Historiku i komunikimit": "Istorija komunikacije",
    "Afati i ndjekjes": "Rok za praćenje",
    "Asnjë komunikim i regjistruar.": "Nijedan kontakt nije zabeležen.",
    "Asnjë rezultat me këta filtra.": "Nema rezultata za izabrane filtere.",
    "I ri": "Nov",
    "U kontaktua": "Kontaktiran",
    "Pret përgjigje": "Čeka odgovor",
    "I mbyllur": "Zatvoren",
    "Telefon": "Telefon",
    "Në zyrë": "U kancelariji",
    "Gjendja e ndjekjes së shërbimit nuk u lexua. Hapni ndjekjen për ta kontrolluar.": "Status praćenja usluge nije učitan. Otvorite praćenje da biste ga proverili.",
    "Ndjekjet në CRM": "Praćenje u CRM-u",
    "Rezultatet": "Rezultati",
    "nga": "od",
    "Faqja": "Stranica",
    "Faqet e anëtarëve": "Stranice sa članovima",
    "Faqja e mëparshme": "Prethodna stranica",
    "Faqja tjetër": "Sledeća stranica",
    "Për": "Za",
    "Afati": "Rok",
    "Gjendja": "Status",
    "Veprimi": "Radnja",
    "Hap ndjekjen e shërbimit": "Otvorite praćenje usluge",
    "Kontrollo ndjekjen e shërbimit": "Proverite praćenje usluge",
    "Rihap ndjekjen": "Ponovo otvorite praćenje",
    "Përfundo ndjekjen": "Završite praćenje",
    "Rihap": "Ponovo otvorite",
    "Përfundo": "Završite",
    "Rezultat i pakonfirmuar": "Nepotvrđen ishod",
    "E përfunduar": "Završeno",
    "E hapur": "Otvoreno",
    "Prova e fundit e kontaktit": "Poslednji pokušaj kontakta",
    "Ndjekje të hapura": "Otvorena praćenja",
    "Të përfunduara": "Završena praćenja",
    "Klientë potencialë": "Potencijalni klijenti",
    "Klientët potencialë": "Potencijalni klijenti",
    "Dosje të lidhura": "Povezani predmeti",
    "Dosjet e lidhura": "Povezani predmeti",
    "Për konfirmim": "Čeka potvrdu",
    "Radha e shërbimit": "Red za usluge",
    "Ndjekjet e mia": "Moja praćenja",
    "Filtri i ndjekjeve": "Filter praćenja",
    "Të hapura dhe për kontroll": "Otvorena i za proveru",
    "Të gjitha": "Sva",
    "Ndjekja u përfundua.": "Praćenje je završeno.",
    "Ndjekja u rihap.": "Praćenje je ponovo otvoreno.",
    "Zgjidhni kanalin, shkruani shënimin dhe kontrolloni afatin nëse e keni vendosur.": "Izaberite način kontakta, unesite belešku i proverite rok ako ste ga naveli.",
    "Komunikimi u regjistrua.": "Kontakt je zabeležen.",
    "Gjendja e kontaktit u ruajt.": "Status kontakta je sačuvan.",
    "Kujtesë për aktivizimin": "Podsetnik za aktivaciju",
    "Përgjigjuni pyetjes për hyrjen": "Odgovorite na pitanje o prijavi",
    "Kontrolloni orarin e kontaktit": "Proverite vreme kontakta",
    "Referenca": "Referenca",
    "Burimi": "Izvor",
    "Kërkesë për informacion": "Zahtev za informacije",
    "Kërkesë e përcjellë nga zyra": "Zahtev koji je prosledila kancelarija",
    "Shpjegoni si funksionon hyrja me ftesë.": "Objasnite kako funkcioniše prijava putem poziva.",
    "Prisni që personi të konfirmojë një kohë kontakti.": "Sačekajte da osoba potvrdi vreme za kontakt.",
    "Kthehu te klientët potencialë": "Nazad na potencijalne klijente",
    "Përditësimi i miratuar nuk u lexua.": "Odobreno ažuriranje nije učitano.",
    "Përditësimi i planifikuar": "Planirano ažuriranje",
    "Në shqyrtim": "U razmatranju",
    "Pret dokument": "Čeka se dokument",
    "Presim palën tjetër": "Čeka se druga strana",
    "Mbyllur": "Zatvoreno",
    "Hapi i radhës": "Sledeći korak",
    "Zyra po shqyrton dosjen. Data e përditësimit të radhës shfaqet më sipër.": "Kancelarija razmatra predmet. Datum sledećeg ažuriranja prikazan je iznad.",
    "Zyra pret dokumentin e kërkuar nga anëtarja.": "Kancelarija čeka traženi dokument od članice.",
    "Zyra po shqyrton dokumentet e paraqitura.": "Kancelarija pregleda dostavljene dokumente.",
    "Zyra do të japë përditësimin e radhës.": "Kancelarija će pružiti sledeće informacije.",
    "Asnjë veprim për agjentin.": "Agent ne treba ništa da preduzme.",
    "Kategoria": "Kategorija",
    "Kërko sipas kategorisë ose referencës": "Pretražite po kategoriji ili referenci",
    "Të gjitha gjendjet": "Svi statusi",
    "Aksident me veturë": "Saobraćajna nezgoda",
    "Dëm në pronë": "Šteta na imovini",
    "Bagazh i humbur": "Izgubljen prtljag",
    "Lëndim në punë": "Povreda na radu",
    "Hapësira CRM / Pro": "Radni prostor CRM / Pro",
    "Anëtarët": "Članovi",
    "Klientët": "Klijenti",
    "Dosjet": "Predmeti",
    "Komisionet": "Provizije",
    "Cilësimet": "Podešavanja",
    "Cilësimet personale": "Lična podešavanja",
    "Emri": "Ime",
    "Aktive": "Aktivna",
    "Pret aktivizimin": "Čeka aktivaciju",
    "Anëtare aktive": "Aktivna članica",
    "Me ftesë": "Sa pozivnicom",
    "Kërko sipas emrit ose referencës": "Pretražite po imenu ili referenci",
    "Hapësira e agjentit": "Radni prostor agenta",
    "Sponsorët": "Sponzori",
    "Seksionet e agjentit": "Odeljci za agenta",
    "Nita Hasani · Shkup Qendër · Profil provë": "Nita Hasani · Skoplje, Centar · Probni profil",
    "Radha B · Prototip": "Radha B · Prototip",
    "Hapësira e agjentit nuk është në dispozicion": "Radni prostor agenta nije dostupan",
    "Pamja nuk është në dispozicion": "Prikaz nije dostupan",
    "Nuk keni qasje me këtë profil.": "Nemate pristup sa ovim profilom.",
    "Zgjidh një profil agjenti": "Izaberite profil agenta",
    "Kthehu te lista": "Nazad na spisak",
    "Kthehu te anëtarët": "Nazad na članove",
    "Kthehu te klientët": "Nazad na klijente",
    "Kthehu te dosjet e lidhura": "Nazad na povezane predmete",
    "Detaji i kontaktit": "Detalji kontakta",
    "Anëtarësia": "Članstvo",
    "Vlen deri më": "Važi do",
    "Kontakti i radhës": "Sledeći kontakt",
    "Hap profilin e anëtarit": "Otvorite profil člana",
    "Përditësimet në llogarinë e anëtares": "Ažuriranja na nalogu članice",
    "Kujtesë për ftesën e aktivizimit": "Podsetnik za pozivnicu za aktivaciju",
    "Përcillni vetëm kërkesën për kontakt nga zyra.": "Prosledite samo zahtev kancelarije za kontakt.",
    "Kontrolloni nëse ftesa është marrë.": "Proverite da li je pozivnica primljena.",
    "Këtu shfaqet vetëm përmbledhja që i lejohet agjentit.": "Ovde se prikazuje samo sažetak dostupan agentu.",
    "Llogaria e provës": "Probni nalog",
    "Email": "E-pošta",
    "Rikuperimi i fjalëkalimit": "Obnova lozinke",
    "Njoftimet e punës": "Poslovna obaveštenja",
    "Gjuha e njoftimeve": "Jezik obaveštenja",
    "Shqip": "Albanski",
    "Maqedonisht": "Makedonski",
    "Anglisht": "Engleski",
    "Kujtesa për afatet e ndjekjeve": "Podsetnici za rokove praćenja",
    "Preferencat ruhen në këtë shfletues për profilin provë.": "Podešavanja probnog profila čuvaju se u ovom pregledaču.",
    "Ruaj cilësimet": "Sačuvajte podešavanja",
    "Cilësimet u ruajtën.": "Podešavanja su sačuvana.",
    "Pamje e provës, vetëm për lexim.": "Probni prikaz samo za čitanje.",
    "Zgjidhni profilin e agjentit": "Izaberite profil agenta",
    "për të ruajtur një ndjekje.": "da biste sačuvali praćenje.",
    "Shuma prove për fazën pas hapjes së shitjeve.": "Probni iznosi za fazu posle početka prodaje.",
    "Periudha": "Period",
    "Të gjitha periudhat": "Svi periodi",
    "Nëntor 2026": "Novembar 2026.",
    "Dhjetor 2026": "Decembar 2026.",
    "Shuma e verifikuar": "Potvrđen iznos",
    "Shuma në pritje": "Iznos na čekanju",
    "Regjistri i komisioneve": "Evidencija provizija",
    "Muaji": "Mesec",
    "Shuma": "Iznos",
    "Verifikuar": "Potvrđeno",
    "Në pritje": "Na čekanju",
    "Agjenti": "Agent",
    "Profili i anëtares": "Profil članice",
    "Profili i klientes": "Profil klijentkinje",
    "Detaji i klientit potencial": "Detalji potencijalnog klijenta",
    "Dosja e autorizuar": "Predmet sa odobrenim pristupom",
    "Dosja pa qasje": "Predmet bez pristupa",
    "Dosja e një entiteti tjetër": "Predmet drugog pravnog lica"
  };

  function serbianLabel(source) {
    return R.locale === 'sr' && Object.hasOwn(serbianCopy, source) ? serbianCopy[source] : source;
  }

  function communicationLanguage() {
    return R.locale === 'sr' ? 'sr' : R.communicationLocale();
  }

  function copy(source) {
    var language = communicationLanguage();
    if (language === 'sr') return serbianLabel(source);
    if (language === 'sq' || !Object.hasOwn(communicationCopy, source)) return source;
    return communicationCopy[source][language === 'mk' ? 1 : 0];
  }

  var members = [
    { id: 'ANT-PROVE-031', name: 'Arta Krasniqi', status: 'Aktive', until: '2027-12-01', contact: 'Përditësimet në llogarinë e anëtares' },
    { id: 'ANT-PROVE-034', name: 'Besa Rama', status: 'Pret aktivizimin', until: '2027-11-30', contact: 'Kujtesë për ftesën e aktivizimit' }
  ];
  var clients = [
    { id: 'KLI-PROVE-031', name: 'Arta Krasniqi', status: 'Anëtare aktive', member: 'ANT-PROVE-031', next: 'Përcillni vetëm kërkesën për kontakt nga zyra.' },
    { id: 'KLI-PROVE-034', name: 'Besa Rama', status: 'Me ftesë', member: 'ANT-PROVE-034', next: 'Kontrolloni nëse ftesa është marrë.' }
  ];
  var leadStatus = ['I ri', 'U kontaktua', 'Pret përgjigje', 'I mbyllur'];
  var contactChannels = { telephone: 'Telefon', whatsapp: 'WhatsApp', email: 'Email', office: 'Në zyrë' };
  var leads = [
    { id: 'KON-PROVE-031', name: 'Dion Hoxha', status: 'I ri', date: '2026-11-30', source: 'Kërkesë për informacion', next: 'Shpjegoni si funksionon hyrja me ftesë.' },
    { id: 'KON-PROVE-034', name: 'Era Berisha', status: 'Pret përgjigje', date: '2026-12-02', source: 'Kërkesë e përcjellë nga zyra', next: 'Prisni që personi të konfirmojë një kohë kontakti.' }
  ];
  var cases = [
    { id: 'CLM-MK-2026-000142', category: 'Aksident me veturë', status: 'Pret dokument', next: 'Zyra pret dokumentin e kërkuar nga anëtarja.', date: '2026-12-03' },
    { id: 'CLM-MK-2026-000148', category: 'Dëm në pronë', status: 'Në shqyrtim', next: 'Zyra po shqyrton dokumentet e paraqitura.', date: '2026-12-02' },
    { id: 'CLM-MK-2026-000149', category: 'Bagazh i humbur', status: 'Presim palën tjetër', next: 'Zyra do të japë përditësimin e radhës.', date: '2026-12-07' },
    { id: 'CLM-MK-2025-000091', category: 'Lëndim në punë', status: 'Mbyllur', next: 'Asnjë veprim për agjentin.', date: '' }
  ];
  var tasks = [
    { id: 'NDJ-PROVË-031', title: 'Kujtesë për aktivizimin', subject: 'Besa Rama', date: '2026-11-28', href: '#anetar/ANT-PROVE-034', inService: true },
    { id: 'NDJ-PROVË-044', title: 'Përgjigjuni pyetjes për hyrjen', subject: 'Dion Hoxha', date: '2026-12-02', href: '#kontakt/KON-PROVE-031', leadId: 'KON-PROVE-031' },
    { id: 'NDJ-PROVË-047', title: 'Kontrolloni orarin e kontaktit', subject: 'Era Berisha', date: '2026-12-03', href: '#kontakt/KON-PROVE-034', leadId: 'KON-PROVE-034' }
  ];
  var commissionEntries = [
    { id: 'KOM-PROVE-018', month: '2026-11', status: 'Verifikuar', amount: 3 },
    { id: 'KOM-PROVE-019', month: '2026-11', status: 'Në pritje', amount: 2 },
    { id: 'KOM-PROVE-021', month: '2026-12', status: 'Në pritje', amount: 3 }
  ];
  var navigation = [
    ['crm', 'Hapësira CRM / Pro'],
    ['anetaret', 'Anëtarët'],
    ['klientet', 'Klientët'],
    ['kontaktet', 'Klientët potencialë'],
    ['dosjet', 'Dosjet'],
    ['komisionet', 'Komisionet'],
    ['cilesimet', 'Cilësimet']
  ];
  var screenTitles = {
    crm: 'Hapësira CRM / Pro',
    anetaret: 'Anëtarët',
    klientet: 'Klientët',
    kontaktet: 'Klientët potencialë',
    dosjet: 'Dosjet e lidhura',
    komisionet: 'Komisionet',
    cilesimet: 'Cilësimet personale'
  };
  var detailParents = { anetar: 'anetaret', klient: 'klientet', kontakt: 'kontaktet', dosje: 'dosjet' };
  var filters = { lists: {}, taskStatus: 'open', month: 'all' };
  var searchTimer;
  var memberPageSize = 50;

  function listFilter(section) {
    if (!filters.lists[section]) filters.lists[section] = { query: '', status: '', page: 1 };
    return filters.lists[section];
  }
  var stateKey;
  var model;
  var route;
  var profile;
  var allowed;
  var preview;
  var readFailed;
  var savedModels = new Map();
  var formDrafts = new Map();
  var sectionsWithSavedState = ['crm', 'kontaktet', 'kontakt', 'cilesimet'];

  function formDraftKey() {
    return [stateKey, route.section, route.id].join(':');
  }

  function formDraft() {
    return formDrafts.get(formDraftKey()) || {};
  }

  function readErrorNotice(hasPreviousState) {
    return '<div id="agent-local-read-error" class="note note-error" role="alert" lang="' + R.F.LANG[communicationLanguage()] + '"><div>' +
      '<p>' + copy('Gjendja e ruajtur nuk u lexua.') + '</p>' +
      (hasPreviousState ? '<p>' + copy('Po shfaqet gjendja e lexuar më parë.') + '</p>' : '') +
      '<button type="button" class="btn" id="agent-retry-read">' + copy('Provo leximin përsëri') + '</button></div></div>';
  }

  window.STATES = navigation.map(function (item) { return { id: item[0], label: item[1] }; }).concat([
    { id: 'anetar/ANT-PROVE-031', label: 'Profili i anëtares' },
    { id: 'klient/KLI-PROVE-031', label: 'Profili i klientes' },
    { id: 'kontakt/KON-PROVE-031', label: 'Detaji i klientit potencial' },
    { id: 'dosje/CLM-MK-2026-000142', label: 'Dosja e autorizuar' },
    { id: 'dosje/CLM-MK-2026-000201', label: 'Dosja pa qasje' },
    { id: 'dosje/CLM-KS-2026-000301', label: 'Dosja e një entiteti tjetër' }
  ]);

  function activeProfile() {
    try {
      if (sessionStorage.getItem('radha-matrix-ctx')) return M.getCtx();
    } catch (error) {
      return null;
    }
    return null;
  }

  function defaultModel() {
    return { followups: {}, leads: {}, contacts: {}, settings: { language: 'sq', reminders: true } };
  }

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function validDate(value) {
    if (typeof value !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
    var dateValue = new Date(value);
    return !Number.isNaN(dateValue.valueOf()) && dateValue.toISOString().slice(0, 10) === value;
  }

  function validContact(entry) {
    return isRecord(entry) && typeof entry.id === 'string' && typeof entry.channel === 'string' &&
      Object.hasOwn(contactChannels, entry.channel) && typeof entry.note === 'string' && Boolean(entry.note.trim()) &&
      entry.note.length <= 1000 && (entry.next === '' || validDate(entry.next)) &&
      typeof entry.at === 'string' && validDate(entry.at.slice(0, 10));
  }

  function readModel() {
    var empty = defaultModel();
    if (!allowed || preview) return empty;
    var raw = localStorage.getItem(stateKey);
    if (raw === null) return empty;
    var stored = JSON.parse(raw);
    if (!isRecord(stored)) throw new Error('Gjendja nuk u lexua.');
    var validators = {
      followups: function (items) { return Object.values(items).every(function (done) { return typeof done === 'boolean'; }); },
      leads: function (items) { return Object.values(items).every(function (status) { return leadStatus.includes(status); }); },
      contacts: function (items) { return Object.values(items).every(function (history) { return Array.isArray(history) && history.every(validContact); }); },
      settings: function (settings) {
        return (!Object.hasOwn(settings, 'language') || ['sq', 'mk', 'sr', 'en'].includes(settings.language)) &&
          (!Object.hasOwn(settings, 'reminders') || typeof settings.reminders === 'boolean');
      }
    };
    Object.keys(validators).forEach(function (section) {
      if (!Object.hasOwn(stored, section)) return;
      var value = stored[section];
      if (!isRecord(value) || !validators[section](value)) throw new Error('Gjendja nuk u lexua.');
      empty[section] = { ...empty[section], ...value };
    });
    return empty;
  }

  function validServiceAttempt(attempt) {
    return isRecord(attempt) && typeof attempt.createdAt === 'string' && Number.isFinite(Date.parse(attempt.createdAt)) &&
      (attempt.outcome === 'reached' || (attempt.outcome === 'no-answer' && validDate(attempt.nextDate)));
  }

  function serviceResult(task) {
    if (!task.inService || !allowed || preview) return { state: 'ready' };
    try {
      var shared = window.RadhaAgentOutcomes.readForAgent(task.id);
      var key = ['radha-agent-service:v1', profile.tenantId, profile.branchId, profile.userId].join(':');
      var raw;
      if (shared) {
        var attempt = shared.status ? { outcome: shared.status, nextDate: shared.confirmedDue } : null;
        try {
          raw = sessionStorage.getItem(key);
          var own = JSON.parse(raw)?.tasks?.[task.id];
          if (own?.staged?.sharedRevision === shared.revision) own = own.staged;
          var last = own?.attempts?.at(-1);
          if (attempt && own?.sharedRevision === shared.revision && validServiceAttempt(last) &&
              last.outcome === shared.status && (last.nextDate || null) === shared.confirmedDue) {
            attempt.createdAt = last.createdAt;
          }
        } catch (_) { /* Keep the office-safe outcome if the private record cannot be read. */ }
        return { state: shared.pending ? 'pending' : 'ready', attempt: attempt };
      }
      raw = sessionStorage.getItem(key);
      if (raw === null) return { state: 'ready' };
      var records = JSON.parse(raw)?.tasks;
      if (!isRecord(records)) return { state: 'unreadable' };
      if (!Object.hasOwn(records, task.id)) return { state: 'ready' };
      var record = records[task.id];
      if (!isRecord(record) || !Array.isArray(record.attempts) || !record.attempts.every(validServiceAttempt)) {
        return { state: 'unreadable' };
      }
      var pending = record.pending;
      if (Object.hasOwn(record, 'pending') && (!isRecord(pending) ||
        !validServiceAttempt(pending.attempt) || typeof pending.stored !== 'boolean')) return { state: 'unreadable' };
      return { state: pending ? 'pending' : 'ready', attempt: record.attempts.at(-1) };
    } catch (error) {
      return { state: 'unreadable' };
    }
  }

  function serviceLink(task) {
    return R.communicationHref('agjenti.html?ndjekja=' + encodeURIComponent(task.id) + '#ndjekja');
  }

  function writable() {
    return allowed && !preview && !readFailed;
  }

  function verifyWriter() {
    var selected = activeProfile();
    if (writable() && selected && selected.role === profile.role && selected.agentLinkActive &&
      selected.userId === profile.userId && selected.tenantId === profile.tenantId && selected.branchId === profile.branchId) return true;
    if (writable()) render(false);
    return false;
  }

  function actionStatus(message, result) {
    var status = document.getElementById('agent-action-status');
    status.textContent = route.section === 'crm' || route.section === 'kontakt' ? copy(message) : serbianLabel(message);
    status.dataset.result = result;
  }

  function save(update, message) {
    var next;
    try {
      next = update(readModel());
      var serialized = JSON.stringify(next);
      localStorage.setItem(stateKey, serialized);
      if (localStorage.getItem(stateKey) !== serialized) throw new Error('Ruajtja nuk u konfirmua.');
    } catch (error) {
      actionStatus('Ruajtja nuk u konfirmua. Provoni përsëri.', 'error');
      return false;
    }
    model = next;
    savedModels.set(stateKey, next);
    var readError = document.getElementById('agent-local-read-error');
    if (readError) readError.remove();
    actionStatus(message, 'success');
    return true;
  }

  function link(href, label, className) {
    return '<a' + (className ? ' class="' + className + '"' : '') +
      ' href="' + R.esc(href.startsWith('#') || R.locale !== 'sr' ? href : R.communicationHref(href)) + '">' + R.esc(serbianLabel(label)) + '</a>';
  }

  function date(value, language = R.locale === 'sr' ? 'sr' : 'sq') {
    return validDate(value) ? '<time datetime="' + value + '">' + R.esc(R.F.date(value, language)) + '</time>' : '—';
  }

  function chip(label, tone) {
    return '<span class="chip' + (tone ? ' chip-' + tone : '') + '">' + R.esc(serbianLabel(label)) + '</span>';
  }

  function option(value, label, selected) {
    return '<option value="' + R.esc(value) + '"' + (value === selected ? ' selected' : '') + '>' +
      R.esc(serbianLabel(label)) + '</option>';
  }

  function facts(items) {
    return '<dl class="four">' + items.map(function (item) {
      return '<div><dt>' + R.esc(serbianLabel(item[0])) + '</dt><dd>' + item[1] + '</dd></div>';
    }).join('') + '</dl>';
  }

  function table(caption, columns, rows, emptyMessage = 'Asnjë rezultat me këta filtra.') {
    if (!rows.length) return '<p class="agent-workspace-empty" role="status">' + R.esc(serbianLabel(emptyMessage)) + '</p>';
    return '<div class="tbl-wrap"><table class="q"><caption class="vh">' + R.esc(serbianLabel(caption)) +
      '</caption><thead><tr>' + columns.map(function (label) {
        return '<th scope="col">' + R.esc(serbianLabel(label)) + '</th>';
      }).join('') + '</tr></thead><tbody>' + rows.map(function (row) {
        return '<tr>' + row.map(function (cell, index) {
          return '<td' + (index ? ' data-l="' + R.esc(serbianLabel(columns[index])) + '"' : '') + '>' + cell + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function accessDenied(back) {
    return '<div class="note note-error" role="alert"><span data-mark="error" aria-hidden="true"></span>' +
      '<div><b>' + serbianLabel('Nuk keni qasje me këtë profil.') + '</b></div></div><div class="btn-row">' +
      link(back || 'kalimi-b.html', back ? 'Kthehu te lista' : 'Zgjidh një profil agjenti', 'btn') + '</div>';
  }

  function findRecord(records, id) {
    return records.find(function (record) { return record.id === id; });
  }

  function allowedCase(item) {
    return profile && M.checkAccess('agent', item.id, profile).allowed;
  }

  function projectedCase(record) {
    if (!allowed || preview) return record;
    try {
      var update = window.RadhaCasePublication?.readForAgent(record.id);
      if (!update) return record;
      return { ...record, status: update.status, date: update.nextUpdateDate,
        next: 'Zyra po shqyrton dosjen. Data e përditësimit të radhës shfaqet më sipër.' };
    } catch (error) {
      return { ...record, status: '', date: '', next: '' };
    }
  }

  function caseStatus(record) {
    return record.status ? chip(copy(record.status)) : copy('Përditësimi i miratuar nuk u lexua.');
  }

  function leadState(record) {
    var value = model.leads[record.id];
    return leadStatus.includes(value) ? value : record.status;
  }

  function contactHistory(id) {
    return Object.hasOwn(model.contacts, id) ? model.contacts[id] : [];
  }

  function contactDeadline(id) {
    return contactHistory(id).slice().reverse().find(function (entry) { return entry.next; })?.next || '';
  }

  function leadFollowup(record) {
    var history = contactHistory(record.id);
    var draft = formDraft();
    var currentStatus = leadState(record);
    var language = communicationLanguage();
    var noteForm = writable() ?
      '<form class="flow" id="agent-lead-form"><div class="field"><label for="agent-lead-status">' + copy('Gjendja e kontaktit') + '</label>' +
      '<select id="agent-lead-status">' + leadStatus.map(function (status) {
        return option(status, copy(status), draft.leadStatus || currentStatus);
      }).join('') + '</select></div>' +
      '<div class="field"><label for="agent-contact-channel">' + copy('Si komunikuat?') + '</label><select id="agent-contact-channel">' +
      option('', copy('Zgjidhni kanalin'), draft.channel || '') + Object.keys(contactChannels).map(function (channel) {
        return option(channel, copy(contactChannels[channel]), draft.channel);
      }).join('') + '</select></div>' +
      '<div class="field"><label for="agent-contact-note">' + copy('Çfarë u komunikua?') + '</label>' +
      '<textarea id="agent-contact-note" rows="3" maxlength="1000">' + R.esc(draft.note || '') + '</textarea></div>' +
      '<div class="field"><label for="agent-contact-next">' + copy('Afati i ri i ndjekjes (opsional)') + '</label>' +
      '<input type="date" id="agent-contact-next" value="' + R.esc(draft.next || '') + '"></div>' +
      '<p class="muted">' + copy('Shënimi ruhet për këtë profil në këtë shfletues.') + '</p>' +
      '<div class="btn-row"><button class="btn btn-pri" type="submit" id="agent-save-lead">' + copy('Ruaj ndjekjen') + '</button></div>' +
      '<p role="status" id="agent-action-status" tabindex="-1"></p></form>' :
      '<p>' + copy('Gjendja e kontaktit') + ': ' + chip(copy(currentStatus)) + '</p>';
    return '<section class="staff-actions" lang="' + R.F.LANG[language] + '"><h2>' + copy('Ndjekja') + '</h2><p>' + R.esc(copy(record.next)) + '</p>' + noteForm +
      '</section><section class="staff-actions" id="agent-contact-history" lang="' + R.F.LANG[language] + '"><h2>' + copy('Historiku i komunikimit') + '</h2>' +
      (history.length ? '<ul class="flow">' + history.slice().reverse().map(function (entry) {
        return '<li><strong>' + R.esc(copy(contactChannels[entry.channel])) + '</strong> · ' + date(entry.at.slice(0, 10), language) +
          '<p lang="und" dir="auto">' + R.esc(entry.note) + '</p>' +
          (entry.next ? '<p>' + copy('Afati i ndjekjes') + ': ' + date(entry.next, language) + '</p>' : '') + '</li>';
      }).join('') + '</ul>' : '<p>' + copy('Asnjë komunikim i regjistruar.') + '</p>') + '</section>';
  }

  function rowsFor(section) {
    if (section === 'anetaret') return members;
    if (section === 'klientet') return clients;
    if (section === 'kontaktet') return leads;
    return cases.filter(allowedCase).map(projectedCase);
  }

  function listResults(section, records = rowsFor(section)) {
    var filter = listFilter(section);
    var query = filter.query.trim().toLocaleLowerCase('sq');
    var rows = records.filter(function (record) {
      var category = record.category || '';
      var label = (record.id + ' ' + (record.name || category + ' ' + copy(category))).toLocaleLowerCase('sq');
      var status = section === 'kontaktet' ? leadState(record) : record.status;
      return label.includes(query) && (!filter.status || status === filter.status);
    });
    if (section === 'dosjet') {
      return table(copy('Dosjet e lidhura'), ['Referenca', 'Kategoria', 'Gjendja', 'Përditësimi i planifikuar'].map(copy), rows.map(function (record) {
        return [link('#dosje/' + record.id, record.id, 'ttl num'), R.esc(copy(record.category)),
          caseStatus(record), date(record.date, communicationLanguage())];
      }), copy('Asnjë rezultat me këta filtra.'));
    }
    var summary = '', pagination = '';
    if (section === 'anetaret' && rows.length > memberPageSize) {
      var total = rows.length;
      var pages = Math.ceil(total / memberPageSize);
      var page = Math.min(filter.page, pages);
      filter.page = page;
      var first = (page - 1) * memberPageSize;
      var last = Math.min(first + memberPageSize, total);
      rows = rows.slice(first, last);
      var language = communicationLanguage();
      summary = '<p id="agent-member-page" tabindex="-1" lang="' + R.F.LANG[language] + '" data-page="' + page +
        '" data-total="' + total + '">' + copy('Rezultatet') + ' ' + (first + 1) + '–' + last + ' ' + copy('nga') + ' ' + total +
        ' · ' + copy('Faqja') + ' ' + page + '/' + pages + '</p>';
      pagination = '<nav class="btn-row" lang="' + R.F.LANG[language] + '" aria-label="' + copy('Faqet e anëtarëve') + '">' +
        '<button class="btn" type="button" data-agent-member-page="' + (page - 1) + '"' + (page === 1 ? ' disabled' : '') + '>' +
        copy('Faqja e mëparshme') + '</button>' +
        '<button class="btn" type="button" data-agent-member-page="' + (page + 1) + '"' + (page === pages ? ' disabled' : '') + '>' +
        copy('Faqja tjetër') + '</button></nav>';
    }
    var kind = { anetaret: 'anetar', klientet: 'klient', kontaktet: 'kontakt' }[section];
    return summary + pagination + table(screenTitles[section], ['Emri', 'Referenca', 'Gjendja'], rows.map(function (record) {
      return [link('#' + kind + '/' + record.id, record.name, 'ttl'), R.esc(record.id),
        chip(section === 'kontaktet' ? leadState(record) : record.status)];
    }));
  }

  function listStatusOptions(section, records) {
    var filter = listFilter(section);
    var statuses = section === 'kontaktet' ? leadStatus : Array.from(new Set(records.map(function (row) { return row.status; }).filter(Boolean)));
    if (filter.status && !statuses.includes(filter.status)) filter.status = '';
    var label = section === 'dosjet' ? copy : function (value) { return value; };
    return option('', label('Të gjitha gjendjet'), filter.status) + statuses.map(function (status) {
      return option(status, label(status), filter.status);
    }).join('');
  }

  function list(section) {
    var filter = listFilter(section);
    var records = rowsFor(section);
    var casesView = section === 'dosjet';
    var language = casesView ? ' lang="' + R.F.LANG[communicationLanguage()] + '"' : '';
    return '<div class="agent-workspace-filter"' + language + '><div class="field"><label for="agent-search">' +
      (casesView ? copy('Kërko sipas kategorisë ose referencës') : serbianLabel('Kërko sipas emrit ose referencës')) + '</label>' +
      '<input type="search" id="agent-search" value="' + R.esc(filter.query) + '"></div>' +
      '<div class="field"><label for="agent-list-status">' + (casesView ? copy('Gjendja') : serbianLabel('Gjendja')) + '</label><select id="agent-list-status">' +
      listStatusOptions(section, records) + '</select></div></div><div id="agent-list-results" aria-live="polite"' + language + '>' +
      listResults(section, records) + '</div>';
  }

  function caseSummary(record) {
    return facts([[copy('Referenca'), R.esc(record.id)], [copy('Gjendja'), caseStatus(record)],
      [copy('Përditësimi i planifikuar'), date(record.date, communicationLanguage())]]) +
      (record.next ? '<section class="staff-actions"><h2>' + copy('Hapi i radhës') + '</h2><p>' + R.esc(copy(record.next)) + '</p></section>' : '');
  }

  function details(kind, id) {
    var parent = detailParents[kind];
    var record = findRecord(rowsFor(parent), id);
    if (!record) return { title: 'Pamja nuk është në dispozicion', content: accessDenied('#' + parent) };
    var back = link('#' + parent, 'Kthehu te ' + screenTitles[parent].toLocaleLowerCase('sq'), 'btn');
    var info;
    var next;
    if (kind === 'anetar') {
      info = [['Referenca', R.esc(record.id)], ['Anëtarësia', chip(record.status)], ['Vlen deri më', date(record.until)]];
      next = '<section class="staff-actions"><h2>' + serbianLabel('Kontakti i radhës') + '</h2><p>' + R.esc(serbianLabel(record.contact)) + '</p></section>';
    } else if (kind === 'klient') {
      info = [['Referenca', R.esc(record.id)], ['Gjendja', chip(record.status)], ['Anëtarësia', link('#anetar/' + record.member, 'Hap profilin e anëtarit')]];
      next = '<section class="staff-actions"><h2>' + serbianLabel('Hapi i radhës') + '</h2><p>' + R.esc(serbianLabel(record.next)) + '</p></section>';
    } else if (kind === 'kontakt') {
      info = [[copy('Referenca'), R.esc(record.id)], [copy('Burimi'), R.esc(copy(record.source))],
        [copy('Afati i ndjekjes'), '<span id="agent-actual-next">' + date(contactDeadline(record.id) || record.date, communicationLanguage()) + '</span>']];
      return { title: record.name, content: '<div lang="' + R.F.LANG[communicationLanguage()] + '">' + facts(info) + '</div>' + leadFollowup(record) +
        '<div class="btn-row" lang="' + R.F.LANG[communicationLanguage()] + '">' + link('#' + parent, copy('Kthehu te klientët potencialë'), 'btn') + '</div>' };
    } else {
      var summary = '<div class="flow" id="agent-case-summary" lang="' + R.F.LANG[communicationLanguage()] + '" aria-live="polite">' + caseSummary(record) + '</div>' +
        '<p class="muted">' + serbianLabel('Këtu shfaqet vetëm përmbledhja që i lejohet agjentit.') + '</p>';
      if (!preview && window.RadhaAgentCaseFiles.canAgentUse(id)) summary += '<section data-agent-case-files lang="sq"></section>';
      return { title: record.category, content: summary + '<div class="btn-row">' + back + '</div>' };
    }
    return { title: record.name || record.category, content: facts(info) + next + '<div class="btn-row">' + back + '</div>' };
  }

  function taskState(task) {
    var service = serviceResult(task);
    var attempt = service.attempt;
    return {
      task: task,
      serviceState: service.state,
      done: task.inService ? service.state === 'ready' && attempt?.outcome === 'reached' : Boolean(model.followups[task.id]),
      deadline: service.state === 'unreadable' ? '' :
        attempt?.outcome === 'no-answer' ? attempt.nextDate : (task.leadId && contactDeadline(task.leadId)) || task.date,
      lastAttempt: typeof attempt?.createdAt === 'string' ? attempt.createdAt.slice(0, 10) : ''
    };
  }

  function crmTasks(states = tasks.map(taskState)) {
    var language = communicationLanguage();
    var rows = states.filter(function (row) {
      return filters.taskStatus === 'all' || row.done === (filters.taskStatus === 'done');
    });
    var readError = states.some(function (row) { return row.serviceState === 'unreadable'; }) ?
      '<p class="note note-warn" role="status">' + copy('Gjendja e ndjekjes së shërbimit nuk u lexua. Hapni ndjekjen për ta kontrolluar.') + '</p>' : '';
    return readError + table(copy('Ndjekjet në CRM'), ['Ndjekja', 'Për', 'Afati', 'Gjendja', 'Veprimi'].map(copy), rows.map(function (row) {
      var task = row.task;
      var done = row.done;
      var action = '—';
      if (task.inService) {
        action = link(serviceLink(task), copy(row.serviceState === 'ready' ? 'Hap ndjekjen e shërbimit' : 'Kontrollo ndjekjen e shërbimit'), 'btn btn-s');
      } else if (writable()) {
        action = '<button class="btn btn-s" type="button" data-task-id="' + R.esc(task.id) + '" aria-label="' +
          R.esc(copy(done ? 'Rihap ndjekjen' : 'Përfundo ndjekjen') + ' ' + task.id) + '">' +
          copy(done ? 'Rihap' : 'Përfundo') + '</button>';
      }
      var stateLabel = row.serviceState === 'pending' ? chip(copy('Rezultat i pakonfirmuar')) :
        row.serviceState === 'unreadable' ? '—' : chip(copy(done ? 'E përfunduar' : 'E hapur'), done ? 'fu' : '');
      if (validDate(row.lastAttempt)) stateLabel += '<span class="meta">' + copy('Prova e fundit e kontaktit') + ' · ' +
        date(row.lastAttempt, language) + '</span>';
      return [R.esc(copy(task.title)) + '<span class="meta num">' + R.esc(task.id) + '</span>',
        link(task.href, task.subject), date(row.deadline, language), stateLabel, action];
    }), copy('Asnjë rezultat me këta filtra.'));
  }

  function crmInsights(states = tasks.map(taskState)) {
    var unreadable = states.some(function (row) { return row.serviceState === 'unreadable'; });
    var pending = states.filter(function (row) { return row.serviceState === 'pending'; }).length;
    var done = states.filter(function (row) { return row.done; }).length;
    var items = [['Ndjekje të hapura', unreadable ? '—' : '' + (states.length - done - pending)],
      ['Të përfunduara', unreadable ? '—' : '' + done], ['Klientë potencialë', '' + leads.length],
      ['Dosje të lidhura', '' + cases.filter(allowedCase).length]];
    if (pending) items.push(['Për konfirmim', '' + pending]);
    return facts(items.map(function (item) { return [copy(item[0]), item[1]]; }));
  }

  function crm() {
    var states = tasks.map(taskState);
    var language = communicationLanguage();
    return '<div id="agent-crm-insights" lang="' + R.F.LANG[language] + '">' + crmInsights(states) + '</div><div class="btn-row" lang="' + R.F.LANG[language] + '">' +
      link('#kontaktet', copy('Klientët potencialë'), 'btn') + link('#dosjet', copy('Dosjet e lidhura'), 'btn') +
      link(R.communicationHref('agjenti.html#sherbim'), copy('Radha e shërbimit'), 'btn') +
      '</div><section class="staff-actions" lang="' + R.F.LANG[language] + '" aria-labelledby="agent-tasks-title">' +
      '<h2 id="agent-tasks-title">' + copy('Ndjekjet e mia') + '</h2><div class="agent-workspace-filter"><div class="field">' +
      '<label for="agent-task-status">' + copy('Filtri i ndjekjeve') + '</label><select id="agent-task-status">' +
      option('open', copy('Të hapura dhe për kontroll'), filters.taskStatus) + option('done', copy('Të përfunduara'), filters.taskStatus) +
      option('all', copy('Të gjitha'), filters.taskStatus) + '</select></div></div>' +
      '<p id="agent-action-status" role="status" tabindex="-1"></p><div id="agent-crm-list">' +
      crmTasks(states) + '</div></section>';
  }

  function commissionsResults() {
    var rows = commissionEntries.filter(function (row) { return filters.month === 'all' || filters.month === row.month; });
    var verified = rows.reduce(function (sum, row) { return sum + (row.status === 'Verifikuar' ? row.amount : 0); }, 0);
    var pending = rows.reduce(function (sum, row) { return sum + (row.status === 'Në pritje' ? row.amount : 0); }, 0);
    function money(amount) { return R.esc(R.F.money(amount, 'EUR', R.locale === 'sr' ? 'sr' : 'sq')); }
    return facts([['Shuma e verifikuar', money(verified)], ['Shuma në pritje', money(pending)]]) +
      table('Regjistri i komisioneve', ['Referenca', 'Muaji', 'Gjendja', 'Shuma'], rows.map(function (row) {
        return [R.esc(row.id), R.esc(row.month), chip(row.status), money(row.amount)];
      }));
  }

  function commissions() {
    return '<p class="muted">' + serbianLabel('Shuma prove për fazën pas hapjes së shitjeve.') + '</p>' +
      '<div class="agent-workspace-filter"><div class="field"><label for="agent-commission-month">' + serbianLabel('Periudha') + '</label>' +
      '<select id="agent-commission-month">' + option('all', 'Të gjitha periudhat', filters.month) +
      option('2026-11', 'Nëntor 2026', filters.month) + option('2026-12', 'Dhjetor 2026', filters.month) +
      '</select></div></div><div id="agent-commissions" aria-live="polite">' + commissionsResults() + '</div>';
  }

  function settings() {
    var draft = formDraft();
    var language = draft.language ?? model.settings.language;
    var reminders = draft.reminders ?? model.settings.reminders;
    var account = '<section class="staff-actions"><h2>' + serbianLabel('Llogaria e provës') + '</h2>' +
      facts([['Emri', 'Nita Hasani'], ['Email', 'nita.hasani@shembull.test']]) +
      '<div class="btn-row">' + link('member-join.html?skenar=sherbim#forgot', 'Rikuperimi i fjalëkalimit', 'btn') +
      '</div></section>';
    if (!writable()) return account;
    return account + '<form class="staff-actions flow" id="agent-settings-form"><h2>' + serbianLabel('Njoftimet e punës') + '</h2>' +
      '<div class="field"><label for="agent-notification-language">' + serbianLabel('Gjuha e njoftimeve') + '</label>' +
      '<select id="agent-notification-language">' + option('sq', 'Shqip', language) +
      option('mk', 'Maqedonisht', language) + option('sr', 'Srpski', language) + option('en', 'Anglisht', language) +
      '</select></div><label class="choice"><input id="agent-reminders" type="checkbox"' +
      (reminders ? ' checked' : '') + '><span>' + serbianLabel('Kujtesa për afatet e ndjekjeve') + '</span></label>' +
      '<p class="muted">' + serbianLabel('Preferencat ruhen në këtë shfletues për profilin provë.') + '</p>' +
      '<div class="btn-row"><button class="btn btn-pri" type="submit">' + serbianLabel('Ruaj cilësimet') + '</button></div>' +
      '<p id="agent-action-status" role="status"></p></form>';
  }

  function nav(active) {
    return '<nav class="d-side" aria-label="' + serbianLabel('Hapësira e agjentit') + '">' +
      link('kalimi-b.html', 'Interdomestik', 'wordmark') +
      (allowed ? navigation.map(function (item) {
        return '<a href="#' + item[0] + '"' + (active === item[0] ? ' aria-current="page"' : '') +
          '><span>' + R.esc(serbianLabel(item[1])) + '</span></a>';
      }).join('') + link('sponsor-management.html?rol=agjent#lista', 'Sponsorët') +
      '<a lang="' + R.F.LANG[communicationLanguage()] + '" href="' + R.esc(R.communicationHref('agjenti.html#sherbim')) +
      '">' + copy('Radha e shërbimit') + '</a>' : '') + '</nav>';
  }

  function render(focus) {
    clearTimeout(searchTimer);
    searchTimer = undefined;
    var previousRoute = route;
    var focused = app.contains(document.activeElement) ? document.activeElement : null;
    var focusedId = focused?.id;
    var selected = activeProfile();
    preview = !selected;
    profile = selected || M.PROFILES.nita;
    allowed = Boolean(profile && profile.role === 'agent' && profile.agentLinkActive &&
      profile.userId === 'nita' && profile.tenantId === 'tenant_mk' && profile.branchId === 'shkup-qender');
    stateKey = allowed && !preview ? 'radha:agent-workspace:v1:' + profile.tenantId + ':' + profile.userId : '';
    readFailed = false;
    try {
      model = readModel();
      if (stateKey) savedModels.set(stateKey, model);
    } catch (error) {
      readFailed = true;
      model = savedModels.get(stateKey) || null;
    }
    var parts = location.hash.slice(1).split('/');
    var section = parts[0];
    if (!Object.hasOwn(screenTitles, section) && !Object.hasOwn(detailParents, section)) section = 'crm';
    route = { section: section, id: parts.length === 2 ? parts[1] : '' };
    var active = detailParents[section] || section;
    var content;
    var title = screenTitles[section];
    var showReadError = allowed && readFailed && sectionsWithSavedState.includes(section);
    if (!allowed) {
      title = 'Hapësira e agjentit nuk është në dispozicion';
      content = accessDenied();
    } else if (showReadError && !model) {
      title = title || 'Detaji i kontaktit';
      content = '';
    } else if (Object.hasOwn(detailParents, section)) {
      var detail = details(section, route.id);
      title = detail.title;
      content = detail.content;
    } else if (section === 'crm') {
      content = crm();
    } else if (section === 'komisionet') {
      content = commissions();
    } else if (section === 'cilesimet') {
      content = settings();
    } else {
      content = list(section);
    }
    if (showReadError) content = readErrorNotice(Boolean(model)) + content;
    if (allowed && preview) content = '<p class="note">' + serbianLabel('Pamje e provës, vetëm për lexim.') + ' ' +
      link('kalimi-b.html', 'Zgjidhni profilin e agjentit') + ' ' + serbianLabel('për të ruajtur një ndjekje.') + '</p>' + content;
    if (R.locale === 'sr') app.lang = 'sr-Latn';
    else app.removeAttribute('lang');
    app.innerHTML = '<div class="desk agent-workspace">' + nav(active) +
      '<main class="d-main" id="main"><header class="d-head"><div><h1 id="agent-workspace-title" tabindex="-1">' +
      R.esc(serbianLabel(title)) + '</h1><p class="sub">' + (() => { const l = R.communicationLocale ? R.communicationLocale() : 'sq'; if (!allowed) return l === 'mk' ? 'Рада Б · Прототип' : l === 'en' ? 'Radha B · Prototype' : l === 'sr' ? 'Radha B · Prototip' : 'Radha B · Prototip'; return l === 'mk' ? 'Nita Hasani · Скопје Центар · Пробен профил' : l === 'en' ? 'Nita Hasani · Skopje Center · Rehearsal profile' : l === 'sr' ? 'Nita Hasani · Skoplje, Centar · Probni profil' : 'Nita Hasani · Shkup Qendër · Profil provë'; })() +
      '</p></div></header><details class="agent-workspace-mobile"><summary>' + serbianLabel('Seksionet e agjentit') + '</summary>' +
      nav(active) + '</details><div class="pad flow agent-workspace-content">' + content + '</div></main></div>';
    var files = app.querySelector('[data-agent-case-files]');
    if (files) window.RadhaAgentCaseFiles.mountAgent(files, route.id);
    R.hydrate(app);
    R.title(serbianLabel(title) + ' · ' + serbianLabel('Agjenti') + ' · Radha', !allowed);
    if (focus) {
      if (allowed && previousRoute && detailParents[previousRoute.section] === section) {
        var detailHash = '#' + previousRoute.section + '/' + previousRoute.id;
        var opener = Array.from(app.querySelectorAll('#agent-list-results a')).find(function (link) {
          return link.hash === detailHash && (typeof link.checkVisibility !== 'function' || link.checkVisibility());
        });
        if (opener) {
          opener.focus();
          return;
        }
      }
      window.scrollTo(0, 0);
      document.getElementById('agent-workspace-title').focus({ preventScroll: true });
    } else if (focusedId) {
      var sameControl = document.getElementById(focusedId);
      sameControl?.focus({ preventScroll: true });
      if (sameControl && typeof focused.selectionStart === 'number') {
        sameControl.setSelectionRange(focused.selectionStart, focused.selectionEnd);
      }
    }
  }

  function updateList(records) {
    clearTimeout(searchTimer);
    searchTimer = undefined;
    document.getElementById('agent-list-results').innerHTML = listResults(route.section, records);
  }

  function refreshCasePublication() {
    if (route.section === 'dosjet') {
      var records = rowsFor('dosjet');
      var focused = document.activeElement.closest('#agent-list-results a');
      document.getElementById('agent-list-status').innerHTML = listStatusOptions('dosjet', records);
      updateList(records);
      if (focused) {
        var reloaded = Array.from(app.querySelectorAll('#agent-list-results a')).find(function (link) {
          return link.hash === focused.hash;
        });
        (reloaded || document.getElementById('agent-search'))?.focus({ preventScroll: true });
      }
    } else if (route.section === 'dosje') {
      var summary = document.getElementById('agent-case-summary');
      var record = summary && findRecord(rowsFor('dosjet'), route.id);
      if (record) summary.innerHTML = caseSummary(record);
    }
  }

  function saveFormDraft(target) {
    if (!writable()) return;
    var field = {
      'agent-notification-language': 'language',
      'agent-reminders': 'reminders',
      'agent-lead-status': 'leadStatus',
      'agent-contact-channel': 'channel',
      'agent-contact-note': 'note',
      'agent-contact-next': 'next'
    }[target.id];
    if (!field) return;
    var draft = formDraft();
    draft[field] = target.type === 'checkbox' ? target.checked : target.value;
    formDrafts.set(formDraftKey(), draft);
    target.removeAttribute('aria-invalid');
  }

  function queueSearch(event) {
    var filter = listFilter(route.section);
    filter.query = event.target.value;
    filter.page = 1;
    clearTimeout(searchTimer);
    if (!event.isComposing) searchTimer = setTimeout(updateList, 300);
  }

  app.addEventListener('input', function (event) {
    if (event.target.id === 'agent-search') queueSearch(event);
    else saveFormDraft(event.target);
  });
  app.addEventListener('compositionend', function (event) {
    if (event.target.id === 'agent-search') queueSearch(event);
  });
  app.addEventListener('keydown', function (event) {
    if (event.target.id !== 'agent-search' || event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    updateList();
  });
  app.addEventListener('change', function (event) {
    var target = event.target;
    if (target.id === 'agent-list-status') {
      var filter = listFilter(route.section);
      filter.status = target.value;
      filter.page = 1;
      updateList();
    } else if (target.id === 'agent-task-status') {
      filters.taskStatus = target.value;
      document.getElementById('agent-crm-list').innerHTML = crmTasks();
    } else if (target.id === 'agent-commission-month') {
      filters.month = target.value;
      document.getElementById('agent-commissions').innerHTML = commissionsResults();
    } else {
      saveFormDraft(target);
    }
  });
  app.addEventListener('click', function (event) {
    var pageButton = event.target.closest('[data-agent-member-page]:not(:disabled)');
    if (pageButton && route.section === 'anetaret') {
      if (searchTimer === undefined) listFilter('anetaret').page = Number(pageButton.dataset.agentMemberPage);
      updateList();
      (document.getElementById('agent-member-page') || document.getElementById('agent-search')).focus();
      return;
    }
    if (event.target.closest('#agent-retry-read')) {
      render(true);
      return;
    }
    var button = event.target.closest('[data-task-id]');
    if (!button || route.section !== 'crm' || !verifyWriter()) return;
    var task = findRecord(tasks, button.dataset.taskId);
    if (!task || task.inService) return;
    var done = !taskState(task).done;
    var update = function (latest) {
      latest.followups[task.id] = done;
      return latest;
    };
    if (save(update, done ? 'Ndjekja u përfundua.' : 'Ndjekja u rihap.')) {
      document.getElementById('agent-crm-list').innerHTML = crmTasks();
      document.getElementById('agent-crm-insights').innerHTML = crmInsights();
      document.getElementById('agent-action-status').focus();
    }
  });

  function saveLead() {
    var status = document.getElementById('agent-lead-status').value;
    var channel = document.getElementById('agent-contact-channel').value;
    var note = document.getElementById('agent-contact-note').value.trim();
    var next = document.getElementById('agent-contact-next').value;
    var record = findRecord(leads, route.id);
    if (!leadStatus.includes(status) || !record) return;
    var draft = formDraft();
    var contact = null;
    if (channel || note || next) {
      var invalid = !Object.hasOwn(contactChannels, channel) ? 'agent-contact-channel' :
        !note || note.length > 1000 ? 'agent-contact-note' : next && !validDate(next) ? 'agent-contact-next' : '';
      if (invalid) {
        actionStatus('Zgjidhni kanalin, shkruani shënimin dhe kontrolloni afatin nëse e keni vendosur.', 'error');
        var invalidControl = document.getElementById(invalid);
        invalidControl.setAttribute('aria-invalid', 'true');
        invalidControl.focus();
        return;
      }
      var pending = draft.pending;
      if (pending && pending.channel === channel && pending.note === note && pending.next === next) {
        contact = pending;
      } else {
        var bytes = window.crypto.getRandomValues(new Uint8Array(12));
        contact = { id: Array.from(bytes).join('-'), channel: channel, note: note, next: next, at: new Date().toISOString() };
      }
      draft.pending = contact;
      formDrafts.set(formDraftKey(), draft);
    }
    var message = contact ? 'Komunikimi u regjistrua.' : 'Gjendja e kontaktit u ruajt.';
    if (save(function (latest) {
      latest.leads[record.id] = status;
      if (contact) {
        var history = latest.contacts[record.id] || [];
        if (!history.some(function (entry) { return entry.id === contact.id; })) {
          latest.contacts[record.id] = history.concat(contact);
          var followup = tasks.find(function (task) { return task.leadId === record.id; });
          if (contact.next && followup && latest.followups[followup.id]) latest.followups[followup.id] = false;
        }
      }
      return latest;
    }, message)) {
      formDrafts.delete(formDraftKey());
      render(false);
      actionStatus(message, 'success');
      document.getElementById('agent-action-status').focus({ preventScroll: true });
    }
  }

  app.addEventListener('submit', function (event) {
    if (!['agent-settings-form', 'agent-lead-form'].includes(event.target.id)) return;
    event.preventDefault();
    if (!verifyWriter()) return;
    if (event.target.id === 'agent-settings-form') {
      var language = document.getElementById('agent-notification-language');
      var reminders = document.getElementById('agent-reminders');
      var draft = formDraft();
      var settingsUpdate = function (latest) {
        if (Object.hasOwn(draft, 'language')) latest.settings.language = language.value;
        if (Object.hasOwn(draft, 'reminders')) latest.settings.reminders = reminders.checked;
        return latest;
      };
      if (save(settingsUpdate, 'Cilësimet u ruajtën.')) {
        formDrafts.delete(formDraftKey());
        language.value = model.settings.language;
        reminders.checked = model.settings.reminders;
      }
    } else {
      saveLead();
    }
  });
  window.addEventListener('hashchange', function () {
    render(true);
  });
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return;
    M.syncProfile();
    var selected = activeProfile();
    if (route.section === 'dosje' && stateKey && selected?.key === profile.key &&
      M.checkAccess('agent', route.id, selected).allowed) {
      refreshCasePublication();
      return;
    }
    render(false);
  });
  window.addEventListener('storage', function (event) {
    if (!stateKey) return;
    if (event.key === stateKey || event.key === null) render(false);
    else if (route.section === 'crm' && window.RadhaAgentOutcomes.changed(event)) render(false);
    else if (window.RadhaCasePublication && event.key.startsWith(window.RadhaCasePublication.keyPrefix)) {
      M.syncProfile();
      if (activeProfile()?.key !== profile.key) {
        render(false);
        return;
      }
      refreshCasePublication();
    }
  });
  window.RadhaRerender = function () { render(false); };
  render(false);
})();
