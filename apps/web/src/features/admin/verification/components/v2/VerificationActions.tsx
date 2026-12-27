'use client';

import { Button } from '@interdomestik/ui';
import { Check, Eye, HelpCircle, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import styles from '../verification-standard.module.css';

interface VerificationActionsProps {
  id: string;
  onViewDetails: (id: string) => void;
  onVerify: (id: string) => void;
  onAction: (id: string, decision: 'reject' | 'needs_info') => void;
}

export function DetailsButton({
  id,
  onViewDetails,
  className = '',
}: Readonly<Pick<VerificationActionsProps, 'id' | 'onViewDetails'> & { className?: string }>) {
  const t = useTranslations('admin.leads.actions');
  return (
    <Button
      variant="outline"
      type="button"
      onClick={() => onViewDetails(id)}
      data-testid="verification-details-button"
      title={t('details')}
      aria-label={t('details')}
      className={`${styles.decision} ${className}`}
    >
      <Eye className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
      <span className="hidden min-[900px]:inline">{t('details')}</span>
    </Button>
  );
}

export function VerificationActions({
  id,
  onViewDetails,
  onVerify,
  onAction,
}: Readonly<VerificationActionsProps>) {
  const t = useTranslations('admin.leads.actions');

  return (
    <div className={styles.actions}>
      <DetailsButton id={id} onViewDetails={onViewDetails} />

      <Button
        size="sm"
        type="button"
        variant="outline"
        onClick={() => onVerify(id)}
        data-action-tone="success"
        data-testid="cash-approve"
        title={t('approve')}
        aria-label={t('approve')}
      >
        <Check className="w-4 h-4" aria-hidden="true" />
        <span>{t('approve')}</span>
      </Button>
      <Button
        size="sm"
        type="button"
        variant="outline"
        onClick={() => onAction(id, 'needs_info')}
        data-action-tone="attention"
        data-testid="cash-needs-info"
        title={t('needs_info')}
        aria-label={t('needs_info')}
      >
        <HelpCircle className="w-4 h-4" aria-hidden="true" />
        <span>{t('needs_info')}</span>
      </Button>
      <Button
        size="sm"
        type="button"
        variant="ghost"
        onClick={() => onAction(id, 'reject')}
        data-action-tone="destructive"
        data-testid="cash-reject"
        title={t('reject')}
        aria-label={t('reject')}
      >
        <X className="w-4 h-4" aria-hidden="true" />
        <span>{t('reject')}</span>
      </Button>
    </div>
  );
}
