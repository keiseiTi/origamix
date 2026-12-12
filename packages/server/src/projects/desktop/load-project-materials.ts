import { ProjectManifestStore } from './project-manifest-store';
import { getManifestMaterials } from '../shared/project-materials';

export const loadProjectMaterials = async (projectPath: string) =>
  getManifestMaterials(await new ProjectManifestStore().readManifest(projectPath));
