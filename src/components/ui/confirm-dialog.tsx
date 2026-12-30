'use client';

import type { ReactNode } from 'react';
import { Button, Dialog, Portal, Text } from '@chakra-ui/react';

/**
 * A confirmation dialog that replaces `window.confirm`. The parent controls
 * `open` and closes it in both callbacks. Escape and the backdrop cancel.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Poista',
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(e) => !e.open && onCancel()}
      size='sm'
      placement='center'
      motionPreset='slide-in-bottom'
      role='alertdialog'
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner px={4}>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>{title}</Dialog.Title>
            </Dialog.Header>
            {description ? (
              <Dialog.Body>
                <Text fontSize='sm'>{description}</Text>
              </Dialog.Body>
            ) : null}
            <Dialog.Footer gap={2}>
              <Button variant='ghost' size='sm' onClick={onCancel}>
                Peruuta
              </Button>
              <Button size='sm' colorPalette='red' onClick={onConfirm}>
                {confirmLabel}
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
