'use client';

import type { ReactNode } from 'react';
import { CloseButton, Dialog, Portal } from '@chakra-ui/react';

const MAX_WIDTH = { sm: '420px', md: '560px', lg: '720px', xl: '900px' };

/**
 * A dialog that fills the screen on phones and is a centered, content-high
 * card on larger screens. The body scrolls; header and footer stay put.
 */
export function AppDialog({
  open,
  onClose,
  title,
  footer,
  children,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(e) => !e.open && onClose()}
      size={size}
      placement='center'
      scrollBehavior='inside'
      motionPreset='slide-in-bottom'
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner p={{ base: 0, md: 4 }}>
          <Dialog.Content
            w='full'
            maxW={{ base: '100vw', md: MAX_WIDTH[size] }}
            h={{ base: '100dvh', md: 'auto' }}
            maxH={{ base: '100dvh', md: 'min(85dvh, 760px)' }}
            my={{ base: 0, md: 'auto' }}
            borderRadius={{ base: 0, md: '2xl' }}
            pt={{ base: 'env(safe-area-inset-top)', md: 0 }}
          >
            <Dialog.Header pr={12}>
              <Dialog.Title>{title}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>{children}</Dialog.Body>
            {footer ? (
              <Dialog.Footer
                borderTopWidth='1px'
                borderColor='border.muted'
                pt={3}
                pb={{ base: 'max(1rem, env(safe-area-inset-bottom))', md: 4 }}
              >
                {footer}
              </Dialog.Footer>
            ) : null}
            <Dialog.CloseTrigger asChild>
              <CloseButton size='sm' />
            </Dialog.CloseTrigger>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
