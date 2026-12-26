import { OFFICE_FORM } from '@/components/office/office-form';
import { CaseListLoading } from '@/components/office/case-list-loading';

export default function Loading(): React.JSX.Element {
  return (
    <div {...OFFICE_FORM}>
      <CaseListLoading titleKey="admin.claims_page.title" />
    </div>
  );
}
