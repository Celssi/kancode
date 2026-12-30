'use client';

import { useEffect, useState } from 'react';
import { pushState, type PushState } from '@/lib/push';

/**
 * This device's notification state, read once on mount (null while
 * reading), and its setter for after the user turns them on or off.
 * Reading never asks for permission.
 */
export function usePushState() {
  const [state, setState] = useState<PushState | null>(null);
  useEffect(() => {
    let current = true;
    void pushState()
      .catch(() => 'unsupported' as const)
      .then((value) => {
        if (current) setState(value);
      });
    return () => {
      current = false;
    };
  }, []);
  return [state, setState] as const;
}
