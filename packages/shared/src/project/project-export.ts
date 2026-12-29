export interface ProjectExportFile {
  path: string;
  text: string;
  sha256: string;
}

export interface ProjectExportSnapshot {
  projectId: string;
  code: string;
  template: { version: string; sha256: string };
  delivery: {
    pages: {
      pageId: string;
      slug: string;
      revisionId: string;
      workingVersion: number;
      schemaHash: string;
    }[];
    apiRevision: number;
    environments: string[];
    materials: { name: string; version: string; sha256: string }[];
  };
  files: ProjectExportFile[];
}
