'use client';

import { useEffect, useState } from 'react';
import {
  ATTACHMENT_TYPES,
  MAX_ATTACHMENT_BYTES,
  type TicketAttachment,
} from '@shared/types';
import { auth } from '@/lib/firebase';

/** Image files from a paste or drop event / file input, filtered and checked. */
export function imageFiles(list: FileList | File[] | null | undefined): {
  files: File[];
  rejected: number;
} {
  const all = Array.from(list ?? []);
  const files = all.filter(
    f => ATTACHMENT_TYPES.includes(f.type) && f.size <= MAX_ATTACHMENT_BYTES
  );
  return { files, rejected: all.length - files.length };
}

export async function uploadAttachment(
  ticketId: string,
  file: File
): Promise<TicketAttachment> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Kirjaudu sisään uudelleen.');
  const response = await fetch(`/api/tickets/${ticketId}/attachments`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': file.type,
      'X-File-Name': encodeURIComponent(file.name || 'kuva'),
    },
    body: file,
  });
  const json = (await response.json().catch(() => null)) as
    (TicketAttachment & { error?: string }) | null;
  if (!response.ok || !json)
    throw new Error(json?.error ?? 'Lataus epäonnistui.');
  return json;
}

export async function deleteAttachment(ticketId: string, attachmentId: string) {
  const token = await auth.currentUser?.getIdToken();
  await fetch(`/api/tickets/${ticketId}/attachments/${attachmentId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
}

const urlCache = new Map<string, Promise<string>>();

/** An object URL for an attachment, fetched with the user's token. */
export function useAttachmentUrl(
  ticketId: string,
  attachmentId: string
): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const key = `${ticketId}/${attachmentId}`;
    let promise = urlCache.get(key);
    if (!promise) {
      promise = (async () => {
        const token = await auth.currentUser?.getIdToken();
        const response = await fetch(
          `/api/tickets/${ticketId}/attachments/${attachmentId}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        if (!response.ok) throw new Error('Kuvaa ei voitu ladata.');
        return URL.createObjectURL(await response.blob());
      })();
      urlCache.set(key, promise);
      promise.catch(() => urlCache.delete(key));
    }
    let alive = true;
    promise.then(
      value => alive && setUrl(value),
      () => undefined
    );
    return () => {
      alive = false;
    };
  }, [ticketId, attachmentId]);
  return url;
}
