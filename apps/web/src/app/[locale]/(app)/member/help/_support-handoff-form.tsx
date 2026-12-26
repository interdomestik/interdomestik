'use client';

import {
  createMemberSupportHandoff,
  type MemberSupportHandoffInput,
} from '@/actions/support-handoffs/create';
import { getMemberSupportHandoffOfDraft } from '@/actions/support-handoffs/receipt';
import { sessionHasEnded } from '@/features/member/session-ended';
import { useRouter } from '@/i18n/routing';
import { createClientUuidV4 } from '@/lib/client-request-id';
import { Button } from '@interdomestik/ui';
import { Send } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';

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
  /** Still missing, and the office cannot be asked without a session. */
  | 'unknownSignedOut'
  /** The office was asked by the id of the draft and has nothing stored for it. */
  | 'notArrived';

type Outcome = { opens: string } | { problem: Problem };

type FormProps = Readonly<{
  claimOptions: readonly MemberClaimChoice[];
  /** The member the page was opened for. */
  memberId: string;
  selectedClaimId?: string | null;
  sourceClaimId?: string | null;
}>;

function readForm(
  form: HTMLFormElement,
  draft: Pick<MemberSupportHandoffInput, 'operationId' | 'writtenAs'>
): MemberSupportHandoffInput {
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
    ...draft,
  };
}

const isUnknown = (problem: Problem | null) =>
  problem === 'unknown' || problem === 'unknownSignedOut';

/**
 * What a refusing answer proves. A fault of the server says nothing about what it had saved. After
 * a lost answer a missing session or another account says nothing about the earlier sending either.
 */
function problemOf(code: string | undefined, unsettled: boolean): Problem {
  if (code === 'UNAUTHORIZED') return unsettled ? 'unknownSignedOut' : 'signedOut';
  if (code === 'INTERNAL_SERVER_ERROR' || code === 'SERVICE_UNAVAILABLE') return 'unknown';
  return unsettled && code !== 'VALIDATION_ERROR' ? 'unknown' : 'refused';
}

/**
 * Writes to the office. A draft belongs to the account and the case under which it was begun: when
 * either changes, the text is dropped and never sent under the other name.
 */
export function MemberSupportHandoffForm(props: FormProps) {
  const { memberId, selectedClaimId = null, sourceClaimId = null } = props;
  const [draft, setDraft] = useState(0);
  return (
    <Draft
      key={JSON.stringify([memberId, selectedClaimId, sourceClaimId, draft])}
      {...props}
      onDone={() => setDraft(draft + 1)}
    />
  );
}

/** One draft with one id. The text stays in the fields until the server has confirmed it. */
function Draft({
  claimOptions,
  memberId,
  onDone,
  selectedClaimId = null,
  sourceClaimId = null,
}: FormProps & Readonly<{ onDone: () => void }>) {
  const t = useTranslations('claims.memberCase.help');
  const locale = useLocale();
  const router = useRouter();
  const [operationId] = useState(createClientUuidV4);
  const shown = useRef(false);
  /** The stored message, and whether this page has led to its confirmation. */
  const stored = useRef<{ id: string; opened: boolean } | null>(null);
  const inFlight = useRef(false);
  const [hydrated, setHydrated] = useState(false);
  const [working, setWorking] = useState<'sending' | 'checking' | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  // Set by a lost answer: from then on only this very message may be sent again.
  const [unsettled, setUnsettled] = useState<MemberSupportHandoffInput | null>(null);
  const openStored = () => {
    if (!stored.current) return;
    stored.current.opened = true;
    const id = encodeURIComponent(stored.current.id);
    router.replace(`/member/help?support=created&handoffId=${id}`);
  };
  const onShow = useEffectEvent(() => {
    // The router keeps a page that was left and shows it again as it was: a sent draft is over.
    if (stored.current?.opened) onDone();
    else openStored();
  });
  useEffect(() => {
    shown.current = true;
    setHydrated(true);
    onShow();
    return () => {
      shown.current = false;
    };
  }, []);

  /** One call at a time, decided before React draws the waiting button. */
  const run = async (
    kind: 'sending' | 'checking',
    input: MemberSupportHandoffInput,
    work: () => Promise<Outcome>
  ) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setWorking(kind);
    if (kind === 'sending') setProblem(null);
    let outcome: Outcome;
    try {
      outcome = await work();
    } catch (error) {
      console.error('Message to the office: no answer', error);
      // The message may be stored, with or without a session now.
      outcome = { problem: (await sessionHasEnded()) ? 'unknownSignedOut' : 'unknown' };
    }
    if ('opens' in outcome) {
      // The form stays closed until the page of the confirmation has replaced it. Nobody is led
      // there from another page: a draft that is not shown opens it when the member comes back,
      // and a dropped one never does.
      stored.current = { id: outcome.opens, opened: false };
      if (shown.current) openStored();
      return;
    }
    if (isUnknown(outcome.problem)) setUnsettled(input);
    if (outcome.problem === 'refused') setUnsettled(null);
    inFlight.current = false;
    setWorking(null);
    setProblem(outcome.problem);
  };

  /** Asks by the id of this draft only; text and time of other messages say nothing about it. */
  const ask = async (): Promise<Outcome> => {
    const result = await getMemberSupportHandoffOfDraft({ operationId });
    if (!result.success) {
      return { problem: result.code === 'UNAUTHORIZED' ? 'unknownSignedOut' : 'unknown' };
    }
    // The messages of another account say nothing about this one.
    if (result.data?.readFor !== memberId) return { problem: 'unknown' };
    const { receipt } = result.data;
    return receipt ? { opens: receipt.handoffId } : { problem: 'notArrived' };
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = unsettled ?? readForm(event.currentTarget, { operationId, writtenAs: memberId });
    if (input.message.trim().length < MIN_MESSAGE) {
      setProblem('tooShort');
      event.currentTarget.querySelector('textarea')?.focus();
      return;
    }
    void run('sending', input, async () => {
      const result = await createMemberSupportHandoff(input);
      if (result.success) return result.data ? { opens: result.data.id } : { problem: 'unknown' };
      // Something is stored under this id already: the office's answer decides what it is.
      if (result.code === 'CONFLICT') return ask();
      return { problem: problemOf(result.code, unsettled !== null) };
    });
  };

  const check = () => {
    if (unsettled) void run('checking', unsettled, ask);
  };

  // While it is not known whether the message arrived, sending again could send it twice.
  const unknown = isUnknown(problem);
  const notice = unknown ? 'unknown' : problem;
  return (
    <form
      // A reload begins a new draft with a new id: the browser must not put the old text into it.
      autoComplete="off"
      className={styles.form}
      data-hydrated={hydrated ? 'true' : 'false'}
      data-testid="member-support-handoff-form"
      onSubmit={submit}
    >
      {sourceClaimId ? <input type="hidden" name="sourceClaimId" value={sourceClaimId} /> : null}
      <SupportHandoffFields
        claimOptions={claimOptions}
        messageError={problem === 'tooShort' ? t('tooShort') : null}
        readOnly={unsettled !== null || working !== null}
        selectedClaimId={selectedClaimId}
      />
      {notice && notice !== 'tooShort' ? (
        <div
          className={styles.notice}
          data-testid={`member-support-handoff-${notice}`}
          data-tone={unknown ? 'attention' : 'failed'}
          role="alert"
        >
          <p>{t(notice)}</p>
          {problem === 'signedOut' || problem === 'unknownSignedOut' ? (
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
