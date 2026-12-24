import { Skeleton } from '@interdomestik/ui';

/** The quiet outline of a member page while it loads; it announces nothing and promises no content. */
export function MemberDashboardSkeleton() {
  return (
    <div aria-hidden="true" className="grid gap-4 px-5 py-10" data-wp18-theme="member">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-12 w-full max-w-lg" />
      <Skeleton className="h-5 w-full max-w-sm" />
      <Skeleton className="mt-4 h-14 w-64 max-w-full" />
    </div>
  );
}
