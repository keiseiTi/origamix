export interface PageNavigationMetadata {
  appVariables?: readonly Pick<
    import('./application.ts').AppVariable,
    'name' | 'type' | 'description'
  >[];
  pages: readonly { pageId: string; name: string; path?: string }[];
}
export interface ProjectNavigationInfo extends PageNavigationMetadata {
  runtime: 'origamix' | 'external';
  layoutEnabled: boolean;
  loginPageId?: string;
}
