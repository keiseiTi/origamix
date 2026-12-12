import { createHash } from 'node:crypto';
import { unzip, zip } from 'fflate';
import type { ProjectExportSnapshot } from '@origamix/shared';

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

const manifestFile = 'origamix.project.json';
const validatePath = (path: string) => {
  const parts = path.split('/');
  if (parts.some((part) => !/^[A-Za-z0-9._-]+$/.test(part) || part === '.' || part === '..'))
    throw new Error(`项目文件路径无效：${path}`);
};

const templateFiles = async (bytes: Buffer, code: string) => {
  const archive = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(bytes, (error, entries) => (error ? reject(error) : resolve(entries)));
  });
  const entries = Object.entries(archive);
  const files = new Map<string, Uint8Array>();
  for (const [path, contents] of entries) {
    if (path.endsWith('/') || path === manifestFile) continue;
    validatePath(path);
    files.set(path, contents);
  }
  const manifest = files.get('package.json');
  if (!manifest || !files.has('index.html')) throw new Error('模板缺少项目入口');
  const pkg = JSON.parse(Buffer.from(manifest).toString('utf8'));
  files.set('package.json', Buffer.from(`${JSON.stringify({ ...pkg, name: code }, null, 2)}\n`));
  return files;
};

export const buildProjectZip = async (snapshot: ProjectExportSnapshot, template: Buffer) => {
  if (sha256(template) !== snapshot.template.sha256) throw new Error('模板 ZIP 校验失败');
  const files = await templateFiles(template, snapshot.code);
  for (const file of snapshot.files) {
    validatePath(file.path);
    if (files.has(file.path)) throw new Error(`导出路径冲突：${file.path}`);
    const bytes = Buffer.from(file.text);
    if (sha256(bytes) !== file.sha256) throw new Error(`导出文件校验失败：${file.path}`);
    files.set(file.path, bytes);
  }
  return new Promise<Buffer>((resolve, reject) => {
    zip(Object.fromEntries(files), (error, bytes) => {
      if (error) reject(error);
      else resolve(Buffer.from(bytes));
    });
  });
};
