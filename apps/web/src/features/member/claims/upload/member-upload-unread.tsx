'use client';

import { Link, useRouter } from '@/i18n/routing';
import { Button, PageHead, StateBlock } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useTransition } from 'react';

import styles from './member-upload.module.css';

/** The confirmation could not be read. That says nothing about the document, and the page says so. */
export function MemberUploadUnread({ caseHref }: Readonly<{ caseHref: string }>) {
  const t = useTranslations('claims.memberCase');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div
      className={styles.page}
      data-testid="member-upload-unread"
      data-wp18-theme="member"
      data-density="calm"
    >
      <PageHead
        back={{ href: caseHref, label: t('upload.back') }}
        linkAs={Link}
        title={t('received.pageTitle')}
      />
      <StateBlock
        kind="error"
        title={t('received.readError')}
        description={t('received.readErrorHint')}
        action={
          <Button
            type="button"
            loading={pending}
            loadingLabel={t('received.retrying')}
            onClick={() => startTransition(() => router.refresh())}
          >
            {t('received.retry')}
          </Button>
        }
      />
    </div>
  );
}
