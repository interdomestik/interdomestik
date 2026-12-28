import { AccountTabScope, useAccountTabScope } from '@/components/shell/account-tab-scope';
import type { ReactNode } from 'react';

const confirmed = {
  ready: true,
  canSend: () => true,
  onChecked: () => () => undefined,
};

export function ImportTestAccount({ children }: Readonly<{ children: ReactNode }>) {
  const scope = useAccountTabScope();
  return <AccountTabScope.Provider value={scope ?? confirmed}>{children}</AccountTabScope.Provider>;
}
