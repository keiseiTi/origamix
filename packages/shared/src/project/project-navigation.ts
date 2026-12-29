import type { AppVariable } from './application.ts';
export interface PageNavigationMetadata {
  appVariables?: readonly Pick<AppVariable, 'name' | 'type' | 'description'>[];
  pages: readonly { pageId: string; name: string; path?: string }[];
}
export interface ProjectNavigationInfo extends PageNavigationMetadata {
  runtime: 'origamix' | 'external';
  layoutEnabled: boolean;
  loginPageId?: string;
}
