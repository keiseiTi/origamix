// Relative project assets and HTTP(S) only. Do not resolve against the editor's origin.
export const assetURL = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return;
  const path = value.trim();
  if (!path || /[\\\s"<>]|^\/\//.test(path)) return;
  try {
    const url = new URL(path, 'https://project.invalid/');
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return path;
  } catch {
    return;
  }
};
