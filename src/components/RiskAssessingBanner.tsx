'use client';

import { Box, HStack, Spinner, Text } from '@chakra-ui/react';
import { LuShieldAlert } from 'react-icons/lu';

/** Shown while the runner assesses risk before the ticket.risk field exists. */
export function RiskAssessingBanner() {
  return (
    <Box
      borderWidth="1px"
      borderColor="purple.muted"
      bg="purple.subtle"
      borderRadius="xl"
      p={3}
      mb={5}
      role="status"
      aria-live="polite"
    >
      <HStack gap={2} fontWeight="semibold" fontSize="sm">
        <Spinner size="sm" />
        <LuShieldAlert />
        Riskiarvioidaan
      </HStack>
      <Text fontSize="sm" color="fg.muted" mt={1.5}>
        Agentti lukee repoa ja arvioi muutoksen riskin ennen kuin koodiin
        kosketaan. Arvio ilmestyy tähän heti kun se on valmis.
      </Text>
    </Box>
  );
}
