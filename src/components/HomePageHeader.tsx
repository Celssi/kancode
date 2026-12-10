'use client';

import type { ReactNode } from 'react';
import { Box, Button, Flex, HStack } from '@chakra-ui/react';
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
      {/* Phone: brand and menus on the first row, toggles on the second.
          Wider screens: everything on one row. */}
      <Flex
        as="header"
        px={{ base: 3, md: 6 }}
        py={3}
        columnGap={3}
        rowGap={2}
        align="center"
        wrap={{ base: 'wrap', md: 'nowrap' }}
      >
        <Box order={1} minW={0} flex={{ base: '1', md: '0 1 auto' }}>
          {brand}
        </Box>
        <HStack
          order={{ base: 3, md: 2 }}
          w={{ base: 'full', md: 'auto' }}
          ms={{ md: 'auto' }}
          gap={2}
          justify={{ base: 'space-between', md: 'flex-end' }}
        >
          <ViewToggle value={view} onChange={onViewChange} />
          <HStack gap={2}>
            {board && project ? (
              <ProjectControls
                filter={filter}
                onFilter={onFilter}
                onToggleSearch={onToggleSearch}
                onNewTicket={onNewTicket}
              />
            ) : null}
            <Box display={{ base: 'none', md: 'block' }}>
              <RunnerTargetToggle settings={appSettings} />
            </Box>
          </HStack>
        </HStack>
        <HStack order={{ base: 2, md: 3 }} gap={1} flexShrink={0}>
          <ColorModeButton />
          {appMenu}
        </HStack>
      </Flex>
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
