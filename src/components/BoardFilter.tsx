'use client';

import {
  Box,
  Button,
  HStack,
  IconButton,
  Input,
  InputGroup,
  Menu,
  Portal,
  Text,
} from '@chakra-ui/react';
import { LuFilter, LuSearch, LuX } from 'react-icons/lu';
import type { Priority } from '@shared/types';
import { isFiltering, NO_FILTER, type TicketFilter } from '@/lib/board';

const PRIORITIES: { value: Priority; label: string }[] = [
  { value: 'high', label: 'Kiireellinen' },
  { value: 'normal', label: 'Normaali' },
  { value: 'low', label: 'Matala' },
];

function SearchField({
  filter,
  onChange,
  autoFocus,
}: {
  filter: TicketFilter;
  onChange: (filter: TicketFilter) => void;
  autoFocus?: boolean;
}) {
  return (
    <InputGroup startElement={<LuSearch />}>
      <Input
        size="sm"
        type="search"
        placeholder="Hae tikettejä"
        aria-label="Hae tikettejä"
        value={filter.query}
        // The mobile field opens on a tap meant for typing.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus={autoFocus}
        onChange={e => onChange({ ...filter, query: e.target.value })}
      />
    </InputGroup>
  );
}

/** Search and priority filter in the header. */
export function FilterControls({
  filter,
  onChange,
  onToggleSearch,
}: {
  filter: TicketFilter;
  onChange: (filter: TicketFilter) => void;
  /** Opens the search row on narrow screens. */
  onToggleSearch: () => void;
}) {
  const toggle = (priority: Priority, on: boolean) =>
    onChange({
      ...filter,
      priorities: on
        ? [...filter.priorities, priority]
        : filter.priorities.filter(p => p !== priority),
    });
  return (
    <>
      <Box display={{ base: 'none', md: 'block' }} w="56">
        <SearchField filter={filter} onChange={onChange} />
      </Box>
      <IconButton
        aria-label="Hae"
        variant="ghost"
        size="sm"
        display={{ base: 'inline-flex', md: 'none' }}
        onClick={onToggleSearch}
      >
        <LuSearch />
      </IconButton>
      <Menu.Root closeOnSelect={false}>
        <Menu.Trigger asChild>
          <IconButton
            aria-label="Suodata prioriteetin mukaan"
            variant={filter.priorities.length > 0 ? 'subtle' : 'ghost'}
            size="sm"
          >
            <LuFilter />
          </IconButton>
        </Menu.Trigger>
        <Portal>
          <Menu.Positioner>
            <Menu.Content>
              <Menu.ItemGroup>
                <Menu.ItemGroupLabel>Prioriteetti</Menu.ItemGroupLabel>
                {PRIORITIES.map(p => (
                  <Menu.CheckboxItem
                    key={p.value}
                    value={p.value}
                    checked={filter.priorities.includes(p.value)}
                    onCheckedChange={on => toggle(p.value, on)}
                  >
                    {p.label}
                    <Menu.ItemIndicator />
                  </Menu.CheckboxItem>
                ))}
              </Menu.ItemGroup>
            </Menu.Content>
          </Menu.Positioner>
        </Portal>
      </Menu.Root>
    </>
  );
}

/** The search field on narrow screens, and the "filter on" notice. */
export function FilterRow({
  filter,
  onChange,
  searchOpen,
}: {
  filter: TicketFilter;
  onChange: (filter: TicketFilter) => void;
  searchOpen: boolean;
}) {
  const filtering = isFiltering(filter);
  if (!searchOpen && !filtering) return null;
  return (
    <Box px={{ base: 3, md: 6 }} pb={2}>
      {searchOpen ? (
        <Box display={{ base: 'block', md: 'none' }} mb={filtering ? 2 : 0}>
          <SearchField filter={filter} onChange={onChange} autoFocus />
        </Box>
      ) : null}
      {filtering ? (
        <HStack gap={2}>
          <Text fontSize="sm" color="fg.muted">
            Suodatin päällä
          </Text>
          <Button size="xs" variant="ghost" onClick={() => onChange(NO_FILTER)}>
            <LuX /> Tyhjennä
          </Button>
        </HStack>
      ) : null}
    </Box>
  );
}
