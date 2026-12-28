'use client';

import { formatClaimAmount } from '@/lib/utils/currency';
import { useLocale } from 'next-intl';
import type { CashVerificationRequestDTO } from '../../server/types';

interface VerificationRowCellsProps {
  request: CashVerificationRequestDTO;
}

export function BranchCell({ request }: Readonly<VerificationRowCellsProps>) {
  return (
    <div className="text-[length:var(--fs-sm)] text-muted-foreground">
      <strong className="text-foreground">{request.branchCode}</strong>
      <span className="min-[900px]:hidden" aria-hidden="true">
        {' '}
        ·{' '}
      </span>
      <span className="min-[900px]:block">{request.branchName}</span>
    </div>
  );
}

export function LeadCell({ request }: Readonly<VerificationRowCellsProps>) {
  return (
    <div>
      <strong className="block font-semibold">
        {request.firstName} {request.lastName}
      </strong>
      <div className="hidden text-[length:var(--fs-sm)] text-muted-foreground min-[900px]:block">
        <span>{request.email}</span>
        {request.agentName && (
          <>
            <span className="min-[900px]:hidden" aria-hidden="true">
              {' '}
              ·{' '}
            </span>
            <span className="min-[900px]:block">{request.agentName}</span>
          </>
        )}
      </div>
    </div>
  );
}

export function AmountCell({ request }: Readonly<VerificationRowCellsProps>) {
  const locale = useLocale();
  return (
    <span className="font-bold text-base tabular-nums tracking-tight">
      {formatClaimAmount(String(request.amount / 100), request.currency, locale) ?? '—'}
    </span>
  );
}

export function PaymentIdentity({ request }: Readonly<{ request: CashVerificationRequestDTO }>) {
  return (
    <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 font-semibold">
      <span>
        {request.firstName} {request.lastName}
      </span>
      <AmountCell request={request} />
    </span>
  );
}
