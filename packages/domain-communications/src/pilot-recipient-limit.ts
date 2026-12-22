import type { EmailTemplate } from './email/templates/types';
import { isAutomatedEmail, selectEmailRecipients, type EmailRecipients } from './non-sending-email';
import { recordAllowListRefusal } from './recipient-allow-list';

type Env = Readonly<NodeJS.Dict<string>>;

// The approved synthetic recipients: m0001 to m1400 (docs/engineering/DIRECTION-QUESTIONS.md).
const PILOT_TEST_ADDRESS = /^pilot-test\+m(\d{4})@interdomestik\.com$/;
const LAST_PILOT_TEST_NUMBER = 1400;

/**
 * True only for the bare address exactly as approved. The raw value is compared, before any
 * parsing or case folding, so a display name, list, second tag or look-alike letter never matches.
 */
export function isPilotTestAddress(value: unknown): boolean {
  const number = typeof value === 'string' ? PILOT_TEST_ADDRESS.exec(value)?.[1] : undefined;
  return number !== undefined && Number(number) >= 1 && Number(number) <= LAST_PILOT_TEST_NUMBER;
}

/** Only an explicitly named production, outside automation, is free of the pilot limit. */
function isNamedProduction(env: Env = process.env): boolean {
  return (
    !isAutomatedEmail() &&
    // Also automation in apps/web/src/lib/runtime-environment.ts, matched exactly as there.
    env.CI !== 'true' &&
    env.NODE_ENV !== 'test' &&
    env.INTERDOMESTIK_DEPLOY_ENV?.trim().toLowerCase() === 'production' &&
    // A preview of the production project can inherit its deployment name.
    [env.VERCEL_ENV, env.VERCEL_TARGET_ENV].every(
      value => !value?.trim() || value.trim().toLowerCase() === 'production'
    )
  );
}

/**
 * The recipients one mail may go to. A mail that carries `recipientLimit: 'pilot_test'` reaches,
 * outside production, one approved pilot-test address or nobody. The general recipient policy
 * applies on top of that, and alone to every other mail.
 */
export function selectMailRecipients(
  to: EmailRecipients,
  mail: Pick<EmailTemplate, 'recipientLimit'>,
  automatedCatcher = false
): string | string[] {
  if (mail.recipientLimit === 'pilot_test' && !isNamedProduction() && !isPilotTestAddress(to)) {
    recordAllowListRefusal('not_pilot_test_address');
    return '';
  }
  return selectEmailRecipients(to, automatedCatcher);
}
