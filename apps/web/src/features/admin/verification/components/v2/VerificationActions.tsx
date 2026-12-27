'use client';

import { Button } from '@interdomestik/ui';
import { Check, Eye, HelpCircle, X } from 'lucide-react';
import { useTranslations } from 'next-intl';

interface VerificationActionsProps {
  id: string;
  onViewDetails: (id: string) => void;
  onVerify: (id: string) => void;
  onAction: (id: string, decision: 'reject' | 'needs_info') => void;
}

const DECISION = 'h-auto min-h-11 whitespace-normal md:h-8 md:min-h-0 md:px-2';
/** On a phone the word stands beside the sign; in the table the sign has its name as a label. */
const WORD = 'ml-2 md:hidden';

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
      className={`h-auto min-h-11 whitespace-normal md:size-8 md:min-h-0 md:border-0 md:p-0 ${className}`}
    >
      <Eye className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
      <span className={WORD}>{t('details')}</span>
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
    <div className="grid w-full grid-cols-2 gap-2 md:flex md:items-center md:justify-end">
      <DetailsButton id={id} onViewDetails={onViewDetails} />

      <div className="mx-1 hidden h-4 w-px bg-border md:block" />

      <Button
        size="sm"
        variant="outline"
        className={`${DECISION} text-green-600 border-green-200 hover:bg-green-50 hover:border-green-300`}
        onClick={() => onVerify(id)}
        data-testid="cash-approve"
        title={t('approve')}
        aria-label={t('approve')}
      >
        <Check className="w-4 h-4" aria-hidden="true" />
        <span className={WORD}>{t('approve')}</span>
      </Button>
      <Button
        size="sm"
        variant="outline"
        className={`${DECISION} text-orange-600 border-orange-200 hover:bg-orange-50 hover:border-orange-300`}
        onClick={() => onAction(id, 'needs_info')}
        data-testid="cash-needs-info"
        title={t('needs_info')}
        aria-label={t('needs_info')}
      >
        <HelpCircle className="w-4 h-4" aria-hidden="true" />
        <span className={WORD}>{t('needs_info')}</span>
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className={`${DECISION} border border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 md:border-0`}
        onClick={() => onAction(id, 'reject')}
        data-testid="cash-reject"
        title={t('reject')}
        aria-label={t('reject')}
      >
        <X className="w-4 h-4" aria-hidden="true" />
        <span className={WORD}>{t('reject')}</span>
      </Button>
    </div>
  );
}
