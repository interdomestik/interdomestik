'use client';

import { markAccountTabSignedOut } from '@/lib/account-tab-browser';
import { useEffect } from 'react';

export function MarkAccountTabSignedOut() {
  useEffect(markAccountTabSignedOut, []);
  return null;
}
