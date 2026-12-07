import { applicationPages } from '@origamix/runtime';
import manifest from '../../origamix.project.json';
import { projectConfig } from './project-config';

export const projectPages = applicationPages({ pages: manifest.pages, shell: projectConfig.shell });
