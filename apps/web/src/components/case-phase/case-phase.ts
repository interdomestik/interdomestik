export const CASE_PHASES = {
  sent: { step: 1, label: 'sent' },
  check: { step: 2, label: 'check' },
  assessment: { step: 3, label: 'assessment' },
  talks: { step: 4, label: 'talks' },
  court: { step: 4, label: 'court' },
  resolved: { step: 5, label: 'end', outcome: 'resolved' },
  rejected: { step: 5, label: 'end', outcome: 'rejected' },
  draft: { step: null },
} as const;

export type CasePhaseName = keyof typeof CASE_PHASES;
export type CasePhaseTurn = 'you' | 'office' | null;

export function casePhaseFromStatus(status: string | null): CasePhaseName | null {
  switch (status) {
    case 'submitted':
    case 'submitted_to_airline':
      return 'sent';
    case 'verification':
      return 'check';
    case 'evaluation':
      return 'assessment';
    case 'negotiation':
      return 'talks';
    case 'court':
    case 'resolved':
    case 'rejected':
    case 'draft':
      return status;
    default:
      return null;
  }
}
