'use client';

import { useSignedUploadRetry } from '@/features/claims/components/use-signed-upload-retry';
import { resolveEvidenceFormat } from '@/features/claims/upload/evidence-file-policy';
import { evidenceUploadErrorMessage } from '@/features/claims/upload/evidence-upload-error';
import { confirmUpload, generateUploadUrl } from '@/features/member/claims/actions';
import {
  OfficeDeadline,
  RequestedDocument,
} from '@/features/member/claims/components/member-case-turn-box';
import { MemberNextStep } from '@/features/member/claims/components/member-next-step';
import { sessionHasEnded } from '@/features/member/session-ended';
import { Link, useRouter } from '@/i18n/routing';
import { useSignedStorageUploader } from '@/lib/storage/use-signed-storage-uploader';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { Button, PageHead } from '@interdomestik/ui';
import { ArrowLeft } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useRef, useState, useTransition } from 'react';

import { MemberUploadCheck } from './member-upload-check';
import { MemberUploadChoose, type UploadChoice } from './member-upload-choose';
import { memberUploadReceivedHref } from './member-upload-href';
import styles from './member-upload.module.css';
import { classifyUploadFailure, settleUploadFailure, type UploadFailure } from './upload-outcome';

export type MemberUploadRequest = Pick<
  PublicInformationRequest,
  'requestId' | 'requestedInformation' | 'explanationForMember' | 'dueAt'
>;

/**
 * `closed` belongs to a link that names a request. `unread`: the office's requests could not be read.
 * `dueAt` is the earliest date for which the office waits in this case, for a link without its request.
 */
export type MemberUploadRequestState =
  | { kind: 'none'; dueAt?: string }
  | { kind: 'open'; request: MemberUploadRequest }
  | { kind: 'closed'; dueAt?: string }
  | { kind: 'unread'; requestId?: string };

/** The request that this upload answers, also when it could not be read. */
function requestIdOf(request: MemberUploadRequestState): string | undefined {
  if (request.kind === 'open') return request.request.requestId;
  return request.kind === 'unread' ? request.requestId : undefined;
}

type Props = Readonly<{
  caseHref: string;
  caseTitle: string;
  claimId: string;
  request: MemberUploadRequestState;
}>;

const MB = 1024 * 1024;
const NOTHING: UploadChoice = { category: 'evidence', file: null };

/** Asks before the browser throws away a chosen file that the office does not have. */
function useUnsentGuard(unsent: boolean) {
  useEffect(() => {
    if (!unsent) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsent]);
}

/** Choose, check, send. The confirmation is a page of its own that reads the stored document. */
export function MemberUploadSteps({ caseHref, caseTitle, claimId, request }: Props) {
  const t = useTranslations('claims.memberCase.upload');
  const tFile = useTranslations('evidence.fileUpload');
  const tDetail = useTranslations('claims.detail.evidenceUpload');
  const locale = useLocale();
  const router = useRouter();
  const [step, setStep] = useState<'choose' | 'check'>('choose');
  const [choice, setChoice] = useState<UploadChoice>(NOTHING);
  const [failure, setFailure] = useState<UploadFailure | null>(null);
  // Set by a lost confirmation and kept: from then on the document may be with the office.
  const [mayBeSaved, setMayBeSaved] = useState(false);
  // From the lost answer until it is known why, and while a lost confirmation is asked for again.
  const [checking, setChecking] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [receivedHref, setReceivedHref] = useState<string | null>(null);
  const page = useRef<HTMLDivElement>(null);

  const upload = useSignedUploadRetry({
    claimId,
    confirmUpload,
    generateUploadUrl,
    informationRequestId: requestIdOf(request),
    locale,
    recoveryHref: caseHref,
    uploadToStorage: useSignedStorageUploader(tDetail('storage')),
  });
  useUnsentGuard(choice.file !== null && receivedHref === null);
  const shown = useRef(false);
  const opened = useRef(false);
  const openReceived = (href: string) => {
    opened.current = true;
    router.replace(href);
  };
  const onShow = useEffectEvent(() => {
    // The router keeps a page that was left and shows it again as it was. An answer that came
    // meanwhile is opened now; after that the page begins with the next document.
    if (receivedHref === null) return;
    if (!opened.current) return openReceived(receivedHref);
    opened.current = false;
    setReceivedHref(null);
    setMayBeSaved(false);
    setChoice(NOTHING);
    setStep('choose');
  });
  useEffect(() => {
    shown.current = true;
    onShow();
    return () => {
      shown.current = false;
    };
  }, []);

  const show = (next: 'choose' | 'check') => {
    setStep(next);
    // The new step starts at its heading, for the eye and for a screen reader.
    requestAnimationFrame(() => {
      const heading = page.current?.querySelector('h1');
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
    });
  };

  const send = async () => {
    const { file } = choice;
    if (!file) return;
    // Synchronous: a second press is refused before the button changes.
    const attempt = upload.acquire();
    if (!attempt) return;
    setFailure(null);
    setChecking(mayBeSaved);
    try {
      // AI reading of documents is outside the pilot: this form never asks and never allows it.
      const documentId = await upload.uploadSigned({ ...choice, consentGranted: false, file });
      const href = memberUploadReceivedHref(claimId, documentId) ?? caseHref;
      setReceivedHref(href);
      if (shown.current) openReceived(href);
    } catch (error) {
      console.error('Member upload failed', error);
      const found = classifyUploadFailure(error, upload.getPending()?.stage);
      if (found.kind === 'unknown') setMayBeSaved(true);
      const unanswered = found.kind === 'unknown' || (found.kind === 'notSent' && !found.answered);
      setChecking(unanswered);
      const sessionEnded = unanswered && (await sessionHasEnded());
      const next = settleUploadFailure(found, { mayBeSaved, sessionEnded });
      setFailure(next);
      if (next.kind === 'notSent' && next.answered) setMayBeSaved(false);
      if (next.kind === 'badFile') {
        setMayBeSaved(false);
        const limit = (resolveEvidenceFormat(file.name, file.type)?.maxBytes ?? 10 * MB) / MB;
        setRefusal(evidenceUploadErrorMessage(next.error, tFile, limit));
        setChoice(current => ({ ...current, file: null }));
        show('choose');
      }
    } finally {
      setChecking(false);
      upload.release(attempt);
    }
  };

  if (receivedHref) {
    return (
      <div className={styles.page}>
        <output className="block">{t('opening')}</output>
        <Button asChild size="xl">
          <Link href={receivedHref}>{t('openReceived')}</Link>
        </Button>
      </div>
    );
  }

  const reviewing = step === 'check' && choice.file !== null;
  // From the moment an attempt has begun, its file and answers belong together.
  const pinned = upload.uploading || upload.pending !== null;

  return (
    <div ref={page} className={styles.page} data-testid={`member-upload-${step}`}>
      {reviewing && !pinned ? (
        <button type="button" data-slot="page-head-back" onClick={() => show('choose')}>
          <ArrowLeft aria-hidden="true" />
          {t('title')}
        </button>
      ) : null}
      <PageHead
        back={reviewing ? undefined : { href: caseHref, label: t('back') }}
        description={reviewing ? undefined : caseTitle}
        linkAs={Link}
        title={t(reviewing ? 'check' : 'title')}
        titleId="member-upload-title"
      />
      <p className="type-label">{t(reviewing ? 'step2' : 'step1')}</p>
      {request.kind === 'closed' && !reviewing ? (
        <p className={styles.notice} data-testid="member-upload-request-gone">
          {t('requestGone')}
        </p>
      ) : null}
      <UploadNextStep checking={reviewing} pinned={pinned} request={request} />
      {reviewing && choice.file ? (
        <MemberUploadCheck
          caseHref={caseHref}
          caseTitle={caseTitle}
          choice={{ ...choice, file: choice.file }}
          failure={failure?.kind === 'badFile' ? null : failure}
          checking={checking}
          mayBeSaved={mayBeSaved}
          sending={upload.uploading}
          onSend={() => void send()}
        />
      ) : (
        <>
          <MemberUploadChoose
            choice={choice}
            refusal={refusal}
            onChange={next => {
              setChoice(next);
              setFailure(null);
              setRefusal(null);
            }}
            onNext={() => show('check')}
          />
          <Link
            className={styles.link}
            href={`/member/help?claimId=${encodeURIComponent(claimId)}&source=member_claim_detail`}
          >
            {t('noFileYet')}
          </Link>
        </>
      )}
    </div>
  );
}

function UploadNextStep({
  checking,
  pinned,
  request,
}: Readonly<{ checking: boolean; pinned: boolean; request: MemberUploadRequestState }>) {
  const t = useTranslations('claims.memberCase');
  const open = request.kind === 'open' ? request.request : null;
  let until: React.ReactNode = t('upload.noDeadline');
  const dueAt = request.kind === 'none' || request.kind === 'closed' ? request.dueAt : open?.dueAt;
  if (dueAt) until = <OfficeDeadline dueAt={dueAt} />;
  else if (request.kind === 'unread') until = <RequestsUnread retry={!pinned} />;
  return (
    <MemberNextStep
      label={t('next.label')}
      testId="member-upload-next-step"
      facts={[
        { term: t('next.who'), value: t('who.you') },
        {
          term: t('next.what'),
          value: checking ? (
            t('upload.checkWhat')
          ) : (
            <>
              {open ? <RequestedDocument request={open} /> : null}
              <span className={open ? 'mt-1 block font-normal' : undefined}>
                {t('upload.chooseWhat')}
              </span>
            </>
          ),
        },
        { term: t('next.until'), value: until, testId: 'member-upload-until' },
      ]}
    />
  );
}

/** A failed read says so and can be repeated; the chosen file stays. */
function RequestsUnread({ retry }: Readonly<{ retry: boolean }>) {
  const t = useTranslations('claims.memberCase');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <>
      <span className="block">{t('request.unread')}</span>
      {retry ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-2"
          data-testid="member-upload-requests-retry"
          loading={pending}
          loadingLabel={t('received.retrying')}
          onClick={() => startTransition(() => router.refresh())}
        >
          {t('received.retry')}
        </Button>
      ) : null}
    </>
  );
}
