'use client';

import { listStaffImports } from '@/actions/member-import/staff';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StaffImports } from './components/StaffMemberImportHistory';
import { REFUSED } from './staff-import-requests';

export type Scope =
  | Readonly<{ state: 'loading' | 'error' | 'refused' }>
  | Readonly<{ state: 'ready' | 'refreshing' | 'uncertain'; data: StaffImports; page: number }>;

/**
 * The actor's current assignments and own history. Only the latest read counts, and the scope is
 * read again whenever the tab becomes visible or focused.
 */
export function useStaffImports() {
  const [scope, setScope] = useState<Scope>({ state: 'loading' });
  // True only while the last read without data was asked for with the retry control.
  const [retried, setRetried] = useState(false);
  const reads = useRef(0);
  const page = 'data' in scope ? scope.page : 1;

  const refresh = useCallback(async (wanted: number) => {
    const read = ++reads.current;
    setRetried(false);
    setScope(current =>
      'data' in current ? { ...current, state: 'refreshing' } : { state: 'loading' }
    );
    let answer: Awaited<ReturnType<typeof listStaffImports>> | null;
    try {
      answer = await listStaffImports({ page: wanted });
    } catch {
      answer = null;
    }
    if (read !== reads.current) return;
    if (answer?.success && answer.data) {
      setScope({ state: 'ready', data: answer.data, page: wanted });
      return;
    }
    if (answer && !answer.success && answer.code && REFUSED.has(answer.code)) {
      setScope({ state: 'refused' });
      return;
    }
    setScope(current =>
      'data' in current ? { ...current, state: 'uncertain' } : { state: 'error' }
    );
  }, []);

  const retry = useCallback(() => {
    void refresh(1);
    setRetried(true);
  }, [refresh]);

  useEffect(() => {
    void refresh(1);
    return () => {
      reads.current += 1;
    };
  }, [refresh]);

  useEffect(() => {
    const resume = () => {
      if (document.visibilityState === 'visible') void refresh(page);
    };
    document.addEventListener('visibilitychange', resume);
    globalThis.addEventListener('focus', resume);
    return () => {
      document.removeEventListener('visibilitychange', resume);
      globalThis.removeEventListener('focus', resume);
    };
  }, [page, refresh]);

  return { scope, retried, refresh, retry };
}
