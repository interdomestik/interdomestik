'use client';

import { Label, Textarea } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

import styles from './member-help.module.css';

export type MemberClaimChoice = Readonly<{
  id: string;
  claimNumber: string | null;
  title: string | null;
}>;

const CONTACTS = ['staff_reply', 'phone', 'email', 'whatsapp'] as const;

const claimName = (claim: MemberClaimChoice, fallback: string) =>
  [claim.claimNumber, claim.title].filter(Boolean).join(' · ') || fallback;

/** What the member writes. Uncontrolled: a failed answer never touches the text. */
export function SupportHandoffFields({
  claimOptions,
  messageError,
  readOnly,
  selectedClaimId,
}: Readonly<{
  claimOptions: readonly MemberClaimChoice[];
  messageError: string | null;
  readOnly: boolean;
  selectedClaimId: string | null;
}>) {
  const t = useTranslations('claims.memberCase.help');
  return (
    <>
      <div className={styles.field}>
        <Label htmlFor="support-subject">{t('subject')}</Label>
        <input
          id="support-subject"
          name="subject"
          className={styles.control}
          data-testid="member-support-handoff-subject"
          maxLength={120}
          readOnly={readOnly}
          required
        />
      </div>
      <div className={styles.field}>
        <Label htmlFor="support-message">{t('message')}</Label>
        <Textarea
          id="support-message"
          name="message"
          className={styles.control}
          aria-describedby={messageError ? 'support-message-error' : undefined}
          aria-invalid={messageError ? true : undefined}
          data-testid="member-support-handoff-message"
          maxLength={2000}
          readOnly={readOnly}
          required
        />
        {messageError ? (
          <p id="support-message-error" className={styles.error} role="alert">
            {messageError}
          </p>
        ) : null}
      </div>
      <div className={styles.pair}>
        <div className={styles.field}>
          <Label htmlFor="support-claim">{t('claim')}</Label>
          <select
            id="support-claim"
            name="claimId"
            className={styles.control}
            data-testid="member-support-handoff-claim"
            defaultValue={selectedClaimId ?? ''}
            disabled={readOnly}
          >
            <option value="">{t('noClaim')}</option>
            {claimOptions.map(claim => (
              <option key={claim.id} value={claim.id}>
                {claimName(claim, t('claim'))}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <Label htmlFor="support-contact-preference">{t('contact')}</Label>
          <select
            id="support-contact-preference"
            name="contactPreference"
            className={styles.control}
            data-testid="member-support-handoff-contact-preference"
            defaultValue="staff_reply"
            disabled={readOnly}
          >
            {CONTACTS.map(contact => (
              <option key={contact} value={contact}>
                {t(`contacts.${contact}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
    </>
  );
}
