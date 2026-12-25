'use client';

import { createClient } from '@interdomestik/database/client';
import { useMemo } from 'react';

import type { SignedStorageUploader } from './use-signed-upload-retry';

/** Sends a file to its signed storage target; never overwrites a stored object. */
export function useSignedStorageUploader(storageUnavailable: string): SignedStorageUploader {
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
