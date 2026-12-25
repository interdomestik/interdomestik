'use client';

import {
  createMemberSupportHandoff,
  type MemberSupportHandoffInput,
} from '@/actions/support-handoffs/create';
import { getLatestMemberSupportHandoff } from '@/actions/support-handoffs/receipt';
import { useRouter } from '@/i18n/routing';
import { Button } from '@interdomestik/ui';
import { Send } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { sessionHasEnded } from '@/features/member/session-ended';

import styles from './member-help.module.css';
import { SupportHandoffFields, type MemberClaimChoice } from './_support-handoff-fields';

const MIN_MESSAGE = 10;

type Problem =
  | 'tooShort'
  /** The server answered no. */
  | 'refused'
  | 'signedOut'
  /** The answer is missing: the message may be with the office. */
  | 'unknown'
  /** The office was asked again and does not have it. */
  | 'notArrived';

type Text = Pick<MemberSupportHandoffInput, 'subject' | 'message'>;

// The server stores the subject and the message in this form (create-input.ts).
const sameText = (sent: Text, stored: Text) =>
  sent.subject.trim().replace(/\s+/g, ' ') === stored.subject &&
  sent.message.trim() === stored.message;

function readForm(form: HTMLFormElement): MemberSupportHandoffInput {
  const data = new FormData(form);
  const text = (name: string) => {
    const value = data.get(name);
    return typeof value === 'string' ? value : '';
  };
  return {
    claimId: text('claimId'),
    contactPreference: text('contactPreference') as MemberSupportHandoffInput['contactPreference'],
    message: text('message'),
    source: text('sourceClaimId') ? 'member_claim_detail' : 'member_help',
    sourceClaimId: text('sourceClaimId'),
    subject: text('subject'),
  };
}

/** A fault of the server says nothing about what it had saved before; only an answer refuses. */
function problemOf(code: string | undefined): Problem {
  if (code === 'UNAUTHORIZED') return 'signedOut';
  return code === 'INTERNAL_SERVER_ERROR' || code === 'SERVICE_UNAVAILABLE' ? 'unknown' : 'refused';
}

/** Writes to the office. The text stays in the fields until the server has confirmed it. */
export function MemberSupportHandoffForm({
  claimOptions,
  latestHandoffId,
  selectedClaimId = null,
  sourceClaimId = null,
}: Readonly<{
  claimOptions: readonly MemberClaimChoice[];
  /** The newest message the office had when the page was read. */
  latestHandoffId: string | null;
  selectedClaimId?: string | null;
  sourceClaimId?: string | null;
}>) {
  const t = useTranslations('claims.memberCase.help');
  const locale = useLocale();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const inFlight = useRef(false);
  const [hydrated, setHydrated] = useState(false);
  const [working, setWorking] = useState<'sending' | 'checking' | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  useEffect(() => setHydrated(true), []);

  /** One call at a time, decided before React draws the waiting button. */
  const run = async (kind: 'sending' | 'checking', work: () => Promise<Problem | null>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setWorking(kind);
    setProblem(current => (kind === 'checking' ? current : null));
    try {
      setProblem(await work());
    } catch (error) {
      console.error('Message to the office: no answer', error);
      // Without a session the request never reaches the office.
      setProblem((await sessionHasEnded()) ? 'signedOut' : 'unknown');
    } finally {
      inFlight.current = false;
      setWorking(null);
    }
  };

  const open = (handoffId: string) =>
    router.replace(`/member/help?support=created&handoffId=${encodeURIComponent(handoffId)}`);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = readForm(event.currentTarget);
    if (input.message.trim().length < MIN_MESSAGE) {
      setProblem('tooShort');
      event.currentTarget.querySelector('textarea')?.focus();
      return;
    }
    void run('sending', async () => {
      const result = await createMemberSupportHandoff(input);
      if (!result.success) return problemOf(result.code);
      if (!result.data) return 'unknown';
      open(result.data.id);
      return null;
    });
  };

  const check = () =>
    void run('checking', async () => {
      const result = await getLatestMemberSupportHandoff();
      // Without an answer about the message nothing new is known.
      if (!result.success || !result.data) return 'unknown';
      const stored = result.data.receipt;
      const arrived =
        stored !== null &&
        stored.handoffId !== latestHandoffId &&
        form.current !== null &&
        sameText(readForm(form.current), stored);
      if (!arrived) return 'notArrived';
      open(stored.handoffId);
      return null;
    });

  // While it is not known whether the message arrived, sending again could send it twice.
  const unknown = problem === 'unknown';
  return (
    <form
      ref={form}
      className={styles.form}
      data-hydrated={hydrated ? 'true' : 'false'}
      data-testid="member-support-handoff-form"
      onSubmit={submit}
    >
      {sourceClaimId ? <input type="hidden" name="sourceClaimId" value={sourceClaimId} /> : null}
      <SupportHandoffFields
        claimOptions={claimOptions}
        messageError={problem === 'tooShort' ? t('tooShort') : null}
        readOnly={unknown || working !== null}
        selectedClaimId={selectedClaimId}
      />
      {problem && problem !== 'tooShort' ? (
        <div
          className={styles.notice}
          data-testid={`member-support-handoff-${problem}`}
          data-tone={unknown ? 'attention' : 'failed'}
          role="alert"
        >
          <p>{t(problem)}</p>
          {problem === 'signedOut' ? (
            <a className={styles.link} href={`/${locale}/login`} rel="noopener" target="_blank">
              {t('signIn')}
            </a>
          ) : null}
        </div>
      ) : null}
      {unknown ? (
        <Button
          type="button"
          size="xl"
          data-testid="member-support-handoff-check"
          loading={working === 'checking'}
          loadingLabel={t('checking')}
          onClick={check}
        >
          {t('check')}
        </Button>
      ) : (
        <Button
          type="submit"
          size="xl"
          data-testid="member-support-handoff-submit"
          disabled={!hydrated}
          loading={working === 'sending'}
          loadingLabel={t('sending')}
        >
          {t(problem && problem !== 'tooShort' ? 'retry' : 'submit')}
          <Send aria-hidden="true" />
        </Button>
      )}
    </form>
  );
}
