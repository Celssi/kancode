/*
 * Attachment types: images the agent looks at, and documents it reads
 * (PDFs, text, logs, data). The agent opens both with its Read tool.
 */

export const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export const DOCUMENT_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'text/csv': 'csv',
  'application/json': 'json',
  'text/yaml': 'yaml',
};

/** Content type by file extension, for files the browser leaves untyped. */
const BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  log: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  yaml: 'text/yaml',
  yml: 'text/yaml',
};

/** Types the browser reports that mean one of ours. */
const ALIASES: Record<string, string> = {
  'text/x-markdown': 'text/markdown',
  'application/x-yaml': 'text/yaml',
  'application/yaml': 'text/yaml',
  'text/x-yaml': 'text/yaml',
  'text/x-log': 'text/plain',
};

export const ATTACHMENT_TYPES = [
  ...Object.keys(IMAGE_TYPES),
  ...Object.keys(DOCUMENT_TYPES),
];

/** The `accept` attribute of the file picker. */
export const ATTACHMENT_ACCEPT = [
  ...ATTACHMENT_TYPES,
  ...Object.keys(BY_EXTENSION).map(ext => `.${ext}`),
].join(',');

/**
 * The content type an attachment is stored with: the browser's type when
 * it is one of ours, else the file extension's; null when unsupported. Pure.
 */
export function attachmentType(name: string, type: string): string | null {
  const reported = ALIASES[type] ?? type;
  if (ATTACHMENT_TYPES.includes(reported)) return reported;
  // Browsers often send '' or application/octet-stream for .log, .md, .yml.
  if (
    type &&
    type !== 'application/octet-stream' &&
    !type.startsWith('text/')
  ) {
    return null;
  }
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return BY_EXTENSION[ext] ?? null;
}

/** The stored file's extension for a supported content type. Pure. */
export function extensionFor(type: string): string | null {
  return IMAGE_TYPES[type] ?? DOCUMENT_TYPES[type] ?? null;
}

export function isImage(type: string): boolean {
  return type in IMAGE_TYPES;
}

/** Ollama text models cannot consume vision input; keep documents only. */
export function attachmentsForAgent<T extends { contentType: string }>(
  attachments: readonly T[] | undefined,
  provider: 'anthropic' | 'ollama'
): { attachments: T[]; skippedImages: number } {
  const all = attachments ?? [];
  if (provider !== 'ollama') {
    return { attachments: [...all], skippedImages: 0 };
  }
  const kept = all.filter(a => !isImage(a.contentType));
  return { attachments: kept, skippedImages: all.length - kept.length };
}

/** "12 kt", "1,4 Mt". Pure. */
export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} kt`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mt`;
}
