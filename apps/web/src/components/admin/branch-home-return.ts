'use client';

import { createContext } from 'react';

/** A display-only origin marker. The shell supplies the signed-in manager's home address. */
export const BranchHomeReturnContext = createContext<string | undefined>(undefined);
