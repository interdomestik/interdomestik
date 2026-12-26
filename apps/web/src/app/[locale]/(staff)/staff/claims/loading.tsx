import { STAFF_OFFICE_FORM } from '@/components/office/office-form';
import { LocalizedPageSkeleton } from '@/components/ui/localized-page-skeleton';

export default function StaffClaimsLoading(): React.JSX.Element {
  return (
    <div {...STAFF_OFFICE_FORM}>
      <LocalizedPageSkeleton
        titleKey="agent-claims.claims.staff_queue.title"
        variant="list"
        titleSize="3xl"
        testId="staff-claims-loading"
      />
    </div>
  );
}
