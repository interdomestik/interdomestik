'use client';

import {
  OfficeDeadline,
  RequestedDocument,
} from '@/features/member/claims/components/member-case-turn-box';
import { MemberNextStep } from '@/features/member/claims/components/member-next-step';
import { useRouter } from '@/i18n/routing';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useTransition } from 'react';
import type { MemberUploadRequestState } from './member-upload-steps';

export function UploadNextStep({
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
