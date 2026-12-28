'use client';

import { toOpsDocuments } from '@/components/ops/adapters/claims';
import { Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { MemberClaimDetailOpsClaim } from './member-claim-detail-types';
import { MemberUploadLink } from '../upload/member-upload-link';
import { MemberClaimDocumentsList } from './member-claim-documents-list';
import { DETAIL_OUTLINE_BUTTON } from './member-claim-detail-styles';
import { MemberVaultConsentCard } from './MemberVaultConsentCard';

interface MemberClaimEvidenceSectionProps {
  claimId: string;
  showGeneralUpload: boolean;
  documents: MemberClaimDetailOpsClaim['documents'];
  vaultConsentDisplay: MemberClaimDetailOpsClaim['vaultConsentDisplay'];
}

export function MemberClaimEvidenceSection({
  claimId,
  showGeneralUpload,
  documents,
  vaultConsentDisplay,
}: Readonly<MemberClaimEvidenceSectionProps>) {
  const t = useTranslations('claims.memberCase.case');
  return (
    <div className="min-w-0 space-y-4">
      <MemberVaultConsentCard display={vaultConsentDisplay} />
      <MemberClaimDocumentsList
        documents={toOpsDocuments(documents)}
        uploadAction={
          showGeneralUpload && (
            <MemberUploadLink className={DETAIL_OUTLINE_BUTTON} claimId={claimId} variant="outline">
              <Upload aria-hidden="true" className="size-4 shrink-0" />
              {t('addDocument')}
            </MemberUploadLink>
          )
        }
      />
    </div>
  );
}
