'use client';

import { Box, Button, HStack } from '@chakra-ui/react';
import { LuKanban, LuLayers, LuLayoutDashboard } from 'react-icons/lu';

export type HomeView = 'dashboard' | 'board' | 'board-all';

export function ViewToggle({
  value,
  onChange,
}: {
  value: HomeView;
  onChange: (view: HomeView) => void;
}) {
  return (
    <HStack
      gap={0}
      borderWidth="1px"
      borderRadius="md"
      p="2px"
      flex={{ base: 1, md: 'initial' }}
    >
      <Button
        size="sm"
        variant={value === 'dashboard' ? 'solid' : 'ghost'}
        colorPalette={value === 'dashboard' ? 'purple' : 'gray'}
        onClick={() => onChange('dashboard')}
        borderRadius="sm"
        flex={{ base: 1, md: 'initial' }}
      >
        <LuLayoutDashboard />
        <Box as="span" display={{ base: 'none', sm: 'inline' }}>
          Kojelauta
        </Box>
      </Button>
      <Button
        size="sm"
        variant={value === 'board' ? 'solid' : 'ghost'}
        colorPalette={value === 'board' ? 'purple' : 'gray'}
        onClick={() => onChange('board')}
        borderRadius="sm"
        flex={{ base: 1, md: 'initial' }}
      >
        <LuKanban />
        <Box as="span" display={{ base: 'none', sm: 'inline' }}>
          Kanban
        </Box>
      </Button>
      <Button
        size="sm"
        variant={value === 'board-all' ? 'solid' : 'ghost'}
        colorPalette={value === 'board-all' ? 'purple' : 'gray'}
        onClick={() => onChange('board-all')}
        borderRadius="sm"
        flex={{ base: 1, md: 'initial' }}
      >
        <LuLayers />
        <Box as="span" display={{ base: 'none', sm: 'inline' }}>
          Kaikki
        </Box>
      </Button>
    </HStack>
  );
}
