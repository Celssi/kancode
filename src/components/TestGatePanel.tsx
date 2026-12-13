'use client';

import { Box, HStack } from '@chakra-ui/react';
import { LuShieldAlert } from 'react-icons/lu';
import type { TestGateHold } from '@shared/types';
import { Markdown } from '@/components/Markdown';

/** Why a fix_ci run stopped automatic merge. */
export function TestGatePanel({ hold }: { hold: TestGateHold }) {
  return (
    <Box
      borderWidth="1px"
      borderColor="orange.muted"
      bg="orange.subtle"
      borderRadius="xl"
      p={3}
      mb={5}
    >
      <HStack
        gap={2}
        color="orange.fg"
        fontWeight="semibold"
        fontSize="sm"
        mb={1.5}
      >
        <LuShieldAlert />
        Automaattinen merge pysäytetty
      </HStack>
      <Markdown>{hold.reason}</Markdown>
    </Box>
  );
}
