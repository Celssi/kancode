'use client';

import { Button, HStack, NativeSelect } from '@chakra-ui/react';
import { LuUndo2 } from 'react-icons/lu';
import type { Priority } from '@shared/types';

/** Priority picker and, after a Gemini refine, a button to undo it. */
export function DraftOptions({
  priority,
  onPriority,
  onUndoRefine,
}: {
  priority: Priority;
  onPriority: (priority: Priority) => void;
  /** Null when there is no refine to undo. */
  onUndoRefine: (() => void) | null;
}) {
  return (
    <HStack gap={2}>
      <NativeSelect.Root size='sm' width='36'>
        <NativeSelect.Field
          aria-label='Prioriteetti'
          value={priority}
          onChange={(e) => onPriority(e.target.value as Priority)}
        >
          <option value='high'>Kiireellinen</option>
          <option value='normal'>Normaali</option>
          <option value='low'>Matala</option>
        </NativeSelect.Field>
        <NativeSelect.Indicator />
      </NativeSelect.Root>
      {onUndoRefine ? (
        <Button size='sm' variant='ghost' onClick={onUndoRefine}>
          <LuUndo2 /> Kumoa hionta
        </Button>
      ) : null}
    </HStack>
  );
}
