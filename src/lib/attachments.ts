'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { MAX_ATTACHMENT_BYTES, type TicketAttachment } from '@shared/types';
import { attachmentType } from '@shared/attachments';
import { auth } from '@/lib/firebase';

/**
 * Supported files (images and documents) from a paste or drop event or a
 * file input, filtered and checked.
 */
export function attachableFiles(list: FileList | File[] | null | undefined): {
  files: File[];
  rejected: number;
} {
  const all = Array.from(list ?? []);
  const files = all.filter(
    f =>
      attachmentType(f.name, f.type) !== null && f.size <= MAX_ATTACHMENT_BYTES
  );
  return { files, rejected: all.length - files.length };
}

async function errorMessage(response: Response, fallback: string) {
  const json = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;
  return json?.error ?? fallback;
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
      'Content-Type': attachmentType(file.name, file.type) ?? file.type,
      'X-File-Name': encodeURIComponent(file.name || 'liite'),
    },
    body: file,
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response, 'Lataus epäonnistui.'));
  }
  return (await response.json()) as TicketAttachment;
}

export async function deleteAttachment(ticketId: string, attachmentId: string) {
  const token = await auth.currentUser?.getIdToken();
  const response = await fetch(
    `/api/tickets/${ticketId}/attachments/${attachmentId}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!response.ok) {
    throw new Error(await errorMessage(response, 'Poisto epäonnistui.'));
  }
}

/**
 * Object URLs for attachments, shared by every component showing the
 * same image. A URL is revoked a while after its last viewer unmounts, so
 * reopening a ticket right away does not download the image again.
 */
interface UrlEntry {
  url: string | null;
  viewers: number;
  listeners: Set<() => void>;
  release?: ReturnType<typeof setTimeout>;
}

const RELEASE_DELAY_MS = 60_000;
const urls = new Map<string, UrlEntry>();

async function loadUrl(key: string, entry: UrlEntry) {
  try {
    const token = await auth.currentUser?.getIdToken();
    const response = await fetch(`/api/tickets/${key}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error('Liitettä ei voitu ladata.');
    const url = URL.createObjectURL(await response.blob());
    if (urls.get(key) !== entry) {
      URL.revokeObjectURL(url);
      return;
    }
    entry.url = url;
    entry.listeners.forEach(listener => listener());
  } catch {
    // Forget the failure so the next viewer retries.
    if (urls.get(key) === entry && entry.viewers === 0) urls.delete(key);
  }
}

function subscribeUrl(key: string, listener: () => void) {
  let entry = urls.get(key);
  if (!entry) {
    entry = { url: null, viewers: 0, listeners: new Set() };
    urls.set(key, entry);
    void loadUrl(key, entry);
  }
  const current = entry;
  clearTimeout(current.release);
  current.viewers++;
  current.listeners.add(listener);
  return () => {
    current.viewers--;
    current.listeners.delete(listener);
    if (current.viewers > 0) return;
    current.release = setTimeout(() => {
      if (current.viewers > 0 || urls.get(key) !== current) return;
      urls.delete(key);
      if (current.url) URL.revokeObjectURL(current.url);
    }, RELEASE_DELAY_MS);
  };
}

/** An object URL for an attachment, fetched with the user's token. */
export function useAttachmentUrl(
  ticketId: string,
  attachmentId: string
): string | null {
  const key = `${ticketId}/attachments/${attachmentId}`;
  const subscribe = useCallback(
    (listener: () => void) => subscribeUrl(key, listener),
    [key]
  );
  return useSyncExternalStore(
    subscribe,
    () => urls.get(key)?.url ?? null,
    () => null
  );
}

async function uploadAttachmentsFrom(
  ticketId: string,
  files: File[],
  index: number,
  failures: number
): Promise<number> {
  if (index >= files.length) return failures;
  const file = files[index];
  if (!file) return failures;
  try {
    await uploadAttachment(ticketId, file);
    return uploadAttachmentsFrom(ticketId, files, index + 1, failures);
  } catch {
    return uploadAttachmentsFrom(ticketId, files, index + 1, failures + 1);
  }
}

/** Uploads files in order; returns how many failed. */
export function uploadAttachmentsSequential(
  ticketId: string,
  files: File[]
): Promise<number> {
  return uploadAttachmentsFrom(ticketId, files, 0, 0);
}
