export const isMacDesktop = (): boolean => window.api?.platform === 'darwin';

export const workbenchHost = (): 'desktop' | 'web' =>
  typeof window.api?.backend?.getConnection === 'function' ? 'desktop' : 'web';
