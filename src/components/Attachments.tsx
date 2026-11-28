'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Box,
  Button,
  CloseButton,
  Dialog,
  Flex,
  IconButton,
  Image,
  Portal,
  SimpleGrid,
  Spinner,
  Text,
} from '@chakra-ui/react';
import { LuFileText, LuPaperclip, LuX } from 'react-icons/lu';
import type { TicketAttachment } from '@shared/types';
import {
  ATTACHMENT_ACCEPT,
  attachmentType,
  formatSize,
  isImage,
} from '@shared/attachments';
import { attachableFiles, useAttachmentUrl } from '@/lib/attachments';
import { toaster } from '@/components/ui/toaster-instance';

/** A document's tile: its icon, name and size; opens in a new tab. */
function DocumentFace({
  src,
  name,
  size,
}: {
  src: string | null;
  name: string;
  size: number;
}) {
  const face = (
    <Flex
      h="full"
      direction="column"
      align="center"
      justify="center"
      gap={1}
      p={2}
      textAlign="center"
    >
      <LuFileText size={22} />
      <Text fontSize="xs" lineClamp={2} wordBreak="break-all">
        {name}
      </Text>
      <Text fontSize="2xs" color="fg.muted">
        {formatSize(size)}
      </Text>
    </Flex>
  );
  if (!src) return face;
  return (
    <a
      href={src}
      target="_blank"
      rel="noreferrer"
      aria-label={`Avaa ${name}`}
      style={{ display: 'block', height: '100%' }}
    >
      {face}
    </a>
  );
}

function Thumb({
  src,
  alt,
  onOpen,
  onRemove,
  file,
}: {
  src: string | null;
  alt: string;
  onOpen?: () => void;
  onRemove?: () => void;
  /** Set for a non-image attachment: shown as a file tile. */
  file?: { size: number };
}) {
  return (
    <Box
      position="relative"
      aspectRatio={4 / 3}
      borderRadius="lg"
      overflow="hidden"
      borderWidth="1px"
      borderColor="border"
      bg="bg.muted"
    >
      {file ? (
        <DocumentFace src={src} name={alt} size={file.size} />
      ) : src ? (
        <Image
          src={src}
          alt={alt}
          w="full"
          h="full"
          objectFit="cover"
          cursor={onOpen ? 'zoom-in' : undefined}
          onClick={onOpen}
        />
      ) : (
        <Flex h="full" align="center" justify="center">
          <Spinner size="sm" />
        </Flex>
      )}
      {onRemove ? (
        <IconButton
          aria-label={`Poista ${alt}`}
          size="2xs"
          variant="solid"
          colorPalette="gray"
          position="absolute"
          top={1}
          right={1}
          borderRadius="full"
          onClick={onRemove}
        >
          <LuX />
        </IconButton>
      ) : null}
    </Box>
  );
}

function StoredThumb({
  ticketId,
  attachment,
  onOpen,
  onRemove,
}: {
  ticketId: string;
  attachment: TicketAttachment;
  onOpen: (src: string) => void;
  onRemove?: () => void;
}) {
  const src = useAttachmentUrl(ticketId, attachment.id);
  const image = isImage(attachment.contentType);
  return (
    <Thumb
      src={src}
      alt={attachment.name}
      onOpen={src && image ? () => onOpen(src) : undefined}
      onRemove={onRemove}
      file={image ? undefined : { size: attachment.size }}
    />
  );
}

/** Full-size image viewer. */
function Lightbox({
  src,
  onClose,
}: {
  src: string | null;
  onClose: () => void;
}) {
  return (
    <Dialog.Root
      open={src !== null}
      onOpenChange={e => !e.open && onClose()}
      size="cover"
      placement="center"
    >
      <Portal>
        <Dialog.Backdrop bg="blackAlpha.800" />
        <Dialog.Positioner>
          <Dialog.Content
            bg="transparent"
            shadow="none"
            alignItems="center"
            justifyContent="center"
            onClick={onClose}
          >
            {src ? (
              <Image
                src={src}
                alt=""
                maxH="90dvh"
                maxW="95vw"
                objectFit="contain"
                borderRadius="md"
              />
            ) : null}
            <Dialog.CloseTrigger asChild>
              <CloseButton size="sm" variant="solid" />
            </Dialog.CloseTrigger>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}

/** Button + hidden file input that reports picked attachments. */
export function AddFilesButton({
  onFiles,
  children,
  loading,
}: {
  onFiles: (files: File[]) => void;
  children?: ReactNode;
  loading?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => input.current?.click()}
        loading={loading}
      >
        <LuPaperclip /> {children ?? 'Lisää liite'}
      </Button>
      <input
        ref={input}
        type="file"
        accept={ATTACHMENT_ACCEPT}
        multiple
        hidden
        onChange={e => {
          const { files, rejected } = attachableFiles(e.target.files);
          if (rejected) {
            toaster.warning({
              title: 'Tiedostoa ei tueta tai se on yli 10 Mt',
            });
          }
          if (files.length) onFiles(files);
          e.target.value = '';
        }}
      />
    </>
  );
}

/** An image picked but not uploaded yet, with its preview object URL. */
export interface PendingImage {
  id: string;
  file: File;
  url: string;
}

/**
 * Pending images whose preview URLs are revoked when an image is removed or
 * the owner unmounts.
 */
export function usePendingImages() {
  const [images, setImages] = useState<PendingImage[]>([]);
  const urls = useRef(new Set<string>());

  useEffect(() => {
    const live = urls.current;
    return () => {
      live.forEach(url => URL.revokeObjectURL(url));
      live.clear();
    };
  }, []);

  const add = (files: File[]) => {
    const added = files.map(file => {
      // Revoked through `urls`: by remove/clear, or on unmount.
      // react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      return { id: crypto.randomUUID(), file, url };
    });
    setImages(list => [...list, ...added]);
  };
  const revoke = (list: PendingImage[]) =>
    list.forEach(image => {
      URL.revokeObjectURL(image.url);
      urls.current.delete(image.url);
    });
  const remove = (id: string) => {
    revoke(images.filter(image => image.id === id));
    setImages(list => list.filter(image => image.id !== id));
  };
  const clear = () => {
    revoke(images);
    setImages([]);
  };
  return { images, add, remove, clear };
}

/** Thumbnails for images not uploaded yet (new ticket dialog). */
export function PendingImages({
  images,
  onRemove,
}: {
  images: PendingImage[];
  onRemove: (id: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (images.length === 0) return null;
  return (
    <>
      <SimpleGrid columns={{ base: 3, md: 4 }} gap={2}>
        {images.map(image => {
          const type = attachmentType(image.file.name, image.file.type) ?? '';
          const file = isImage(type) ? undefined : { size: image.file.size };
          return (
            <Thumb
              key={image.id}
              src={image.url}
              alt={image.file.name}
              onOpen={file ? undefined : () => setOpen(image.url)}
              onRemove={() => onRemove(image.id)}
              file={file}
            />
          );
        })}
      </SimpleGrid>
      <Lightbox src={open} onClose={() => setOpen(null)} />
    </>
  );
}

/** A ticket's stored attachments: image thumbnails and document tiles. */
export function TicketImages({
  ticketId,
  attachments,
  onRemove,
  uploading,
}: {
  ticketId: string;
  attachments: TicketAttachment[];
  onRemove?: (attachment: TicketAttachment) => void;
  uploading: number;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (attachments.length === 0 && uploading === 0) return null;
  return (
    <>
      <SimpleGrid columns={{ base: 3, md: 4 }} gap={2}>
        {attachments.map(attachment => (
          <StoredThumb
            key={attachment.id}
            ticketId={ticketId}
            attachment={attachment}
            onOpen={setOpen}
            onRemove={onRemove ? () => onRemove(attachment) : undefined}
          />
        ))}
        {Array.from({ length: uploading }, (_, i) => (
          <Thumb key={`up-${i}`} src={null} alt="Ladataan" />
        ))}
      </SimpleGrid>
      <Lightbox src={open} onClose={() => setOpen(null)} />
    </>
  );
}

export function PasteHint() {
  return (
    <Text fontSize="xs" color="fg.subtle">
      Voit myös liittää kuvakaappauksen leikepöydältä tai raahata tähän kuvia,
      PDF:iä, lokeja tai muita tekstitiedostoja.
    </Text>
  );
}
