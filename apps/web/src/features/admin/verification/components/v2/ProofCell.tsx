'use client';

import { Button } from '@interdomestik/ui';
import { FileText, HelpCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { deniesClaimDocumentContent } from '@/app/api/documents/branch-manager-document-boundary';
import { CashVerificationRequestDTO } from '../../server/types';

interface ProofCellProps {
  request: CashVerificationRequestDTO;
  viewerRole?: string | null;
}

export function ProofCell({ request, viewerRole }: Readonly<ProofCellProps>) {
  const t = useTranslations('admin.leads');
  if (deniesClaimDocumentContent(viewerRole)) return null;

  if (request.documentPath) {
    return (
      <Button
        variant="ghost"
        size="sm"
        asChild
        className="gap-1 px-1 text-primary underline-offset-4 hover:underline"
      >
        <a
          href={`/api/documents/${request.documentId}/download`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2"
        >
          <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="text-[length:var(--fs-sm)]">{t('actions.view_proof')}</span>
        </a>
      </Button>
    );
  }

  return (
    <div className="inline-flex items-center gap-1 font-semibold text-[length:var(--fs-sm)] text-[hsl(var(--warning-soft-foreground))]">
      <HelpCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{t('labels.missing_proof')}</span>
    </div>
  );
}
