/** Opens a web page in the user's browser, also when the interface itself runs in one. */
export function openPage(url?: string): void {
  if (!url) return;
  if (window.chute?.openExternal) void window.chute.openExternal(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
}
