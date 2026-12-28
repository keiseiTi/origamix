import { projectFile, materialFileName, materialLock } from '../../materials/install';
import { resolvePageDirectory } from './page-directory';
import { MaterialImportSchema, isMaterialPackage } from '@origamix/shared';
import { Check } from '@sinclair/typebox/value';
import { isDeepStrictEqual } from 'node:util';
import { createProjectManifest, type ProjectManifestInput } from '../shared/project-manifest';
import { createFileAtomically, writeFileAtomically } from '../../infrastructure/atomic-file';
import { readFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  TEMPLATE_PROJECT_ID,
  isProjectManifest,
  type ProjectManifest,
  type ProjectPageManifest,
  resolveProjectStack,
  validateResolvedProjectStack,
} from '@origamix/shared';

import { conflict, invalid, notFound, ProjectManifestMissingError } from '../../errors';

export class ProjectManifestStore {
  private serialize(manifest: ProjectManifest): string {
    const source = JSON.stringify(manifest, null, 2) + '\n';
    this.parseManifest(source);
    return JSON.stringify(projectFile(manifest), null, 2) + '\n';
  }

  async writeManifest(
    projectPath: string,
    manifest: ProjectManifest,
    expectedSource: string,
  ): Promise<void> {
    const path = join(projectPath, 'origamix.project.json');
    const next = this.serialize(manifest);
    await writeFileAtomically(path, next, async () => {
      await this.loadSource(projectPath, next);
      if ((await this.readSource(projectPath)) !== expectedSource)
        throw conflict('项目文件已被修改，请重新读取后保存');
    });
  }

  async initializeManifest(projectPath: string, input: ProjectManifestInput): Promise<void> {
    const source = this.serialize(createProjectManifest(input));
    try {
      await createFileAtomically(join(projectPath, 'origamix.project.json'), source);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'EEXIST')
        throw conflict('项目已经初始化，请重新打开');
      throw error;
    }
  }

  async replaceTemplateManifest(projectPath: string, input: ProjectManifestInput): Promise<void> {
    const source = await this.readSource(projectPath);
    if ((await this.loadSource(projectPath, source)).projectId !== TEMPLATE_PROJECT_ID)
      throw invalid('基础模板项目标识无效');
    await this.writeManifest(projectPath, createProjectManifest(input), source);
  }

  async readSource(projectPath: string): Promise<string> {
    try {
      return await readFile(join(projectPath, 'origamix.project.json'), 'utf8');
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
        throw new ProjectManifestMissingError();
      throw error;
    }
  }

  async readManifest(projectPath: string): Promise<ProjectManifest> {
    return this.loadSource(projectPath, await this.readSource(projectPath));
  }

  async loadSource(projectPath: string, source: string): Promise<ProjectManifest> {
    let data;
    try {
      data = JSON.parse(source);
    } catch {
      throw invalid('项目清单不是有效的 JSON');
    }
    if (!data || typeof data !== 'object' || data.installedMaterials !== undefined)
      throw invalid('项目清单字段无效');
    if (data.materialLocks === undefined) return this.parseManifest(source);
    const { materialLocks, ...project } = data;
    if (!Array.isArray(materialLocks) || materialLocks.length > 100)
      throw invalid('项目物料清单无效');
    const dir = await resolvePageDirectory(projectPath, 'components/origamix');
    const installedMaterials = [];
    for (const lock of materialLocks) {
      if (!lock || !Check(MaterialImportSchema, { name: lock.name, version: lock.version }))
        throw invalid('物料标识无效');
      const name = materialFileName(lock) + '.json';
      const file = join(dir, name);
      const entry = await lstat(file).catch(() => undefined);
      if (!entry?.isFile() || entry.size > 4 * 1024 * 1024)
        throw invalid('项目物料文件缺失或无效：' + name);
      let item: unknown;
      try {
        item = JSON.parse(await readFile(file, 'utf8'));
      } catch {
        throw invalid('物料内容无效：' + name);
      }
      if (!isMaterialPackage(item) || !isDeepStrictEqual(materialLock(item), lock))
        throw conflict('物料版本或摘要不匹配：' + name);
      installedMaterials.push(item);
    }
    return this.parseManifest(JSON.stringify({ ...project, installedMaterials }));
  }

  parseManifest(source: string): ProjectManifest {
    let manifest: unknown;
    try {
      manifest = JSON.parse(source);
    } catch {
      throw invalid('项目清单不是有效的 JSON');
    }
    if (!isProjectManifest(manifest)) throw invalid('项目清单字段无效或不受支持');
    this.resolveStack(manifest);
    const ids = new Set<string>();
    const slugs = new Set<string>();
    for (const page of manifest.pages) {
      if (ids.has(page.pageId) || slugs.has(page.slug))
        throw invalid('项目页面清单存在无效或重复的页面');
      ids.add(page.pageId);
      slugs.add(page.slug);
    }
    return manifest;
  }

  async requireEditable(projectPath: string): Promise<ProjectManifest> {
    const source = await this.readSource(projectPath);
    const manifest = await this.loadSource(projectPath, source);
    try {
      validateResolvedProjectStack(resolveProjectStack(manifest));
    } catch (reason) {
      throw invalid(reason instanceof Error ? reason.message : '项目契约不兼容');
    }
    return manifest;
  }

  private resolveStack(descriptor: unknown) {
    try {
      return resolveProjectStack(descriptor);
    } catch (reason) {
      throw invalid(reason instanceof Error ? reason.message : '项目技术栈配置无效');
    }
  }

  async readStack(projectPath: string) {
    return this.resolveStack(await this.requireEditable(projectPath));
  }

  async readPages(projectPath: string): Promise<ProjectPageManifest[]> {
    return (await this.readManifest(projectPath)).pages;
  }

  async addPage(
    projectPath: string,
    page: ProjectPageManifest,
    expectedSource?: string,
  ): Promise<void> {
    const source = await this.readSource(projectPath);
    if (expectedSource !== undefined && source !== expectedSource)
      throw conflict('项目配置已变化，请重新读取后确认');
    const manifest = await this.loadSource(projectPath, source);
    await this.writeManifest(
      projectPath,
      {
        ...manifest,
        pages: [...manifest.pages, page],
      },
      source,
    );
  }

  async renameProject(projectPath: string, name: string): Promise<void> {
    const source = await this.readSource(projectPath);
    const manifest = await this.loadSource(projectPath, source);
    await this.writeManifest(projectPath, { ...manifest, name }, source);
  }

  async renamePage(projectPath: string, pageId: string, name: string): Promise<void> {
    const source = await this.readSource(projectPath);
    const manifest = await this.loadSource(projectPath, source);
    const pages = manifest.pages.map((item) => (item.pageId === pageId ? { ...item, name } : item));
    if (!pages.some((item) => item.pageId === pageId)) throw notFound('页面注册信息不存在');
    await this.writeManifest(projectPath, { ...manifest, pages }, source);
  }

  async removePage(projectPath: string, pageId: string): Promise<void> {
    const source = await this.readSource(projectPath);
    const manifest = await this.loadSource(projectPath, source);
    const pages = manifest.pages.filter((item) => item.pageId !== pageId);
    if (pages.length === manifest.pages.length) throw notFound('页面注册信息不存在');
    await this.writeManifest(projectPath, { ...manifest, pages }, source);
  }
}
