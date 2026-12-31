/**
 * Classical deterministic shortcuts for the browsing asks that need no model
 * judgment: a literal address, or "search X on <site>". The result is a hint
 * the model can take in one open_url action instead of navigating a homepage
 * and typing into its search box over several round trips. It is only a hint:
 * the model still decides, and open_url still passes the rules/permissions
 * checks, so a shortcut can never smuggle an action past a guardrail.
 */

const SEARCH_TEMPLATES: Record<string, string> = {
  google: 'https://www.google.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
  bing: 'https://www.bing.com/search?q=',
  youtube: 'https://www.youtube.com/results?search_query=',
  wikipedia: 'https://en.wikipedia.org/w/index.php?search=',
  github: 'https://github.com/search?q=',
  amazon: 'https://www.amazon.com/s?k=',
  maps: 'https://www.google.com/maps/search/',
  'google maps': 'https://www.google.com/maps/search/',
};

const DOMAIN = /^(?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?$/i;

/** "open report.md" names a file, not a website, however domain-shaped it looks. */
const FILE_EXTENSION = /\.(md|markdown|txt|pdf|docx?|xlsx?|pptx?|csv|json|ya?ml|toml|png|jpe?g|gif|webp|svg|mp3|mp4|wav|zip|tar|gz|exe|dmg|pkg|msi|html?|css|js|ts|py|rs|go|java|c|cpp|h|sh|log)$/i;

/** A direct URL for a literal browsing ask, or undefined when judgment is needed. */
export function browseShortcut(prompt: string): string | undefined {
  const text = prompt.trim().replace(/[.!?]+$/, '');
  // "search <query> on youtube", "look up <query> on wikipedia", "find <query> on github"
  const search = /^(?:please\s+)?(?:search(?:\s+for)?|look\s+up|find)\s+(.+?)\s+on\s+([\w ]+)$/i.exec(text);
  if (search) {
    const template = SEARCH_TEMPLATES[search[2].trim().toLowerCase()];
    if (template) return template + encodeURIComponent(search[1].trim());
    return undefined;
  }
  // "open example.com", "go to https://…", or a bare address as the whole ask.
  const open = /^(?:please\s+)?(?:open|go\s+to|visit|browse\s+to)\s+(\S+)$/i.exec(text);
  const candidate = open?.[1] ?? (/^\S+$/.test(text) ? text : undefined);
  if (candidate && DOMAIN.test(candidate) && !FILE_EXTENSION.test(candidate)) {
    return /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
  }
  return undefined;
}

/** The hint line seeded into the run, phrased so the model can also ignore it. */
export function browseShortcutHint(prompt: string): string | undefined {
  const url = browseShortcut(prompt);
  return url ? `[Shortcut: this ask maps directly to ${url} — open_url it in one action unless the user meant something else.]` : undefined;
}
