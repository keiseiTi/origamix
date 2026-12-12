import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { publicPackage, publicPackageNames, workspaceRoot } from './public-packages.ts';

const read = (path: string): string => readFileSync(resolve(workspaceRoot, path), 'utf8');
const problems: string[] = [];
const entries = new Map<string, string>();
const published = new Set<string>();
const docs = [
  'README.md',
  'site/README.md',
  'packages/editor/PLUGINS.md',
  'packages/materials/README.public.md',
];
type Entry = { types: string; import: string };
for (const name of publicPackageNames) {
  const { manifest, source } = await publicPackage(name);
  const exports: Record<string, Entry> = manifest.publishConfig?.exports ?? manifest.exports;
  for (const [key, entry] of Object.entries(exports)) {
    const specifier = manifest.name + key.slice(1);
    published.add(specifier);
    entries.set(specifier, join(source, entry.types));
    if (!existsSync(join(source, entry.import)) || !existsSync(join(source, entry.types)))
      throw new Error(specifier + ' 缺少产物，请先运行 pnpm build:libs');
  }
}
for (const root of ['apps', 'packages']) {
  for (const name of readdirSync(join(workspaceRoot, root))) {
    const dir = root + '/' + name;
    if (!existsSync(resolve(workspaceRoot, dir, 'package.json'))) continue;
    docs.push(dir + '/README.md');
    const manifest = JSON.parse(read(dir + '/package.json'));
    for (const [key, entry] of Object.entries<string | Entry>(manifest.exports ?? {})) {
      const path = typeof entry === 'string' ? entry : entry.types;
      const specifier = manifest.name + key.slice(1);
      if (path && !published.has(specifier))
        entries.set(specifier, resolve(workspaceRoot, dir, path));
    }
  }
}
const site = 'site/docs/';
const routes = new Set<string>();
for (const file of readdirSync(join(workspaceRoot, site), { recursive: true, encoding: 'utf8' })) {
  if (!file.endsWith('.md')) continue;
  const path = file.replaceAll('\\', '/');
  docs.push(site + path);
  routes.add('/' + path.slice(0, -3));
}
const headingIds = new Map<string, Set<string>>();
const checkHeading = (file: string, link: string, target: string) => {
  const anchor = link.split('#')[1];
  if (!anchor || !target.endsWith('.md')) return;
  let ids = headingIds.get(target);
  if (!ids) {
    ids = new Set(
      [...read(target).matchAll(/^#{1,6} +(.+)$/gm)].map((match) =>
        match[1]
          .trim()
          .toLowerCase()
          .replace(/[^\p{L}\p{N} _-]/gu, '')
          .replaceAll(' ', '-'),
      ),
    );
    headingIds.set(target, ids);
  }
  if (!ids.has(decodeURIComponent(anchor))) problems.push(file + ' 未找到标题 ' + link);
};
const checkLink = (file: string, link: string) => {
  if (!link || /^[a-z]+:/i.test(link)) return;
  const target = link.split(/[?#]/)[0];
  if (target.startsWith('/') && file.startsWith(site)) {
    const route = target.replace(/\.html$/, '').replace(/\/$/, '');
    if (!routes.has(route) && !routes.has(route + '/index'))
      problems.push(file + ' 未找到站点页面 ' + link);
    else
      checkHeading(
        file,
        link,
        'site/docs' + (routes.has(route) ? route : route + '/index') + '.md',
      );
  } else {
    const path = target ? resolve(workspaceRoot, dirname(file), target) : file;
    if (!existsSync(resolve(workspaceRoot, path))) problems.push(file + ' 未找到 ' + link);
    else checkHeading(file, link, path);
  }
};
interface Nav {
  link: string;
  items?: Nav[];
}
const links = new Set<string>();
const checkNav = (items: Nav[]) => {
  for (const item of items) {
    checkLink(site + '_nav.json', item.link);
    links.add(item.link);
    if (item.items) checkNav(item.items);
  }
};
checkNav(JSON.parse(read(site + '_nav.json')));
for (const dir of new Set(
  [...routes].map((route) => route.split('/')[1]).filter((name) => name !== 'index'),
)) {
  const meta = site + dir + '/_meta.json';
  const pages: { name: string }[] = JSON.parse(read(meta));
  const listed = pages.map((page) => '/' + dir + '/' + page.name);
  for (const path of listed) checkLink(meta, path);
  for (const route of routes)
    if (route.startsWith('/' + dir + '/') && (!listed.includes(route) || !links.has(route)))
      problems.push(route + ' 未收录到导航或侧栏');
}

// Resolve re-exports and type-only exports through TypeScript without running any package code.
const program = ts.createProgram(
  [...entries.values()].filter((path) => /\.tsx?$/.test(path)),
  {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    skipLibCheck: true,
    noEmit: true,
  },
);
const checker = program.getTypeChecker();
const checkImport = (file: string, source: string, names: string[]) => {
  const path = entries.get(source);
  const publishedDoc =
    file.endsWith('README.public.md') ||
    file === site + 'extend/api.md' ||
    ['shared', 'runtime'].some((name) => file === 'packages/' + name + '/README.md');
  if (!path || (publishedDoc && !published.has(source))) {
    problems.push(file + ' 引用了不可用入口 ' + source);
    return;
  }
  if (!names.length) return;
  const unit = program.getSourceFile(path);
  const symbol = unit && checker.getSymbolAtLocation(unit);
  const exports = new Set(
    symbol ? checker.getExportsOfModule(symbol).map((item) => item.name) : [],
  );
  for (const name of names)
    if (!exports.has(name)) problems.push(file + ' ' + source + ' 未导出 ' + name);
};
for (const file of docs) {
  const text = read(file);
  for (const match of text.matchAll(/^ +link: (\/\S+)/gm)) checkLink(file, match[1]);
  for (const match of text.matchAll(/^```(?:ts|tsx|js|jsx)\s*\n([\s\S]*?)^```/gm)) {
    const snippet = ts.createSourceFile('example.tsx', match[1], ts.ScriptTarget.Latest);
    for (const stmt of snippet.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
      const source = stmt.moduleSpecifier.text;
      if (!source.startsWith('@origamix/')) continue;
      const clause = stmt.importClause;
      const names = clause?.name ? ['default'] : [];
      const bindings = clause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings))
        for (const entry of bindings.elements) names.push((entry.propertyName ?? entry.name).text);
      checkImport(file, source, names);
    }
  }
  for (const match of text.replace(/^```[\s\S]*?^```/gm, '').matchAll(/\]\(([^)]+)\)/g))
    checkLink(file, match[1]);
}
const reference = site + 'extend/api.md';
const covered = new Set<string>();
for (const row of read(reference).matchAll(/^\|\s*`(@origamix\/[^`]+)`\s*\|([^|]+)\|/gm)) {
  covered.add(row[1]);
  const names = [...row[2].matchAll(/`([^`]+)`/g)].map((match) => match[1]);
  if (!names.length) problems.push(row[1] + ' 缺少示例导出');
  checkImport(reference, row[1], names);
}
for (const name of published)
  if (!covered.has(name)) problems.push(reference + ' 缺少发布入口 ' + name);
if (problems.length) throw new Error(problems.join('\n'));
console.log('文档检查通过，共 ' + docs.length + ' 个文档，' + published.size + ' 个发布入口。');
