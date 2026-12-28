import { createContext, useContext } from 'react';
import type { ProjectApiDocument } from '@origamix/shared';

export const ProjectApiContext = createContext<ProjectApiDocument | undefined>(undefined);
export const useProjectApi = () => useContext(ProjectApiContext);
