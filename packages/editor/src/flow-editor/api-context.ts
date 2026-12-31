import { createContext, useContext } from 'react';
import type { ApiBindingDescription } from '@origamix/shared';

export const ProjectApiContext = createContext<ApiBindingDescription | undefined>(undefined);
export const useProjectApi = () => useContext(ProjectApiContext);
