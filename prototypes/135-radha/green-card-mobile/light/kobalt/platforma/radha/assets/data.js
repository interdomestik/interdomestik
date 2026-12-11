/* 60 synthetic cases for the staff list (instruction B7). No real person, case or company.
   13 are written by hand (the Stage 1 scenario plus the case submitted in member-intake.html);
   47 are generated from fixed lists by index, so every load gives the same 60.
   Offsets are days from "today" (Monday 30 November 2026).
   Stage 2.1: (a) all 60 cases belong to ONE branch, BRANCH below; the staff list, the branch row on
   admin-branches.html and the branch manager's briefing card all count this same set.
   (b) The staff views never compose a sentence for the member. They show the request the office issued
   and the promise RECORDS in c.promises: the text the member's own screen showed, stored when it was shown.
   A case without a record shows "no dated promise". (c) TASKS holds the two promises that are not about
   a case: an unconfirmed payment and a complaint. */
(function () {
  var TODAY = new Date('2026-11-30T12:00:00+01:00'); /* noon in Skopje, so no device time zone can move the day */
  var BRANCH = 'Shkup Qendër';
  var PEOPLE = { DG: 'Drita Gashi', AB: 'Arsim Bexheti', VS: 'Vesna Stojanova' };
  var ME = 'DG';
  var PARTY = { office: 'Radha jonë', member: 'Radha e anëtarit', third: 'Presim palën tjetër' };
  /* Faza 5, Kalimi B · vendimi i pronarit 6: anëtari «paraqet kërkesën». «Dorëzim» mbetet për kalimin e rastit mes kolegëve. */
  var PHASE = { submitted: 'Kërkesë e paraqitur', verification: 'Verifikim', evaluation: 'Vlerësim', negotiation: 'Negociim', court: 'Gjykatë' };
  var TYPE = { injury: 'Lëndim', car: 'Aksident me veturë', home: 'Dëm në pronë', flight: 'Problem me fluturim', other: 'Diçka tjetër' };

  /* n, title, type, member, party, asg, phase, why, fu:[text, offset], due (party deadline offset or null), third, wait (days) */
  var BASE = [
    [131, 'Lëndim në punë: thyerje e kyçit të dorës', 'injury', 'Blerim Hoxha', 'office', 'DG', 'verification', 'Anëtari ngarkoi raportin mjekësor dje në 17:40.', ['Shqyrto raportin mjekësor', 0], 0],
    [144, 'Vjedhje nga bodrumi i banesës', 'other', 'Goran Stojanov', 'office', 'DG', 'submitted', 'Kërkesë e re, e paraqitur të premten.', ['Kontrollo mbulimin dhe konfirmo marrjen', 0], 0],
    [151, 'Dëm nga uji në tavanin e kuzhinës', 'home', 'Arta Krasniqi', 'office', 'DG', 'submitted', 'Kërkesë e re, e paraqitur sot në 10:47.', ['Lexo rastin e ri dhe shkruaji anëtares', 1], 1],
    [138, 'Dëm nga uji në banesë, kati i tretë', 'home', 'Elena Trajkovska', 'office', 'DG', 'evaluation', 'Siguruesi Beta dërgoi ofertën.', ['Vlerëso ofertën dhe njofto anëtaren', 1], 1],
    [119, 'Fluturim i anuluar Shkup–Cyrih', 'flight', 'Vjosa Berisha', 'office', 'DG', 'negotiation', 'Linja ajrore e refuzoi kërkesën më 27 nëntor.', ['Shkruaji anëtares: refuzimi dhe rrugët e tjera', 2], 2],
    [127, 'Aksident me veturë në rrethrrotullim, pa të lënduar', 'car', 'Marko Petrović', 'office', null, 'submitted', 'Pa përgjegjës prej dy ditësh.', ['Merre rastin ose caktoje', -2], -2],
    [135, 'Lëndim në trotuar të pambrojtur', 'injury', 'Lirije Ademi', 'member', 'DG', 'verification', 'Kërkuar: fatura e trajtimit. Afati i anëtares kaloi para dy ditësh.', ['Telefono anëtaren: afati kaloi', 0], -2],
    [142, 'Aksident me veturë, Rr. Ilindenska', 'car', 'Arta Krasniqi', 'member', 'DG', 'verification', 'Kërkuar: procesverbali i policisë. SMS-ja e 28 nëntorit nuk u dorëzua.', ['Telefono anëtaren: njoftimi dështoi', 0], 4],
    [140, 'Dëmtim i çatisë nga stuhia', 'home', 'Besnik Rexhepi', 'member', 'DG', 'verification', 'Kërkuar: nënshkrimi i autorizimit.', ['Kontrollo nëse erdhi nënshkrimi', 7], 6],
    [116, 'Bagazh i humbur në kthim nga Vjena', 'flight', 'Mimoza Kelmendi', 'third', 'DG', 'negotiation', 'Linja ajrore hesht prej 21 ditësh.', ['Përshkallëzo te linja ajrore', 0], null, 'Linja ajrore', 21],
    [122, 'Aksident zinxhir në autostradë, tri vetura', 'car', 'Teuta Shala', 'third', 'DG', 'evaluation', 'Kërkesa iu dërgua Siguruesit Alfa; pa përgjigje prej 12 ditësh.', ['Pyet Siguruesin Alfa', 3], null, 'Siguruesi Alfa', 12],
    [109, 'Lëndim gjatë udhëtimit me autobus ndërqytetës', 'injury', 'Dejan Nikolovski', 'third', 'DG', 'court', 'Avokatit partner iu kërkua mendimi ligjor; pa përgjigje prej 5 ditësh.', ['Pyet avokatin partner', 5], null, 'Avokati partner', 5],
    [133, 'Dëm në veturë të parkuar para shtëpisë', 'car', 'Stefan Ilievski', 'third', 'DG', 'evaluation', 'Kërkesa iu dërgua Siguruesit Beta; pa përgjigje prej 5 ditësh.', ['Pyet Siguruesin Beta', 9], null, 'Siguruesi Beta', 5]
  ];

  var TITLES = {
    injury: ['Lëndim në shkallët e hyrjes së ndërtesës', 'Rrëshqitje në dysheme të lagur në market', 'Lëndim i shpinës gjatë ngarkimit në punë', 'Kafshim qeni në park', 'Thyerje e kyçit të këmbës në trotuar me akull'],
    car: ['Përplasje nga pas në semafor', 'Dëm në parking nga veturë e panjohur', 'Aksident me motoçikletë në kryqëzim', 'Xham i thyer nga gur në autostradë', 'Përplasje anësore në rrethrrotullim'],
    home: ['Dëm nga zjarri në kuzhinë', 'Vjedhje në banesë, derë e thyer', 'Dëm nga breshëri në çati dhe dritare', 'Rrjedhje uji nga banesa sipër', 'Dëm nga rryma elektrike në pajisje shtëpiake'],
    flight: ['Fluturim i vonuar Shkup–Bazel, pesë orë', 'Bagazh i dëmtuar në kthim nga Stambolli', 'Fluturim i anuluar Shkup–Dortmund'],
    other: ['Mosmarrëveshje me riparuesin e veturës', 'Faturë e kontestuar nga operatori i telefonisë']
  };
  var PLACES = ['Çair', 'Aerodrom', 'Karposh', 'Gazi Babë', 'Qendër', 'Butel', 'Tetovë'];
  var NAMES = ['Agim Hoti', 'Biljana Stojkovska', 'Driton Sejdiu', 'Emine Rama', 'Filip Dimitrov', 'Gentiana Bajrami', 'Hristijan Nikolov', 'Ilir Zeqiri', 'Jovana Petrovska', 'Kaltrina Osmani', 'Luan Shabani', 'Marija Angelova', 'Nexhat Ismaili', 'Olivera Trajkova', 'Petrit Demiri', 'Qëndresa Limani', 'Riste Georgiev', 'Shpresa Aliu', 'Toni Kostov', 'Valbona Memeti', 'Xhevat Ramadani', 'Zorica Mitreva', 'Arben Selimi', 'Dafina Xhaferi'];
  var TYPES = ['car', 'injury', 'home', 'flight', 'other'];
  var PARTIES = ['office', 'member', 'third', 'office', 'third', 'member', 'office', 'third', 'member', 'third'];
  var OFFS = [-2, 0, 1, 3, 2, 6, -1, 10, 4];
  var OFFICE_DO = ['Shqyrto dokumentin që ngarkoi anëtari', 'Lexo rastin e ri dhe konfirmo marrjen', 'Vlerëso ofertën e siguruesit dhe njofto anëtarin', 'Përgatit kërkesën për siguruesin', 'Shkruaji anëtarit: pala tjetër u përgjigj'];
  var ASKED = ['procesverbali i policisë', 'fatura e trajtimit', 'nënshkrimi i autorizimit', 'foto të dëmit', 'raporti mjekësor', 'karta e imbarkimit'];
  var THIRDS = ['Siguruesi Alfa', 'Siguruesi Beta', 'Siguruesi Gama', 'Linja ajrore', 'Avokati partner', 'Gjykata Themelore'];

  var cases = BASE.map(function (b) {
    return { n: b[0], title: b[1], type: b[2], member: b[3], party: b[4], asg: b[5], phase: b[6], why: b[7], fu: { t: b[8][0], d: b[8][1] }, due: b[9], third: b[10] || null, wait: b[11] || null };
  });
  for (var i = 0; i < 47; i++) {
    var type = TYPES[i % 5], pool = TITLES[type];
    var title = pool[Math.floor(i / 5) % pool.length] + (type === 'flight' || type === 'other' ? '' : ', ' + PLACES[i % 7]);
    var asg = i % 7 === 3 ? null : i % 3 === 2 ? 'AB' : i % 11 === 5 ? 'VS' : 'DG';
    var party = asg ? PARTIES[i % 10] : 'office';
    var off = OFFS[i % 9];
    var c = { n: 200 + i, title: title, type: type, member: NAMES[i % 24], party: party, asg: asg, third: null, wait: null };
    if (!asg) {
      c.phase = 'submitted'; c.why = 'Pa përgjegjës.'; c.fu = { t: 'Merre rastin ose caktoje', d: Math.min(off, 1) }; c.due = c.fu.d;
    } else if (party === 'office') {
      c.phase = ['submitted', 'verification', 'evaluation'][i % 3]; c.fu = { t: OFFICE_DO[i % 5], d: off }; c.due = off; c.why = 'Hapi i radhës është i zyrës.';
    } else if (party === 'member') {
      var ask = ASKED[i % 6];
      c.phase = 'verification'; c.due = off; c.why = 'Kërkuar: ' + ask + '.' + (off < 0 ? ' Afati i anëtarit kaloi.' : '');
      c.fu = off < 0 ? { t: 'Telefono anëtarin: afati kaloi', d: 0 } : { t: 'Kontrollo nëse erdhi: ' + ask, d: off + 1 };
    } else {
      c.third = THIRDS[i % 6]; c.wait = 3 + (i * 5) % 27;
      c.phase = c.third === 'Gjykata Themelore' ? 'court' : i % 2 ? 'negotiation' : 'evaluation'; c.due = null;
      /* only what the office knows: it was sent, and no answer has come. Never "is reviewing". */
      c.why = c.third + (c.wait >= 14 ? ' hesht prej ' + c.wait + ' ditësh.' : ': dërguar, pa përgjigje prej ' + c.wait + ' ditësh.');
      c.fu = { t: (c.wait >= 14 ? 'Përshkallëzo: ' : 'Pyet: ') + c.third, d: c.wait >= 14 ? [0, -1, 0][i % 3] : 2 + i % 6 };
    }
    cases.push(c);
  }

  /* Stage 3, item 6: every date becomes text in format.js (sq-MK, Europe/Skopje). Offsets are whole days from noon. */
  function date(off) { return window.RadhaFormat.short(new Date(TODAY.getTime() + off * 86400000), 'sq'); }
  function id(n) { return 'CLM-MK-2026-' + ('000000' + n).slice(-6); }

  function staffPhase(c, ref, ctx) {
    var phase = PHASE[c.phase] || PHASE.submitted;
    var matrix = window.RadhaMatrix;
    var access = matrix.checkAccess('staff', ref, ctx || matrix.PROFILES.drita);
    if (!access.allowed) return phase;
    try {
      var office = JSON.parse(sessionStorage.getItem('radha-office:' + access.dossier.tenantId) || '{}');
      return office && office.cases && office.cases[ref] === 'review' ? 'Në shqyrtim' : phase;
    } catch (error) {
      return 'Faza nuk u lexua';
    }
  }

  function staffCaseUpdate(c, ref, ctx) {
    try {
      var published = window.RadhaCasePublication?.readForStaff(ref);
      if (published) return published;
    } catch (error) {
      return { status: staffPhase(c, ref, ctx), nextUpdateDate: null, publicationUnavailable: true };
    }
    return { status: staffPhase(c, ref, ctx), nextUpdateDate: null };
  }

  function submittedPromises(submission, task) {
    if (submission.type !== 'flight' || typeof submission.dueAt !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(submission.dueAt) || !Number.isFinite(Date.parse(submission.dueAt))) return [];
    var dueText = window.RadhaFormat.weekday(submission.dueAt, 'sq');
    return [{
      says: 'Ju shkruajmë deri më: ' + dueText + ' (afat simulimi, jo SLA pilot).',
      key: 'intake.submitted.when',
      task: task,
      dueText: dueText
    }];
  }

  function staffUploadReceipts(dossier, submission) {
    var key = ['radha-member-upload', dossier.tenantId, dossier.memberId, dossier.ref].map(encodeURIComponent).join(':');
    var submitted = submission && submission.ref === dossier.ref &&
      submission.tenantId === dossier.tenantId && submission.memberId === dossier.memberId &&
      Array.isArray(submission.uploads) ? submission.uploads : [];
    try {
      var receipts = JSON.parse(sessionStorage.getItem(key) || '[]');
      if (!Array.isArray(receipts)) return null;
      var seen = new Set();
      return submitted.concat(receipts).filter(function (receipt) {
        if (!receipt || typeof receipt.name !== 'string' || !receipt.name.trim()) return false;
        var identity = JSON.stringify([receipt.name, receipt.size, receipt.modifiedAt]);
        if (seen.has(identity)) return false;
        seen.add(identity);
        return true;
      });
    } catch (error) {
      return null;
    }
  }

  /* ---- promise records -------------------------------------------------------------------------
     says  = the text exactly as the member's screen showed it (same catalogue key, same stored date)
     key   = the catalogue key both screens render
     task  = the staff task that keeps it;  due = day offset, or null with dueText
     ph    = the commitment is a ◇ placeholder until the owner approves it */
  cases.forEach(function (c) {
    c.branch = BRANCH;
    c.promises = [];
    c.flags = [];
    /* every submitted case got the confirmation screen of member-intake.html, which shows this one promise */
    if (c.phase === 'submitted' && c.n !== 151) c.promises.push({ says: 'Ju shkruajmë deri më ' + date(c.due), key: 'intake.submitted.when', task: c.fu.t, due: c.fu.d, ph: true });
  });
  function byN(n) { return cases.filter(function (c) { return c.n === n; })[0]; }
  byN(151).promises = [
    { says: 'Ju shkruajmë deri më: ' + window.RadhaFormat.weekday('2026-12-01', 'sq'), key: 'intake.submitted.when', task: 'Lexo rastin e ri dhe shkruaji anëtares', due: 1, ph: true }
  ];
  /* Stage 3, item 16: what staff see before writing a refusal. Synthetic. ◇ and R-37: which flags exist, who may
     record them, who may see them and on what legal basis are not decided. A flag is never shown to the member
     as a label and never changes what the member is entitled to; it changes how we contact them. */
  byN(119).flags = ['Ka kërkuar të kontaktohet me telefon, jo me shkrim', 'Gjuha e preferuar: shqip · lexim me ndihmë'];
  byN(135).flags = ['Në trajtim mjekësor: mos caktoni afate të shkurtra pa e pyetur'];
  byN(142).promises = [
    { says: 'Ne e kontrollojmë brenda një dite pune. Siguruesit ia dërgojmë vetëm kur tri kushtet më poshtë janë plotësuar', key: 'task.our_check', task: 'Kontrollo dokumentin; dërgoje te Siguruesi Alfa vetëm me marrëveshje, autorizim dhe bazë për ndarjen', due: null, dueText: '1 ditë pune pas ngarkimit', ph: true },
    { says: 'Një njoftim nuk ju arriti: SMS-ja e 28 nëntorit nuk u dorëzua te numri që mbaron me 417', key: 'notify.failed.body', task: 'Telefono anëtaren: njoftimi dështoi', due: 0, ph: false }
  ];

  /* The request the office itself issued (what, by when). It is a record, not a sentence written here. */
  function memberSees(c) {
    if (c.party === 'member') return 'Radha juaj. ' + c.why.split('.')[0].replace('Kërkuar', 'Na duhet') + ', deri më ' + date(c.due) + '.';
    if (c.party === 'third') return 'Presim palën tjetër: ' + c.third + ' · pa datë.';
    return 'Radha jonë.';
  }

  /* Promises that are not about a case. `seenBy` lists who may see the row at all:
     the handler of the member's cases must not see a complaint about that handling (◇, needs R-37). */
  var TASKS = [
    { id: 'PAG-2026-000318', kind: 'Pagesë e pakonfirmuar', member: 'Arta Krasniqi', says: 'Nëse konfirmimi nuk vjen deri nesër në 12:00, ju shkruajmë ne', key: 'membership.pending.our_step', task: 'Kontrollo pagesën te ofruesi i kartave dhe shkruaji anëtares', asg: 'DG', due: 1, at: '12:00', ph: true, href: 'member-join.html#unknown', seenBy: ['DG'] },
    { id: 'ANK-MK-2026-000007', kind: 'Ankesë', member: 'Arta Krasniqi', says: 'Ankesën e lexon një person që nuk e ka trajtuar rastin tuaj dhe përgjigjet brenda 15 ditësh', key: 'complaint.promise', task: 'Lexo ankesën dhe përgjigju me shkrim', asg: 'VS', due: 15, ph: true, href: 'member-account.html#complaintsent', seenBy: ['VS'] }
  ];

  var officeRoles = ['staff', 'branch_manager', 'admin', 'tenant_admin'];
  var staffCodes = { drita: 'DG', arsim: 'AB', vesna: 'VS', ljubica: 'LN' };
  var branchLabels = { 'shkup-qender': BRANCH, 'shkup-cair': 'Shkup Çair', tetove: 'Tetovë', prishtine: 'Prishtinë', peje: 'Pejë' };
  var memberNames = { arta: 'Arta Krasniqi', elire: 'Elirë Çela', bleona: 'Bleona Rama', besim: 'Besim Berisha', petar: 'Petar Georgiev' };

  function staffQueueScope() {
    var matrix = window.RadhaMatrix;
    var active = sessionStorage.getItem('radha-matrix-ctx') ? matrix.getCtx() : null;
    if (active && !officeRoles.includes(active.role)) return null;
    var profile = active || matrix.PROFILES.drita;
    return {
      preview: !active,
      actor: profile,
      code: staffCodes[profile.userId] || profile.userId,
      branch: branchLabels[profile.branchId] || 'Dega e profilit'
    };
  }

  function staffQueueCaseRef(item) { return item.refOverride || id(item.n); }

  function staffQueueCases(scope) {
    var actor = scope.actor;
    var matrix = window.RadhaMatrix;
    function matchesBranch(entry) {
      return (entry.tenantId || 'tenant_mk') === actor.tenantId && (entry.branchId || 'shkup-qender') === actor.branchId;
    }
    var result = new Map();
    if (matchesBranch({})) {
      cases.forEach(function (item) {
        var ref = staffQueueCaseRef(item);
        var fixture = matrix.CASES[ref];
        if (!scope.preview && fixture && (!matchesBranch(fixture) || fixture.state === 'closed')) return;
        result.set(ref, item);
      });
    }
    var submitted = scope.preview ? [] : matrix.readSubmissions(true);
    submitted.forEach(function (entry, index) {
      if (!entry || typeof entry.ref !== 'string' || !matchesBranch(entry) || entry.state === 'draft' || entry.state === 'closed') return;
      var type = Object.hasOwn(TYPE, entry.type) ? entry.type : 'other';
      var next = type === 'flight' ? 'Shqyrto kërkesën VONESA dhe kontrollo autorizimin' : 'Shqyrto kërkesën e re';
      var due = typeof entry.dueAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.dueAt) && Number.isFinite(Date.parse(entry.dueAt))
        ? Math.round((Date.parse(entry.dueAt) - Date.parse('2026-11-30')) / 86400000) : null;
      var owner = entry.assignedStaffId || 'drita';
      result.set(entry.ref, {
        n: result.get(entry.ref)?.n || 9000 + index,
        refOverride: entry.ref,
        title: (entry.title || TYPE[type]) + (entry.fl ? ' · ' + entry.fl : ''),
        member: memberNames[entry.memberId] || entry.memberName || entry.memberId || 'Anëtar',
        type: type, party: 'office', phase: 'submitted', asg: staffCodes[owner] || owner,
        fu: { d: due, t: next }, due: due,
        why: entry.desc || (entry.fl ? 'Fluturimi ' + entry.fl + (entry.dt ? ' · ' + entry.dt : '') : 'Kërkesë e re e paraqitur'),
        promises: submittedPromises(entry, next), flags: []
      });
    });
    return Array.from(result.values());
  }

  function staffQueueTaskProjection() {
    var contact = window.RadhaStaffContactLog.tasks();
    var byCase = new Map();
    contact.forEach(function (task) { if (!byCase.has(task.ref)) byCase.set(task.ref, task); });
    var entries = contact.concat(window.RadhaOfficeFollowups.tasks());
    entries.sort(function (a, b) { return a.days - b.days || a.id.localeCompare(b.id); });
    return { entries: entries, byCase: byCase };
  }

  function staffQueueOwner(item) {
    var handover = window.RadhaMatrix.readHandover(staffQueueCaseRef(item));
    var owner = handover && (handover.accepted ? handover.toId : handover.fromId);
    return owner ? staffCodes[owner] || owner : item.asg;
  }

  function staffQueueOwnerName(owner) {
    if (PEOPLE[owner]) return PEOPLE[owner];
    var profile = Object.values(window.RadhaMatrix.PROFILES).find(function (item) {
      return item.userId === owner || staffCodes[item.userId] === owner;
    });
    return profile ? profile.name || profile.label : owner;
  }

  /* one scope for every count: the branch */
  function branchCounts() {
    var o = { open: cases.length, office: 0, member: 0, third: 0, unassigned: 0 };
    cases.forEach(function (c) { o[c.party]++; if (!c.asg) o.unassigned++; });
    return o;
  }
  function branchManagerKey(tenantId, branch) {
    return 'radha-branch-mgr-' + tenantId + '-' + branch;
  }
  function adminBranches(tenantId) {
    var counts = branchCounts();
    var rows = tenantId === 'tenant_ks' ? [
      ['Prishtinë', 'KS-PR', 'Besnik Krasniqi', 5, [3, 1, 1], 0],
      ['Pejë', 'KS-PE', null, 2, [1, 0, 1], 1]
    ] : [
      [BRANCH, 'Bul. Partizanski Odredi 21', 'Ljubica Naumova', 4, [counts.office, counts.member, counts.third], counts.unassigned],
      ['Shkup Çair', 'Rr. Xhon Kenedi 9', 'Zana Ibrahimi', 2, [5, 4, 6], 1],
      ['Tetovë', 'Rr. Ilindenit 40', null, 1, [2, 1, 3], 4]
    ];
    rows.forEach(function (row) {
      try { row[2] = sessionStorage.getItem(branchManagerKey(tenantId, row[0])) || row[2]; } catch (err) {}
    });
    return rows;
  }
  window.RadhaData = { cases: cases, tasks: TASKS, BRANCH: BRANCH, branchCounts: branchCounts, adminBranches: adminBranches, branchManagerKey: branchManagerKey, PEOPLE: PEOPLE, ME: ME, PARTY: PARTY, PHASE: PHASE, TYPE: TYPE, date: date, id: id, memberSees: memberSees, staffPhase: staffPhase, submittedPromises: submittedPromises, staffUploadReceipts: staffUploadReceipts,
    staffCaseUpdate: staffCaseUpdate, staffQueueScope: staffQueueScope, staffQueueCases: staffQueueCases, staffQueueTaskProjection: staffQueueTaskProjection,
    staffQueueCaseRef: staffQueueCaseRef, staffQueueOwner: staffQueueOwner, staffQueueOwnerName: staffQueueOwnerName };
})();
