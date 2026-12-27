import type { PublicInformationRequest } from '@interdomestik/domain-claims';

export function getRequestNextAction(request: PublicInformationRequest): {
  actor: 'member' | 'assignedStaff' | 'none';
  action: 'uploadEvidence' | 'reviewEvidence' | 'reviewRequest' | 'none';
} {
  if (request.status === 'fulfilled') return { actor: 'none', action: 'none' };
  const progress = request.progress;
  switch (progress) {
    case 'awaiting_evidence':
      return { actor: 'member', action: 'uploadEvidence' };
    case 'submitted':
      return { actor: 'assignedStaff', action: 'reviewEvidence' };
    case 'acknowledged':
      return { actor: 'assignedStaff', action: 'reviewRequest' };
  }
}
