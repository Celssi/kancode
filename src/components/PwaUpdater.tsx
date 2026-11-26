'use client';

import { useEffect } from 'react';
import { startPwaUpdates } from '@/lib/pwaUpdate';

export function PwaUpdater() {
  useEffect(() => {
    // In development the worker would serve stale bundles from its cache.
    if (process.env.NODE_ENV !== 'production') {
      void navigator.serviceWorker
        ?.getRegistrations()
        .then(list => Promise.all(list.map(item => item.unregister())));
      return;
    }
    startPwaUpdates({
      prompt: 'Uusi versio on saatavilla. Päivitetäänkö sivu?',
    });
  }, []);

  return null;
}
