import { readProjectShell, type ProjectManifest } from '@origamix/shared';
import manifest from '../../origamix.project.json';
import { readLayoutVariant, readRoutingConfig } from './routing-config';

const routing = readRoutingConfig(manifest);
const savedShell = readProjectShell(manifest);
const pages: ProjectManifest['pages'] = manifest.pages;
const shell: ReturnType<typeof readProjectShell> = manifest.layout.enabled
  ? savedShell
  : {
      title: '',
      logo: '',
      standalonePageIds: [],
      homePageId: pages[0]?.pageId,
      notFoundPageId: undefined,
    };

const application = (manifest as ProjectManifest).application;
if (application?.auth.enabled) {
  shell.loginPageId = savedShell.loginPageId;
  const candidates = pages.filter((page) => page.pageId !== shell.loginPageId);
  shell.homePageId = (
    candidates.find((page) => page.pageId === savedShell.homePageId) ??
    candidates.find((page) => page.slug === 'home') ??
    candidates[0]
  )?.pageId;
}
export const projectConfig = {
  routing,
  application,
  shell: {
    ...shell,
    logo: shell.logo.startsWith('/') ? routing.basePath + shell.logo.slice(1) : shell.logo,
  },
  name: manifest.name,
  pageDirectory: manifest.pageDirectory,
  layoutEnabled: manifest.layout.enabled,
  layoutVariant: readLayoutVariant(manifest),
};
