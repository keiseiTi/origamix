import type { AgentRun } from '@origamix/shared';
import { createContext, useContext, type ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface AppExtensions {
  slots?: {
    componentRequest?: ComponentType<{
      run: AgentRun;
      refresh: () => Promise<void>;
    }>;
    sidebarHeader?: ComponentType;
    sidebarNavigation?: ComponentType;
    sidebarFooter?: ComponentType;
  };
  settings?: readonly {
    id: string;
    label: string;
    icon: LucideIcon;
    component: ComponentType;
  }[];
  routes?: readonly {
    path: string;
    label: string;
    component: ComponentType;
  }[];
}

export const ExtensionContext = createContext<AppExtensions>({});
export const useAppExtensions = () => useContext(ExtensionContext);
