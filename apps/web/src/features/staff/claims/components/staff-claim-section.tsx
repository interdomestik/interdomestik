import { MemberClaimSection } from '@/features/member/claims/components/member-claim-section';
import type { LucideIcon } from 'lucide-react';
import type { ComponentProps } from 'react';

const errors = [
  '[role="alert"]',
  '[data-section-failed]',
  '[data-testid$="-error"]',
  '[data-testid="information-request-read-recovery"]',
].join(', ');

export function StaffClaimSection({
  icon: Icon,
  ...props
}: Omit<ComponentProps<typeof MemberClaimSection>, 'icon' | 'sign' | 'errorSelector'> & {
  icon: LucideIcon;
}) {
  return <MemberClaimSection {...props} sign={<Icon />} errorSelector={errors} visibleNotice />;
}
