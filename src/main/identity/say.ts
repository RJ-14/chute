/** A problem in words for the user. Any other error may hold a path or a piece of data, so its text stays inside. */
export class Say extends Error {}

export const sentence = (err: unknown): string => {
  if (err instanceof Say) return err.message;
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'ENOSPC') return 'The disk is full, so nothing was changed.';
  if (code === 'EACCES' || code === 'EPERM' || code === 'EBUSY') return 'The file is in use or protected, so nothing was changed.';
  return 'That did not work. Nothing was changed.';
};
