'use client';

import { writeAccountTabMarker } from '@/lib/account-tab-browser';
import { useEffect } from 'react';

export function ClearAccountTabMarker() {
  useEffect(() => writeAccountTabMarker(null), []);
  return null;
}
