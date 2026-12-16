import { readProjectShell, type ProjectManifest } from '@origamix/shared';
import manifest from '../../origamix.project.json';
import { readLayoutVariant, readRoutingConfig } from './routing-config';

const routing = readRoutingConfig(manifest);
const savedShell = readProjectShell(manifest);
const pages: Parameters<typeof readProjectShell>[0]['pages'] = manifest.pages;
const shell: ReturnType<typeof readProjectShell> = manifest.layout.enabled
  ? savedShell
  : {
      title: '',
      logo: '',
      standalonePageIds: [],
      homePageId: pages[0]?.pageId,
      notFoundPageId: undefined,
    };

export const projectConfig = {
  routing,
  application: (manifest as ProjectManifest).application,
  shell: {
    ...shell,
    logo: shell.logo.startsWith('/') ? routing.basePath + shell.logo.slice(1) : shell.logo,
  },
  name: manifest.name,
  pageDirectory: manifest.pageDirectory,
  layoutEnabled: manifest.layout.enabled,
  layoutVariant: readLayoutVariant(manifest),
};
