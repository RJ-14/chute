import fs from 'node:fs';
import path from 'node:path';

/** Finds a helper shipped in `native/`: next to the app when packaged, in the repository otherwise. */
export function resolveNativeAsset(relativePath: string): string {
  // Set by Electron; absent under plain Node (tests).
  const { resourcesPath } = process as { resourcesPath?: string };
  const candidates = [
    ...(resourcesPath ? [path.join(resourcesPath, 'native', relativePath)] : []),
    // src/main/os and dist-main/main/os are equally deep below the project root.
    path.join(__dirname, '..', '..', '..', 'native', relativePath),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    throw new Error(`Native helper "${relativePath}" is missing. Run "pnpm build:native".`);
  }
  return found;
}
