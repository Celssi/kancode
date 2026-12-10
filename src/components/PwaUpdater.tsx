'use client';

import { useEffect, useRef, useState } from 'react';
import { startPwaUpdates } from '@/lib/pwaUpdate';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

/**
 * Shows the update prompt as a dialog. `startPwaUpdates` awaits the promise
 * it gets through `prompt`; the resolver is kept in a ref so the promise
 * survives re-renders while the dialog is open.
 */
export function PwaUpdater() {
  const resolvePrompt = useRef<((update: boolean) => void) | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // In development the worker would serve stale bundles from its cache.
    if (process.env.NODE_ENV !== 'production') {
      void navigator.serviceWorker
        ?.getRegistrations()
        .then(list => Promise.all(list.map(item => item.unregister())));
      return;
    }
    startPwaUpdates({
      prompt: () =>
        new Promise<boolean>(resolve => {
          resolvePrompt.current = resolve;
          setOpen(true);
        }),
    });
  }, []);

  const answer = (update: boolean) => {
    setOpen(false);
    const resolve = resolvePrompt.current;
    resolvePrompt.current = null;
    resolve?.(update);
  };

  return (
    <ConfirmDialog
      open={open}
      title="Uusi versio on saatavilla"
      description="Päivitetäänkö sivu?"
      confirmLabel="Päivitä"
      cancelLabel="Myöhemmin"
      destructive={false}
      onConfirm={() => answer(true)}
      onCancel={() => answer(false)}
    />
  );
}
