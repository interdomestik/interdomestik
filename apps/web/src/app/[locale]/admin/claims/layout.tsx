import type { ReactNode } from 'react';

import { AdminCasesForm } from '@/features/admin/claims/components/AdminCasesForm';

/** Form only: the pages below read and authorize for themselves. */
export default function AdminClaimsLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <AdminCasesForm>{children}</AdminCasesForm>;
}
