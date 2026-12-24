const OPENABLE = new Set(['http:', 'https:', 'mailto:']);

/**
 * Turns model-supplied text into a URL that is safe to hand to the OS opener, or throws.
 * Without this check `open`, `xdg-open` and `Start-Process` would also run files, apps and custom handlers.
 */
export function toOpenableUrl(raw: string): string {
  const trimmed = raw.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^[^/:]+:\d+(\/|$)/.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error(`Not a valid URL: "${raw.slice(0, 80)}"`);
  }
  if (!OPENABLE.has(url.protocol)) {
    throw new Error(`Refused to open "${raw.slice(0, 80)}": only http, https and mailto links are allowed`);
  }
  return url.toString();
}

const OPENABLE_DOCUMENTS = new Set([
  '.md', '.txt', '.json', '.csv', '.tsv', '.pdf', '.rtf', '.log', '.html', '.htm',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.heic',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp', '.pages', '.numbers', '.key',
  '.mp3', '.m4a', '.wav', '.mp4', '.mov', '.webm',
]);

/** Documents open in a viewer; anything else (.app, .exe, .command, .sh, ...) could execute code. */
export function isOpenableDocument(filePath: string): boolean {
  const dot = filePath.lastIndexOf('.');
  return dot > 0 && OPENABLE_DOCUMENTS.has(filePath.slice(dot).toLowerCase());
}
