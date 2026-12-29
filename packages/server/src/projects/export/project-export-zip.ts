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
  return { files, pkg };
};

export const buildProjectZip = async (snapshot: ProjectExportSnapshot, template: Buffer) => {
  if (sha256(template) !== snapshot.template.sha256) throw new Error('模板 ZIP 校验失败');
  const { files, pkg } = await templateFiles(template, snapshot.code);
  for (const name of ['@origamix/runtime', '@origamix/materials', '@origamix/shared']) {
    if (
      typeof pkg.dependencies?.[name] !== 'string' ||
      pkg.dependencies[name] !== snapshot.template.version ||
      !/^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(pkg.dependencies[name])
    )
      throw new Error('package.json 缺少固定发布版本：' + name);
  }
  const paths = new Set([...files.keys()].map((p) => p.toLowerCase()));
  const add = (path: string, bytes: Uint8Array) => {
    if (paths.has(path.toLowerCase())) throw new Error('导出路径冲突：' + path);
    paths.add(path.toLowerCase());
    files.set(path, bytes);
  };
  for (const file of snapshot.files) {
    validatePath(file.path);
    const bytes = Buffer.from(file.text);
    if (sha256(bytes) !== file.sha256) throw new Error(`导出文件校验失败：${file.path}`);
    add(file.path, bytes);
  }
  const environments = snapshot.delivery.environments;
  add(
    '.env.example',
    Buffer.from(
      '# VITE_ORIGAMIX_API_ENV: ' +
        environments.join(', ') +
        '\nVITE_ORIGAMIX_API_ENV=' +
        (environments.length === 1 ? environments[0] : '') +
        '\n',
    ),
  );
  const record = {
    version: 1,
    projectId: snapshot.projectId,
    template: snapshot.template,
    ...snapshot.delivery,
    dependencies: pkg.dependencies,
    devDependencies: pkg.devDependencies,
    files: Object.fromEntries(Array.from(files, ([path, bytes]) => [path, sha256(bytes)])),
  };
  add('origamix.delivery.json', Buffer.from(JSON.stringify(record, null, 2) + '\n'));
  return new Promise<Buffer>((resolve, reject) => {
    zip(Object.fromEntries(files), (error, bytes) => {
      if (error) reject(error);
      else resolve(Buffer.from(bytes));
    });
  });
};
