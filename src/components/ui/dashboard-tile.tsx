'use client';

import { Stat, Text } from '@chakra-ui/react';

export function DashboardTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Stat.Root borderWidth="1px" borderRadius="md" p={3} bg="bg">
      <Stat.Label fontSize="xs">{label}</Stat.Label>
      <Stat.ValueText fontSize="2xl" fontWeight="semibold">
        {value}
      </Stat.ValueText>
      {hint ? (
        <Text fontSize="xs" color="fg.muted" mt={1}>
          {hint}
        </Text>
      ) : null}
    </Stat.Root>
  );
}
