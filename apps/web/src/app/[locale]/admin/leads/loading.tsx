import { OFFICE_FORM } from '@/components/office/office-form';
import { LocalizedPageSkeleton } from '@/components/ui/localized-page-skeleton';

export default function Loading(): React.JSX.Element {
  return (
    <div {...OFFICE_FORM}>
      <LocalizedPageSkeleton titleKey="admin.leads.title" variant="office-list" />
    </div>
  );
}
