'use client';

import { createClient } from '@interdomestik/database/client';
import { useMemo } from 'react';

type SignedStorageTarget = Readonly<{ bucket: string; path: string; token: string }>;

/** Sends a file to its signed storage target; never overwrites a stored object. */
export function useSignedStorageUploader(
  storageUnavailable: string
): (target: SignedStorageTarget, file: File, contentType: string) => Promise<void> {
  const supabase = useMemo(() => {
    try {
      return createClient();
    } catch (error) {
      console.error('Failed to init Supabase client', error);
      return null;
    }
  }, []);

  return async (target, file, contentType) => {
    if (!supabase) throw new Error(storageUnavailable);
    const { error } = await supabase.storage
      .from(target.bucket)
      .uploadToSignedUrl(target.path, target.token, file, {
        contentType,
        upsert: false,
        cacheControl: '3600',
      });
    if (error) throw error;
  };
}
