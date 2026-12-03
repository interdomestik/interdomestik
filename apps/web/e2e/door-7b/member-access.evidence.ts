import { randomUUID } from 'node:crypto';
import auth from '../../src/messages/en/auth.json';
import messages from '../../src/messages/en/legal-acceptance.json';
import texts from '../../src/messages/en/legal-documents.json';
import { routes } from '../routes';
import { expect, signIn, test } from './door.fixture';
import { clickPrivateDoorLink, withPrivateCredentialStep } from './private-credential.fixture';

test('the MK member must record both current legal attestations before using the portal', async ({
  openDoor,
}, info) => {
  const [
    { and, db, E2E_PASSWORD, E2E_USERS, eq, legalAcceptances, user },
    { currentLegalDocuments, digestLegalDocument },
    { requestFromDoor },
  ] = await Promise.all([
    import('@interdomestik/database'),
    import('@interdomestik/domain-privacy/acceptance'),
    import('../fixtures/one-door.fixture'),
  ]);
  const id = 'golden_mk_member_unaccepted';
  const email = 'unaccepted.member@example.test';
  const row = await db.query.user.findFirst({ where: and(eq(user.id, id), eq(user.email, email)) });
  const identity = {
    id,
    tenantId: E2E_USERS.MK_MEMBER.tenantId,
    role: 'member',
    branchId: E2E_USERS.MK_MEMBER.branchId,
  };
  expect(row).toMatchObject(identity);

  const member = await openDoor();
  await signIn(member.page, member.origin, info, 'en', email, E2E_PASSWORD, identity);
  const step = member.page.getByTestId('acceptance-step-ready');
  await expect(step).toBeVisible();
  await member.visit(routes.memberClaims('en'), 'acceptance-step-ready');
  await expect(member.page.getByTestId('member-dashboard-ready')).toHaveCount(0);

  const claimsUrl = `${member.origin}/api/claims`;
  const blocked = await requestFromDoor(member.page, claimsUrl);
  expect(blocked.status).toBe(403);
  expect(JSON.parse(blocked.body.toString('utf8'))).toEqual({ error: 'acceptance_required' });

  const copy = messages['legal-acceptance'];
  async function readPresentedDocument({ kind, version }: (typeof currentLegalDocuments)[number]) {
    const section = step.getByTestId(`legal-document-${kind}`);
    if ((await section.getAttribute('open')) === null) await section.locator('summary').click();
    const blocks = section.getByTestId('legal-document-text');
    const catalogue = texts['legal-documents'][kind] as Readonly<Record<string, { title: string }>>;
    await expect(blocks.first()).toBeVisible();
    await expect(blocks.first()).toHaveText(catalogue[version].title);
    return {
      kind,
      version,
      locale: 'en',
      digest: digestLegalDocument(await blocks.allTextContents()),
    };
  }

  // Expand the legal sections on the same page in catalogue order before accepting either one.
  const presented: Awaited<ReturnType<typeof readPresentedDocument>>[] = [];
  await currentLegalDocuments.reduce(
    (previous, doc) =>
      previous.then(async () => {
        presented.push(await readPresentedDocument(doc));
      }),
    Promise.resolve()
  );
  const proceed = step.getByRole('button', { name: copy.continue });
  await expect(proceed).toBeDisabled();
  await step.getByRole('checkbox', { name: copy.acceptTerms }).check();
  await expect(proceed).toBeDisabled();
  await step.getByRole('checkbox', { name: copy.acknowledgePrivacyNotice }).check();
  await proceed.click();
  await expect(step).toHaveCount(0);
  await member.visit(routes.member('en'), 'member-dashboard-ready');
  expect((await requestFromDoor(member.page, claimsUrl)).status).toBe(200);

  const stored = await db
    .select({
      kind: legalAcceptances.documentKind,
      version: legalAcceptances.documentVersion,
      locale: legalAcceptances.locale,
      digest: legalAcceptances.textSha256,
      acceptedAt: legalAcceptances.acceptedAt,
    })
    .from(legalAcceptances)
    .where(
      and(eq(legalAcceptances.subjectUserId, id), eq(legalAcceptances.tenantId, identity.tenantId))
    );
  expect(stored).toHaveLength(presented.length);
  expect(stored).toEqual(
    expect.arrayContaining(presented.map(item => ({ ...item, acceptedAt: expect.any(String) })))
  );
});

test('the existing activation password transport delivers and redeems a same-door link', async ({
  openDoor,
}, info) => {
  const [{ E2E_USERS }, { requireDoorActor }, { api, json }] = await Promise.all([
    import('@interdomestik/database'),
    import('../fixtures/one-door-data.fixture'),
    import('../gate/s5-otp-mailbox.fixture'),
  ]);
  const smtp = process.env.E2E_SMTP_HOST?.trim() ?? '';
  if (!['127.0.0.1', 'localhost', '::1'].includes(smtp) || !process.env.E2E_MAILPIT_API) {
    throw new Error('Activation transport requires the isolated loopback SMTP and Mailpit fixture');
  }
  const identity = await requireDoorActor('KS_MEMBER_EMPTY');
  const { email } = E2E_USERS.KS_MEMBER_EMPTY;
  const recipient = `to:"${email}"`;
  const search = api(`search?query=${encodeURIComponent(recipient)}`);
  const list = () =>
    fetch(search, { redirect: 'error', signal: AbortSignal.timeout(5_000) }).then(
      json<{ messages: { ID: string; Subject: string }[] }>
    );
  const existing = new Set((await list()).messages.map(message => message.ID));
  const member = await openDoor();
  await member.visit(routes.forgotPassword('en'), 'domcontentloaded');
  const form = member.page.locator('form').filter({ has: member.page.locator('#email') });
  await form.locator('#email').fill(email);
  await form.getByRole('button', { name: auth.auth.passwordRecovery.sendLink }).click();
  await expect(member.page.getByTestId('forgot-password-success')).toBeVisible();

  let mailId: string | undefined;
  await expect
    .poll(
      async () => {
        const inbox = await list();
        mailId = inbox.messages.find(
          message => message.Subject === 'Set your password' && !existing.has(message.ID)
        )?.ID;
        return Boolean(mailId);
      },
      { timeout: 30_000, message: 'the local catcher received the new credential mail' }
    )
    .toBe(true);
  if (!mailId) throw new Error('Missing local credential mail');
  const mail = await json<{ Text: string }>(
    await fetch(api(`message/${encodeURIComponent(mailId)}`), {
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
    })
  );
  const href = /^Set password: (\S+)$/mu.exec(mail.Text)?.[1] ?? '';
  const link = URL.canParse(href) ? new URL(href) : null;
  if (
    !link ||
    link.origin !== member.origin ||
    link.username ||
    link.password ||
    !/^\/api\/auth\/reset-password\/[^/]+$/u.test(link.pathname)
  ) {
    throw new Error('Credential mail did not contain a link on the exact configured door');
  }

  const password = `Door7b-${randomUUID()}!`;
  await withPrivateCredentialStep(member.page, async () => {
    await clickPrivateDoorLink(member.page, member.origin, `${link.pathname}${link.search}`);
    await expect
      .poll(() => {
        const landed = new URL(member.page.url());
        return (
          landed.origin === member.origin &&
          landed.pathname === routes.resetPassword('en') &&
          landed.searchParams.has('token')
        );
      })
      .toBe(true);
    const reset = member.page.getByRole('form', { name: auth.auth.passwordRecovery.formLabel });
    await expect(reset).toHaveAttribute('data-hydrated', 'true');
    await reset.locator('#password').fill(password);
    await reset.locator('#confirmPassword').fill(password);
    await reset.getByRole('button', { name: auth.auth.passwordRecovery.resetTitle }).click();
    await expect.poll(() => new URL(member.page.url()).pathname).toBe(routes.login('en'));
    await signIn(member.page, member.origin, info, 'en', email, password, identity);
    await member.visit(routes.member('en'), 'member-dashboard-ready');
  });
});
