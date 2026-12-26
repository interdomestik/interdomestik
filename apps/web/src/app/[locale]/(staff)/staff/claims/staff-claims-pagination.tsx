import { CasePagination } from '@/components/office/case-pagination';

type PageLink = Readonly<{ href: string; label: string }>;

export function StaffClaimsPagination({
  label,
  next,
  previous,
  status,
}: Readonly<{ label: string; next?: PageLink; previous?: PageLink; status: string }>) {
  return (
    <CasePagination
      label={label}
      status={status}
      testId="staff-claims-pagination"
      statusTestId="staff-claims-page-status"
      previous={previous && { ...previous, testId: 'staff-claims-page-previous' }}
      next={next && { ...next, testId: 'staff-claims-page-next' }}
    />
  );
}
