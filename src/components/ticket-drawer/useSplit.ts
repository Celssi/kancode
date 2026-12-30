'use client';

import { useState } from 'react';
import type { TicketDraft } from '@shared/types';
import { api } from '@/lib/apiClient';
import { showError } from '@/lib/notify';

/**
 * Splitting a ticket: opening asks Gemini for a proposal right away, and
 * the dialog shows it when it arrives. Each opening gets a new key.
 */
export function useSplit(ticketId: string) {
  const [state, setState] = useState<{
    open: boolean;
    key: number;
    drafts: TicketDraft[] | null;
  }>({ open: false, key: 0, drafts: null });

  const start = () => {
    const key = state.key + 1;
    setState({ open: true, key, drafts: null });
    api<{ tickets: TicketDraft[] }>(`/api/tickets/${ticketId}/split`, {})
      .then(({ tickets }) =>
        // Ignore a proposal for a dialog that was closed or reopened.
        setState((s) => (s.key === key ? { ...s, drafts: tickets } : s)),
      )
      .catch((error) => {
        showError('Pilkkominen epäonnistui', error);
        setState((s) => (s.key === key ? { ...s, open: false } : s));
      });
  };
  const close = () => setState((s) => ({ ...s, open: false }));
  return { ...state, start, close };
}
