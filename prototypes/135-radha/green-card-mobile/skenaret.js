'use strict';

const palettes = {
  baza: { name: 'Baza 4216', detail: 'Gjelbër pylli · letër e ngrohtë', colors: ['#183e34', '#fffefa', '#fff1cc'] },
  kobalt: { name: 'Kobalt', detail: 'Blu e thellë · gur i çelët', colors: ['#162d51', '#fdfdff', '#234e99'] },
  kumbull: { name: 'Kumbull', detail: 'Kumbull e thellë · fildish', colors: ['#3e233d', '#fffdfb', '#703361'] },
};

const report = 'CLM-MK-2026-000142';
const roof = 'CLM-MK-2026-000148';
const greenCase = 'CLM-MK-2026-000164';
const screens = {
  public: ['Hyrja publike', 'public.html?pilot=shkup#entry'],
  signin: ['Hyrja në llogari', 'member-join.html?pilot=shkup#signin'],
  invite: ['Ftesa e zyrës', 'member-invite.html?pilot=shkup#inbox'],
  activation: ['Aktivizimi nga ftesa', 'member-invite.html?pilot=shkup'],
  expired: ['Ftesa e skaduar', 'member-invite.html?pilot=shkup'],
  home: ['Anëtari · Radha juaj', 'member-home.html?pilot=shkup&catalog=demo#invited'],
  pilot: ['Anëtari · Katalogu në pilot', 'member-home.html?pilot=shkup#help'],
  pilotMedical: ['Anëtari · Pilot me portën mjekësore të hapur', 'member-home.html?pilot=shkup&medical=open#help'],
  vonesa: ['VONESA · Prova sintetike', 'member-home.html?pilot=shkup&vonesa=1#turn'],
  roof: ['Anëtari · Dëmtim i çatisë nga stuhia', 'member-case.html?pilot=shkup&ref=' + roof + '#yours'],
  upload: ['Anëtari · Kërkesa për dokument', 'member-case.html?pilot=shkup&ref=' + report + '#upload'],
  receipt: ['Anëtari · Dëftesa e dokumentit', 'member-case.html?pilot=shkup&ref=' + report + '#ours'],
  renewal: ['Anëtari · Njoftimi i skadimit', 'njoftimi-skadimit.html'],
  renewalStaff: ['Stafi · Dërgimi i njoftimit të skadimit', 'njoftimi-skadimit.html'],
  queue: ['Stafi · Radha ime', 'zyra-shkup.html?view=queue&profile=drita'],
  handover: ['Stafi · Dorëzo rastin', 'zyra-shkup.html?view=handover&profile=drita&ref=' + report],
  agent: ['Agjenti · Referimi Green Card', 'green-card-shkup.html?role=agent'],
  green: ['Green Card · Ndarja kërkon kontroll', 'green-card-shkup.html?role=admin&ref=' + greenCase + '#gc-external-register'],
  greenRecipients: ['Green Card · Dokumentet sipas marrësit', 'green-card-shkup.html?role=admin&ref=' + greenCase + '#gc-external-register'],
  greenRevoked: ['Green Card · Autorizimi i tërhequr', 'green-card-shkup.html?role=admin&ref=' + greenCase + '#gc-external-register'],
  greenHistory: ['Green Card · Historiku i autorizimeve', 'green-card-shkup.html?role=admin&ref=' + greenCase + '#gc-authority'],
  manager: ['Menaxheri · Pasqyra e degës (pas pilotit, demonstrim)', 'zyra-role-shkup.html?role=manager'],
  admin: ['Administratori · Regjistri', 'zyra-role-shkup.html?role=admin'],
  import: ['Stafi · Importi dhe ftesat', 'ftesat-shkup.html?role=staff'],
  cash: ['Arka · Verifikimi nga kolegu', 'shitjet-shkup.html?view=cash&simulim=1&profile=arsim'],
  difference: ['Arka · Diferenca bankare', 'shitjet-shkup.html?view=cash&simulim=1&profile=arsim'],
  cashResolved: ['Arka · Rakordimi pas diferencës', 'shitjet-shkup.html?view=cash&simulim=1&profile=arsim'],
  closeDifference: ['Arka · Diferenca në mbylljen ditore (pas pilotit, demonstrim)', 'shitjet-shkup.html?view=close&simulim=1&profile=ljubica&day=2026-12-04'],
};

function screenPalette(screen, palette) {
  return screen === 'greenRecipients' && palette === 'baza' ? 'kobalt' : palette;
}

function screenURL(palette, screen, locale, theme, token) {
  palette = screenPalette(screen, palette);
  if (screen === 'renewal' || screen === 'renewalStaff') {
    const target = new URL(screens[screen][1], location.href);
    target.search = new URLSearchParams({ palette, theme, loc: locale, view: screen === 'renewal' ? 'sample' : 'staff' });
    return target.href;
  }
  const target = new URL(theme + '/' + palette + '/platforma/radha/' + screens[screen][1], location.href);
  target.searchParams.set('loc', locale);
  if (['activation', 'expired'].includes(screen)) target.searchParams.set('token', token);
  return target.href;
}

async function prepareGreenCard(green, screen) {
  await green.resetTrial();
  if (screen !== 'agent') {
    await green.run('agent', green.sourceRef, 'refer', {
      accidentDate: '2026-11-28', country: 'MK', vehicleCountry: 'DE',
      summary: 'Skenar sintetik për krahasimin e ndërfaqes.',
    });
    await green.run('staff', green.caseRef, 'assign', { next: 'Kontrolli i dokumenteve', date: '2026-12-18' });
    await green.run('staff', green.caseRef, 'requestDocument', { text: 'Kërkohet procesverbali i policisë.', date: '2026-12-18' });
    await green.run('member', green.caseRef, 'attach', { document: 'report' });
    const verification = {
      evidenceRef: 'GC-PROVE-001', evidenceVersion: '1', recipientScope: 'bureau',
      agreement: 'on', mandate: 'on', attestAuthority: 'on', jurisdiction: 'MK', expires: '2027-11-30',
    };
    if (screen === 'greenRecipients') {
      await green.run('member', green.caseRef, 'attach', { document: 'card' });
      Object.assign(verification, {
        recipientScope: 'bureau-and-insurer', bureauDocuments: 'report', insurerDocuments: 'card',
        sharing: 'on', attestSharing: 'on',
      });
    }
    await green.run('admin', green.caseRef, 'setAuthority', verification);
    if (screen === 'greenHistory') {
      await green.run('admin', green.caseRef, 'outbound', {
        party: 'bureau', channel: 'portal', externalRef: 'BYRO-PROVE-001',
        example: 'firstAuthority', language: 'sq', text: green.registerExample('firstAuthority', 'sq'), date: '2026-12-18'
      });
    }
    if (['greenRevoked', 'greenHistory'].includes(screen)) await green.run('admin', green.caseRef, 'revoke');
    if (screen === 'greenHistory') {
      await green.run('admin', green.caseRef, 'setAuthority', { ...verification, evidenceVersion: '2' });
    }
  }
}

async function prepareScreen(screen) {
  const trial = window.RadhaImportTrial;
  const access = window.RadhaPilotAccess;
  const green = window.GreenCardTrial;
  const baselineGreen = window.GreenCardBaselineTrial;
  const cash = window.Stage6SalesStore;
  const documentStore = window.RadhaDocumentFollowup;
  const memberScreens = ['home', 'pilot', 'pilotMedical', 'vonesa', 'roof', 'upload', 'receipt'];
  const renewalScreen = screen === 'renewal' || screen === 'renewalStaff';
  const membershipScreens = ['invite', 'activation', 'expired', 'renewal', 'renewalStaff', ...memberScreens];

  if (membershipScreens.includes(screen)) {
    localStorage.removeItem(trial.KEY);
    await green.resetTrial();
    await baselineGreen.resetTrial();
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('radha-document-followup-v1:')) localStorage.removeItem(key);
    }
    sessionStorage.removeItem('radha-shkup-fable-import-session');
    await trial.uploadCorrected('staff');
    for (const issue of RadhaImportSheet.resolutions) await trial.resolveIssue('staff', issue);
    await trial.submitReview('staff');
    const review = await trial.decideDuplicate('admin', 'individual', 'Vendim sintetik për krahasimin.');
    await trial.stageApproved('admin', trial.fixture.revision, RadhaImportSheet.eligible(review).length, review.duplicate.fingerprint);
    await trial.commitImport('owner', trial.fixture.revision);
    await trial.issueWave('owner');
    await trial.retryDelivery('staff');
    const token = trial.deliveredInvite().token;
    if (screen === 'expired') {
      const draft = JSON.parse(localStorage.getItem(trial.KEY));
      draft.wave.expiresAt = 0;
      localStorage.setItem(trial.KEY, JSON.stringify(draft));
    }
    if (renewalScreen || memberScreens.includes(screen)) {
      if (!await access.activate(token, 'fjaleprove2026')) throw new Error('Ftesa e provës nuk u aktivizua.');
      if (renewalScreen) {
        sessionStorage.removeItem('radha-expiry-rehearsal-v1');
        return token;
      }
      access.memberHref(true);
      if (screen === 'receipt' && documentStore.memberReceived(report).length === 0) {
        const document = new File(['%PDF-1.4\nInterdomestik — dokument sintetik\n%%EOF'], 'Raporti-sintetik.pdf',
          { type: 'application/pdf', lastModified: Date.UTC(2026, 11, 4, 9) });
        await documentStore.saveMemberUpload(report, document);
      }
    }
    return token;
  }

  if (['green', 'greenRecipients', 'greenRevoked', 'greenHistory', 'manager', 'admin', 'agent'].includes(screen)) {
    await prepareGreenCard(green, screen);
    if (screen !== 'greenRecipients') await prepareGreenCard(baselineGreen, screen);
  }

  if (['cash', 'difference', 'cashResolved', 'closeDifference'].includes(screen)) {
    const gallery = new URL(location.href);
    const rehearsal = new URL(gallery);
    const options = rehearsal.searchParams.getAll('simulim');
    if (options.length && (options.length !== 1 || options[0] !== '1')) throw Error('Cash rehearsal is disabled.');
    rehearsal.searchParams.set('simulim', '1');
    history.replaceState(history.state, '', rehearsal);
    try {
      localStorage.removeItem(cash.key);
      const receive = (buyer, paidAt) => cash.act('recordCash', { buyer, amount: '1240' }, 'drita', true, () => paidAt);
      await receive('A', '2026-12-03T23:01:00.000Z');
      if (screen === 'closeDifference') await receive('B', '2026-12-03T22:59:00.000Z');
      if (screen !== 'cash') {
        const receipt = cash.get('arsim', true).cash[0].receipt;
        await cash.act('verifyCash', { receipt }, 'arsim', true);
        await cash.act('offerCash', { receipt, recipient: 'arsim' }, 'drita', true);
        await cash.act('acceptCash', { receipt }, 'arsim', true);
        await cash.act('depositCash', { receipt, reference: 'DEP-PROVE-001', amount: '1240' }, 'arsim', true);
        await cash.act('reconcileCash', { receipt, statement: 'BANK-PROVE-001', reference: 'DEP-PROVE-001', amount: '1200' }, 'arsim', true);
        if (screen === 'cashResolved') {
          await cash.act('activateCash', { receipt }, 'arsim', true);
          await cash.act('reconcileCash', { receipt, statement: 'BANK-PROVE-002', reference: 'DEP-PROVE-001', amount: '1240' }, 'arsim', true);
        }
      }
    } finally {
      if (location.href === rehearsal.href) history.replaceState(history.state, '', gallery);
    }
  }
  return null;
}
