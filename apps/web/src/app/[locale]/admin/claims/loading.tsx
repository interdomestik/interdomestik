import { OFFICE_FORM } from '@/components/office/office-form';
import { LocalizedPageSkeleton } from '@/components/ui/localized-page-skeleton';

export default function Loading(): React.JSX.Element {
  return (
    <div {...OFFICE_FORM}>
      <LocalizedPageSkeleton variant="office-list" titleKey="admin.claims_page.title" />
    </div>
  );
}
