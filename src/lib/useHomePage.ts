'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import type { Project, Ticket } from '@shared/types';
import type { HomeView } from '@/components/ViewToggle';
import { filterTickets, NO_FILTER } from '@/lib/board';

const PROJECT_KEY = 'kancode-project';
const VIEW_KEY = 'kancode-view';

export function useHomeView() {
  const [view, setView] = useState<HomeView>(() => {
    if (typeof window === 'undefined') return 'dashboard';
    const stored = localStorage.getItem(VIEW_KEY);
    if (stored === 'board' || stored === 'board-all') return stored;
    return 'dashboard';
  });
  const selectView = useCallback((next: HomeView) => {
    setView(next);
    localStorage.setItem(VIEW_KEY, next);
  }, []);
  return { view, selectView };
}

/** The chosen project (remembered in localStorage), or the first one. */
export function useSelectedProject(projects: Project[] | null) {
  const [chosenId, setChosenId] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : localStorage.getItem(PROJECT_KEY)
  );
  const project =
    projects?.find(p => p.id === chosenId) ?? projects?.[0] ?? null;
  const selectProject = useCallback((id: string) => {
    setChosenId(id);
    localStorage.setItem(PROJECT_KEY, id);
  }, []);
  return { project, selectProject };
}

/**
 * The open ticket lives in the URL (?ticket=…), so PR links and shared
 * links open it directly, switching to its project.
 */
export function useTicketInUrl(selectProject: (id: string) => void) {
  const [openTicketId, setOpenTicketId] = useState<string | null>(null);

  const openTicketById = useCallback((id: string | null) => {
    setOpenTicketId(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('ticket', id);
    else url.searchParams.delete('ticket');
    window.history.replaceState(null, '', url);
  }, []);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('ticket');
    if (!id) return;
    void getDoc(doc(db, 'tickets', id)).then(snap => {
      if (!snap.exists()) return;
      selectProject(snap.get('projectId') as string);
      setOpenTicketId(id);
    });
  }, [selectProject]);

  return { openTicketId, openTicketById };
}

/**
 * A dialog's open state. Each opening gets a new key, so a dialog keyed
 * with it starts from fresh state.
 */
export function useDialog() {
  const [state, setState] = useState({ open: false, key: 0 });
  const show = useCallback(
    () => setState(s => ({ open: true, key: s.key + 1 })),
    []
  );
  const hide = useCallback(() => setState(s => ({ ...s, open: false })), []);
  return { ...state, show, hide };
}

type NewTicketTarget = 'backlog' | 'todo';

/**
 * The new ticket dialog: the column it was opened from, and a key that
 * changes on every open so a draft closed without saving starts over.
 */
export function useNewTicket() {
  const [state, setState] = useState<{
    status: NewTicketTarget | null;
    key: number;
  }>({ status: null, key: 0 });
  const show = useCallback(
    (status: NewTicketTarget) => setState(s => ({ status, key: s.key + 1 })),
    []
  );
  const hide = useCallback(() => setState(s => ({ ...s, status: null })), []);
  return { ...state, show, hide };
}

/** The board's search and priority filter, and the tickets they leave. */
export function useBoardFilter(tickets: Ticket[] | null) {
  const [filter, setFilter] = useState(NO_FILTER);
  const [searchOpen, setSearchOpen] = useState(false);
  const shown = useMemo(
    () => filterTickets(tickets ?? [], filter),
    [tickets, filter]
  );
  const toggleSearch = useCallback(() => setSearchOpen(open => !open), []);
  return { filter, setFilter, searchOpen, toggleSearch, shown };
}
