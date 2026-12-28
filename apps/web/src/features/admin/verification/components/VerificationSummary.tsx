import type { CashVerificationDetailsDTO } from '../server/types';
import { VerificationStatusSpine } from './v2/VerificationStatusSpine';

export function VerificationSummary({ data }: Readonly<{ data: CashVerificationDetailsDTO }>) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="min-w-0">
          {data.firstName} {data.lastName}
        </h3>
        <VerificationStatusSpine
          status={data.status}
          isResubmission={data.isResubmission}
          testId={null}
        />
      </div>
      <p className="text-sm text-muted-foreground">{data.email}</p>
    </div>
  );
}
