import { STAFF_OFFICE_FORM } from '@/components/office/office-form';
import { CaseListLoading } from '@/components/office/case-list-loading';

export default function StaffClaimsLoading(): React.JSX.Element {
  return (
    <div {...STAFF_OFFICE_FORM}>
      <CaseListLoading
        titleKey="agent-claims.claims.staff_queue.title"
        testId="staff-claims-loading"
      />
    </div>
  );
}
