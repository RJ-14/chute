/** What an extension says about itself, in `manifest.json`. */
export interface ExtensionManifest {
  id: string;
  name: string;
  version: string;
  api: 1;
  /** Addresses its page may reach: https or wss, without a path. */
  connect: string[];
  /** Sites it may open in the browser. */
  links: string[];
  /** The page behind "Open", one of its own files. */
  settingsPage?: string;
}
