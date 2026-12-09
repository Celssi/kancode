'use client';

import type { ReactNode } from 'react';
import { Box, Button, HStack } from '@chakra-ui/react';
import { LuPlus } from 'react-icons/lu';
import type { AppSettings, Project } from '@shared/types';
import { FilterControls, FilterRow } from '@/components/BoardFilter';
import { RunnerTargetToggle } from '@/components/RunnerTargetToggle';
import { ColorModeButton } from '@/components/ui/color-mode';
import { ViewToggle, type HomeView } from '@/components/ViewToggle';
import { type TicketFilter } from '@/lib/board';

function ProjectControls({
  filter,
  onFilter,
  onToggleSearch,
  onNewTicket,
}: {
  filter: TicketFilter;
  onFilter: (filter: TicketFilter) => void;
  onToggleSearch: () => void;
  onNewTicket: () => void;
}) {
  return (
    <>
      <FilterControls
        filter={filter}
        onChange={onFilter}
        onToggleSearch={onToggleSearch}
      />
      <Button size="sm" colorPalette="purple" onClick={onNewTicket}>
        <LuPlus /> <Box display={{ base: 'none', sm: 'inline' }}>Tiketti</Box>
      </Button>
    </>
  );
}

export function HomePageHeader({
  view,
  onViewChange,
  project,
  filter,
  onFilter,
  searchOpen,
  onToggleSearch,
  onNewTicket,
  appSettings,
  brand,
  appMenu,
}: {
  view: HomeView;
  onViewChange: (view: HomeView) => void;
  project: Project | null;
  filter: TicketFilter;
  onFilter: (filter: TicketFilter) => void;
  searchOpen: boolean;
  onToggleSearch: () => void;
  onNewTicket: () => void;
  appSettings: AppSettings;
  brand: ReactNode;
  appMenu: ReactNode;
}) {
  const board = view === 'board';
  return (
    <>
      <HStack
        as="header"
        px={{ base: 3, md: 6 }}
        py={3}
        gap={3}
        justify="space-between"
      >
        {brand}
        <HStack gap={2} flexWrap="wrap" justify="flex-end">
          <ViewToggle value={view} onChange={onViewChange} />
          {board && project ? (
            <ProjectControls
              filter={filter}
              onFilter={onFilter}
              onToggleSearch={onToggleSearch}
              onNewTicket={onNewTicket}
            />
          ) : null}
          <RunnerTargetToggle settings={appSettings} />
          <ColorModeButton />
          {appMenu}
        </HStack>
      </HStack>
      {board && project ? (
        <FilterRow
          filter={filter}
          onChange={onFilter}
          searchOpen={searchOpen}
        />
      ) : null}
    </>
  );
}
