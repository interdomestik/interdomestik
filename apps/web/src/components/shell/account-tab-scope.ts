'use client';

import { createContext, useContext } from 'react';

export const AccountTabScope = createContext<Readonly<{
  ready: boolean;
  canSend: () => boolean;
}> | null>(null);

export const useAccountTabScope = () => useContext(AccountTabScope);
