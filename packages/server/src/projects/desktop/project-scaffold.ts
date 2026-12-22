import { mkdir } from 'node:fs/promises';
import { ProjectManifestStore } from './project-manifest-store';
import { withExclusiveProjectActivity } from '../project-activity';
import { nanoid } from 'nanoid';

/** Existing projects only opt into page management; never copy an application scaffold. */
export class ProjectScaffoldService {
  initializeExistingProject = (
    path: string,
    input: { name: string; code: string; pageDirectory: string },
  ): Promise<void> =>
    withExclusiveProjectActivity(path, async () => {
      await mkdir(path, { recursive: true });
      await new ProjectManifestStore().initializeManifest(path, {
        ...input,
        projectId: `project_${nanoid()}`,
        runtime: 'external',
      });
    });
}
