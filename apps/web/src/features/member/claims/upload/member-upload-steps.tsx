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
import { useEffect, useRef, useState } from 'react';

import { MemberUploadCheck } from './member-upload-check';
import { MemberUploadChoose, type UploadChoice } from './member-upload-choose';
import { memberUploadReceivedHref } from './member-upload-href';
import styles from './member-upload.module.css';
import { classifyUploadFailure, settleUploadFailure, type UploadFailure } from './upload-outcome';

export type MemberUploadRequest = Pick<
  PublicInformationRequest,
  'requestId' | 'requestedInformation' | 'explanationForMember' | 'dueAt'
>;

/** `closed` and `unread` belong to a link that names a request. */
export type MemberUploadRequestState =
  | { kind: 'none' }
  | { kind: 'open'; request: MemberUploadRequest }
  | { kind: 'closed' }
  | { kind: 'unread'; requestId: string };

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
  const [refusal, setRefusal] = useState<string | null>(null);
  const [receivedHref, setReceivedHref] = useState<string | null>(null);
  const page = useRef<HTMLDivElement>(null);

  let requestId: string | undefined;
  if (request.kind === 'open') requestId = request.request.requestId;
  if (request.kind === 'unread') requestId = request.requestId;

  const upload = useSignedUploadRetry({
    claimId,
    confirmUpload,
    generateUploadUrl,
    informationRequestId: requestId,
    locale,
    recoveryHref: caseHref,
    uploadToStorage: useSignedStorageUploader(tDetail('storage')),
  });
  useUnsentGuard(choice.file !== null && receivedHref === null);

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
    try {
      // AI reading of documents is outside the pilot: this form never asks and never allows it.
      const documentId = await upload.uploadSigned({ ...choice, consentGranted: false, file });
      const href = memberUploadReceivedHref(claimId, documentId) ?? caseHref;
      setReceivedHref(href);
      router.replace(href);
    } catch (error) {
      console.error('Member upload failed', error);
      const found = classifyUploadFailure(error, upload.getPending()?.stage);
      const unanswered = found.kind === 'notSent' || found.kind === 'unknown';
      const sessionEnded = unanswered && (await sessionHasEnded());
      const next = settleUploadFailure(found, { mayBeSaved, sessionEnded });
      setFailure(next);
      if (next.kind === 'unknown') setMayBeSaved(true);
      if (next.kind === 'badFile') {
        setMayBeSaved(false);
        const limit = (resolveEvidenceFormat(file.name, file.type)?.maxBytes ?? 10 * MB) / MB;
        setRefusal(evidenceUploadErrorMessage(next.error, tFile, limit));
        setChoice(current => ({ ...current, file: null }));
        show('choose');
      }
    } finally {
      upload.release(attempt);
    }
  };

  if (receivedHref) {
    return (
      <div className={styles.page}>
        <p role="status">{t('opening')}</p>
        <Button asChild size="xl">
          <Link href={receivedHref}>{t('openReceived')}</Link>
        </Button>
      </div>
    );
  }

  const checking = step === 'check' && choice.file !== null;
  // From the moment an attempt has begun, its file and answers belong together.
  const pinned = upload.uploading || upload.pending !== null;

  return (
    <div ref={page} className={styles.page} data-testid={`member-upload-${step}`}>
      {checking && !pinned ? (
        <button type="button" data-slot="page-head-back" onClick={() => show('choose')}>
          <ArrowLeft aria-hidden="true" />
          {t('title')}
        </button>
      ) : null}
      <PageHead
        back={checking ? undefined : { href: caseHref, label: t('back') }}
        description={checking ? undefined : caseTitle}
        linkAs={Link}
        title={t(checking ? 'check' : 'title')}
        titleId="member-upload-title"
      />
      <p className="type-label">{t(checking ? 'step2' : 'step1')}</p>
      {request.kind === 'closed' && !checking ? (
        <p className={styles.notice} data-testid="member-upload-request-gone">
          {t('requestGone')}
        </p>
      ) : null}
      <UploadNextStep checking={checking} request={request} />
      {checking && choice.file ? (
        <MemberUploadCheck
          caseHref={caseHref}
          caseTitle={caseTitle}
          choice={{ ...choice, file: choice.file }}
          failure={failure?.kind === 'badFile' ? null : failure}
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
  request,
}: Readonly<{ checking: boolean; request: MemberUploadRequestState }>) {
  const t = useTranslations('claims.memberCase');
  const open = request.kind === 'open' ? request.request : null;
  let until: React.ReactNode = t('upload.noDeadline');
  if (open) until = <OfficeDeadline dueAt={open.dueAt} />;
  else if (request.kind === 'unread') until = t('request.unread');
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
