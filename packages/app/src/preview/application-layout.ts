import {
  applicationIssue,
  type ApplicationConfig,
  projectShellIssue,
  type InitialLayoutVariant,
  type ProjectShell,
} from '@origamix/shared';
import type { ReactNode } from 'react';

export interface ApplicationPreviewLayout {
  application?: ApplicationConfig;
  simulation?: { values: Record<string, unknown> };
  title: string;
  enabled: boolean;
  variant: InitialLayoutVariant;
  shell: ProjectShell;
  pages: { pageId: string; name: string }[];
}

export const isApplicationPreviewLayout = (value: unknown): value is ApplicationPreviewLayout => {
  if (!value || typeof value !== 'object') return false;
  const layout = value as ApplicationPreviewLayout;
  return (
    typeof layout.title === 'string' &&
    typeof layout.enabled === 'boolean' &&
    (layout.variant === 'side' || layout.variant === 'top' || layout.variant === 'mix') &&
    Array.isArray(layout.pages) &&
    layout.pages.every(
      (page) => page && typeof page.pageId === 'string' && typeof page.name === 'string',
    ) &&
    projectShellIssue(layout.shell, layout.pages) === null &&
    (layout.application === undefined ||
      !applicationIssue(layout.application, layout.pages, layout.shell)) &&
    (layout.simulation === undefined ||
      (!!layout.simulation?.values &&
        typeof layout.simulation.values === 'object' &&
        !Array.isArray(layout.simulation.values)))
  );
};

export interface ApplicationLayoutProps {
  config: ProjectShell;
  title: string;
  enabled: boolean;
  variant: InitialLayoutVariant;
  pages: readonly { pageId: string; name: string }[];
  currentPageId?: string;
  onNavigate: (pageId: string) => void;
  children: ReactNode;
}
