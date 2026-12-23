'use client';

import { useState } from 'react';
import { HStack, Stack, Text } from '@chakra-ui/react';
import type { Ticket, TicketAttachment } from '@shared/types';
import { showError } from '@/lib/notify';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AddFilesButton, TicketImages } from '@/components/Attachments';
import {
  deleteAttachment,
  attachableFiles,
  uploadAttachment,
} from '@/lib/attachments';

export function AttachmentsSection({
  ticket,
  locked,
}: {
  ticket: Ticket;
  locked: boolean;
}) {
  const [uploading, setUploading] = useState(0);
  const [removing, setRemoving] = useState<TicketAttachment | null>(null);
  const attachments = ticket.attachments ?? [];

  const upload = async (files: File[]) => {
    setUploading(n => n + files.length);
    for (const file of files) {
      try {
        // Uploaded one by one so the ticket keeps the files in order.
        // react-doctor-disable-next-line react-doctor/async-await-in-loop
        await uploadAttachment(ticket.id, file);
      } catch (error) {
        showError('Liitteen lataus epäonnistui', error);
      } finally {
        setUploading(n => n - 1);
      }
    }
  };

  return (
    <Stack
      gap={2}
      mt={6}
      onPaste={e => {
        const { files } = attachableFiles(e.clipboardData?.files);
        if (files.length && !locked) {
          e.preventDefault();
          void upload(files);
        }
      }}
      onDragOver={e => e.preventDefault()}
      onDrop={e => {
        const { files } = attachableFiles(e.dataTransfer?.files);
        if (files.length && !locked) {
          e.preventDefault();
          void upload(files);
        }
      }}
    >
      <HStack justify="space-between">
        <Text fontSize="sm" fontWeight="semibold">
          Liitteet {attachments.length ? `(${attachments.length})` : ''}
        </Text>
        {!locked ? (
          <AddFilesButton onFiles={files => void upload(files)} />
        ) : null}
      </HStack>
      <TicketImages
        ticketId={ticket.id}
        attachments={attachments}
        uploading={uploading}
        onRemove={
          locked
            ? undefined
            : attachment => {
                setRemoving(attachment);
              }
        }
      />
      <ConfirmDialog
        open={removing !== null}
        title="Poistetaanko liite?"
        description={removing?.name}
        onConfirm={() => {
          const attachment = removing;
          setRemoving(null);
          if (!attachment) return;
          deleteAttachment(ticket.id, attachment.id).catch(error =>
            showError('Liitteen poisto epäonnistui', error)
          );
        }}
        onCancel={() => setRemoving(null)}
      />
      {attachments.length === 0 && uploading === 0 ? (
        <Text fontSize="xs" color="fg.subtle">
          Kuvakaappaukset, luonnokset, PDF:t ja lokit auttavat agenttia. Liitä
          kuva leikepöydältä tai raahaa tiedosto tähän.
        </Text>
      ) : null}
    </Stack>
  );
}
