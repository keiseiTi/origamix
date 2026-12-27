import { pageComponentSource } from '../shared/page-component';
import { createFileAtomically, writeFileAtomically } from '../../infrastructure/atomic-file';
import { conflict } from '../../errors';
import { metadataPath } from '../../schema/metadata-path';
import { unlink, lstat, mkdir, readFile, readdir, rename } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { MaterialPackage, ProjectStack } from '@origamix/shared';
import { copyTemplate } from '../../templates/copy-template';
import { materialFiles } from '../../materials/install';
import { ensurePageDirectory, resolvePageDirectory } from './page-directory';

export class ProjectSourceService {
  constructor(private readonly templatePath: string) {}

  async prepareNewProject(path: string, input: { name: string; code: string }): Promise<void> {
    await copyTemplate(this.templatePath, path);
    await mkdir(join(path, '.origamix', 'revisions'), { recursive: true });
    const readme = await readFile(join(path, 'README.md'), 'utf8');
    await writeFileAtomically(
      join(path, 'README.md'),
      readme.replace(/^# .*$/m, () => `# ${input.name}\n\n项目标识：\`${input.code}\``),
    );
    const packageJson = JSON.parse(await readFile(join(path, 'package.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    await writeFileAtomically(
      join(path, 'package.json'),
      `${JSON.stringify({ ...packageJson, name: input.code }, null, 2)}\n`,
    );
    await writeFileAtomically(
      join(path, 'index.html'),
      (await readFile(join(path, 'index.html'), 'utf8')).replace(
        '<title>template</title>',
        `<title>${input.name}</title>`,
      ),
    );
  }

  async createPageEntry(
    projectPath: string,
    pageDirectory: string,
    slug: string,
    stack: ProjectStack,
    runtime: 'origamix' | 'external',
  ): Promise<void> {
    await writeFileAtomically(
      join(await resolvePageDirectory(projectPath, pageDirectory, slug), 'index.tsx'),
      pageComponentSource(slug, stack, runtime === 'origamix' ? pageDirectory : undefined),
    );
  }

  async checkPageDirectory(
    projectPath: string,
    pageDirectory: string,
    slug: string,
    stack: ProjectStack,
    runtime: 'origamix' | 'external',
    resume: boolean,
    pageId: string,
  ): Promise<void> {
    const directory = await resolvePageDirectory(projectPath, pageDirectory, slug);
    const destination = await metadataPath(projectPath, 'page-trash', pageId);
    const archived = await lstat(destination).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    const entries = await readdir(directory, { withFileTypes: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (resume && archived?.isDirectory() && error.code === 'ENOENT') return undefined;
        throw error;
      },
    );
    if (!entries) return;
    if (archived) throw conflict('页面源码归档目录已存在，请先核对项目备份');
    const extra = entries.filter(
      (entry) => !entry.isFile() || !['index.tsx', 'schema.json'].includes(entry.name),
    );
    if (extra.length)
      throw conflict(
        `页面目录有 ${extra.length} 项自定义内容（${extra
          .slice(0, 3)
          .map((entry) => entry.name)
          .join('、')}），请先移出目录`,
      );
    if (
      entries.some((entry) => entry.name === 'index.tsx') &&
      (await readFile(join(directory, 'index.tsx'), 'utf8')).replaceAll('\r\n', '\n') !==
        pageComponentSource(slug, stack, runtime === 'origamix' ? pageDirectory : undefined)
    )
      throw conflict('页面入口 index.tsx 已修改，请先备份并移出自定义源码');
  }

  async removePageDirectory(
    projectPath: string,
    pageDirectory: string,
    slug: string,
    pageId: string,
  ): Promise<void> {
    const directory = await resolvePageDirectory(projectPath, pageDirectory, slug);
    // Move as a unit so even files added after inspection survive deletion.
    const trash = await metadataPath(projectPath, 'page-trash');
    await mkdir(trash, { recursive: true });
    const destination = await metadataPath(projectPath, 'page-trash', pageId);
    try {
      await rename(directory, destination);
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
      // A pending receipt may already have moved this directory before interruption.
      await readdir(destination);
    }
  }
}

export const withMaterialFiles = async (
  root: string,
  item: MaterialPackage,
  commit: () => Promise<void>,
) => {
  const dir = await ensurePageDirectory(root, 'components/origamix');
  const created = new Map<string, string>();
  try {
    for (const file of materialFiles(item)) {
      const path = join(dir, basename(file.path));
      try {
        await createFileAtomically(path, file.text);
        created.set(path, file.text);
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
        if (!(await lstat(path)).isFile() || (await readFile(path, 'utf8')) !== file.text)
          throw conflict('物料文件已存在且内容不同');
      }
    }
    await commit();
  } catch (error) {
    for (const [path, content] of created) {
      if (
        (await lstat(path).catch(() => null))?.isFile() &&
        (await readFile(path, 'utf8').catch(() => null)) === content
      )
        await unlink(path).catch(() => undefined);
    }
    throw error;
  }
};
