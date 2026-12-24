// Performance rehearsal: the small fixed set of journeys. Each step waits for the settled result that
// a person would see; every text it writes is marked as rehearsal text.
import { randomUUID } from 'node:crypto';

import { measureInteraction, measureKeyAction, measureNavigation } from './page-measures.mjs';

const RESULT_LIMIT = { state: 'visible', timeout: 30_000 };
const NAVIGATION = ['firstByte', 'largestPaint'];
const FULL = [...NAVIGATION, 'interaction', 'keyAction'];

const shown = (page, id) => page.getByTestId(id).filter({ visible: true }).first();

async function chooseNecessaryCookies(page) {
  const decline = shown(page, 'cookie-consent-decline');
  if (await decline.isVisible()) await decline.click();
}

async function signIn({ page, session, password, url, report }) {
  await measureNavigation(page, url('/login'), shown(page, 'login-form'), report);
  await chooseNecessaryCookies(page);
  const email = shown(page, 'login-email');
  await measureInteraction(page, () => email.pressSequentially(session.email.slice(0, 1)), report);
  await email.fill(session.email);
  await shown(page, 'login-password').fill(password);
  const arrival = session.role === 'staff' ? 'staff-page-ready' : 'member-dashboard-ready';
  await measureKeyAction(
    () => shown(page, 'login-submit').click(),
    () => shown(page, arrival).waitFor(RESULT_LIMIT),
    report
  );
}

async function openCase({ page, session, url, report }) {
  const search = shown(page, 'member-claims-search-input');
  await measureNavigation(page, url('/member/claims'), search, report);
  await measureInteraction(page, () => search.press('a'), report);
  await search.fill('');
  const link = page.locator(`a[href$="/member/claims/${session.caseId}"]:visible`).first();
  await link.waitFor(RESULT_LIMIT);
  await measureKeyAction(
    () => link.click(),
    () => shown(page, 'member-claim-progress-summary').waitFor(RESULT_LIMIT),
    report
  );
}

async function sendMessage({ page, url, report }, path, region) {
  const panel = page.getByTestId(region).filter({ visible: true }).last();
  const input = panel.getByTestId('message-input');
  await measureNavigation(page, url(path), input, report);
  const text = `Rehearsal message ${randomUUID()}`;
  await measureInteraction(page, () => input.pressSequentially('R'), report);
  await input.fill(text);
  await measureKeyAction(
    () => panel.getByTestId('send-message-button').click(),
    async () => {
      // The field is emptied only after the server has stored the message; until then the text on
      // the page is the sender's own copy.
      await page.waitForFunction(field => field.value === '', await input.elementHandle(), {
        timeout: RESULT_LIMIT.timeout,
      });
      await panel.getByText(text, { exact: true }).waitFor(RESULT_LIMIT);
    },
    report
  );
}

async function searchQueue({ page, url, report }) {
  const search = shown(page, 'staff-claims-search-input');
  await measureNavigation(page, url('/staff/claims'), search, report);
  const title = (await shown(page, 'staff-claim-title').textContent())?.trim();
  if (!title) throw new Error('The queue shows no case to search for');
  await measureInteraction(page, () => search.press('a'), report);
  await search.fill(title);
  await measureKeyAction(
    () => shown(page, 'staff-claims-search-submit').click(),
    async () => {
      await page.waitForURL(at => at.searchParams.get('search') === title, { timeout: 30_000 });
      await page
        .getByTestId('staff-claim-title')
        .filter({ hasText: title, visible: true })
        .first()
        .waitFor(RESULT_LIMIT);
    },
    report
  );
}

function sendEvidence({ caseId, locale, name }) {
  const form = new FormData();
  const file = new File([`%PDF-1.4\n% rehearsal ${name}\n%%EOF\n`], name, {
    type: 'application/pdf',
  });
  const fields = { claimId: caseId, category: 'evidence', locale, file };
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  form.set('aiExtractionConsentGranted', 'false');
  return fetch('/api/claims/evidence-upload', { method: 'POST', body: form }).then(
    response => response.status,
    () => 0
  );
}

/** The first attempt is cut on purpose; the time counts from the second attempt to its record. */
async function recoverUpload({ page, session, url, report }) {
  const ready = shown(page, 'member-claim-progress-summary');
  await measureNavigation(page, url(`/member/claims/${session.caseId}`), ready, report);
  const request = {
    caseId: session.caseId,
    locale: session.locale,
    name: `rehearsal-${randomUUID()}.pdf`,
  };
  const pattern = '**/api/claims/evidence-upload';
  await page.route(pattern, route => route.abort('connectionreset'), { times: 1 });
  if ((await page.evaluate(sendEvidence, request)) !== 0) throw new Error('The cut did not happen');
  let status = 0;
  await measureKeyAction(
    async () => {
      status = await page.evaluate(sendEvidence, request);
    },
    async () => {
      if (status !== 200) throw new Error(`The second upload answered ${status}`);
    },
    report
  );
}

export const JOURNEYS = Object.freeze([
  { name: 'sign-in', actor: 'everyone', measures: FULL, run: signIn },
  { name: 'member-opens-case', actor: 'member', measures: FULL, run: openCase },
  {
    name: 'member-writes',
    actor: 'member',
    measures: FULL,
    run: context =>
      sendMessage(
        context,
        `/member/claims/${context.session.caseId}`,
        'member-claim-detail-messaging'
      ),
  },
  { name: 'staff-searches', actor: 'staff', measures: FULL, run: searchQueue },
  {
    name: 'staff-replies',
    actor: 'staff',
    measures: FULL,
    run: context =>
      sendMessage(
        context,
        `/staff/claims/${context.session.caseId}`,
        'staff-claim-detail-messaging'
      ),
  },
  {
    name: 'upload-recovery',
    actor: 'member',
    measures: [...NAVIGATION, 'keyAction'],
    run: recoverUpload,
  },
]);

export const TENANTS = Object.freeze(['mk', 'ks']);

/** Whether a session runs this journey. */
export const takesPart = (journey, session) =>
  journey.actor === 'everyone' || journey.actor === session.role;

/** Every row the result must hold, with its sample count. */
export function expectedRows(journeys, sessions, waves) {
  return journeys.flatMap(journey =>
    TENANTS.flatMap(tenant => {
      const taking = sessions.filter(
        session => session.tenant === tenant && takesPart(journey, session)
      );
      return taking.length === 0
        ? []
        : journey.measures.map(measure => ({
            journey: journey.name,
            tenant,
            measure,
            count: taking.length * waves,
          }));
    })
  );
}
