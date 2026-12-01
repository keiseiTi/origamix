import { nanoid } from 'nanoid';

export const isMacDesktop = (): boolean => window.api?.platform === 'darwin';

export const uniqueId = (len?: number) => nanoid(len);

export const workbenchHost = (): 'desktop' | 'web' =>
  typeof window.api?.backend?.getConnection === 'function' ? 'desktop' : 'web';
