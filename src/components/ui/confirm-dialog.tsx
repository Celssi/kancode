'use client';

import type { ReactNode } from 'react';
import { Button, Dialog, HStack, Portal, Text } from '@chakra-ui/react';

/**
 * A confirmation dialog that replaces `window.confirm`. The parent controls
 * `open`; `onConfirm` and `onCancel` decide what happens after the choice.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Poista',
  cancelLabel = 'Peruuta',
  destructive = true,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={e => !e.open && onCancel()}
      size="sm"
      placement="center"
      motionPreset="slide-in-bottom"
      role="alertdialog"
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content
            maxW={{ base: '100vw', md: '420px' }}
            mx={{ base: 0, md: 'auto' }}
          >
            <Dialog.Header>
              <Dialog.Title>{title}</Dialog.Title>
            </Dialog.Header>
            {description ? (
              <Dialog.Body>
                <Text fontSize="sm">{description}</Text>
              </Dialog.Body>
            ) : null}
            <Dialog.Footer>
              <HStack w="full" justify="flex-end" gap={2}>
                <Button variant="ghost" size="sm" onClick={onCancel}>
                  {cancelLabel}
                </Button>
                <Dialog.ActionTrigger
                  asChild
                  colorPalette={destructive ? 'red' : undefined}
                >
                  <Button size="sm" onClick={onConfirm}>
                    {confirmLabel}
                  </Button>
                </Dialog.ActionTrigger>
              </HStack>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
