import ts from 'typescript';
import { compile } from 'tailwindcss';

import { isMaterialPackage } from '@origamix/shared';
import { readFile } from 'node:fs/promises';
const loadTheme = () => readFile(new URL(import.meta.resolve('tailwindcss/theme.css')), 'utf8');
export const buildComponent = async (raw: string, readTheme = loadTheme) => {
  const { tsx, manifest } = JSON.parse(raw);
  if (typeof tsx !== 'string' || tsx.length > 32000 || !manifest)
    throw Error('缺少 TSX 或 manifest');
  const file = ts.createSourceFile(
    'component.tsx',
    tsx,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  const inspect = (node: ts.Node) => {
    if (
      (ts.isImportDeclaration(node) &&
        (!ts.isStringLiteral(node.moduleSpecifier) ||
          !['react', 'react-dom', 'dayjs'].includes(node.moduleSpecifier.text))) ||
      ts.isExportDeclaration(node) ||
      ts.isExportAssignment(node) ||
      ts.isImportEqualsDeclaration(node) ||
      node.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node) &&
        ['require', 'exports', 'module', 'createRoot', 'hydrateRoot'].includes(node.text)) ||
      (ts.canHaveModifiers(node) &&
        ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
    )
      throw Error('仅允许 react、react-dom 和 dayjs 依赖，无需导出 Component');
    ts.forEachChild(node, inspect);
  };
  inspect(file);
  const component = file.statements
    .filter(ts.isFunctionDeclaration)
    .find((s) => s.name?.text === 'Component' && s.body);
  if (!component) throw Error('须声明 function Component(props)');
  if (
    component.parameters.length > 1 ||
    component.parameters.some((p) => !p.type && !p.initializer)
  )
    throw Error('请为 Component 的 props 显式声明类型，无参数时使用 Component()');
  const output = ts.transpileModule(tsx, {
    fileName: 'component.tsx',
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      jsxFactory: 'Runtime.React.createElement',
      jsxFragmentFactory: 'Runtime.React.Fragment',
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      moduleDetection: ts.ModuleDetectionKind.Legacy,
    },
  });
  if (output.diagnostics?.length)
    throw Error(ts.flattenDiagnosticMessageText(output.diagnostics[0].messageText, ' '));
  const theme = await readTheme();
  const compiler = await compile(theme + '\n@tailwind utilities;');
  const classes = tsx.match(/[a-zA-Z0-9:_./%-]+/g) ?? [];
  const css = compiler.build([...new Set(classes)]);
  const source = `(function(g,f){if(typeof module==='object')module.exports=f();else g.OrigamixMaterial=f()})(globalThis,function(){
return {register(Runtime){
 const deps={'react':Runtime.React,'react-dom':Runtime.ReactDOM,'dayjs':Runtime.dayjs};
 return (function(require,exports){
 ${output.outputText}
 return Component;
 })(name=>{if(!Object.hasOwn(deps,name))throw Error('未声明依赖');return deps[name]}, {});
}};
});`;
  const item = {
    ...manifest,
    tsx,
    adapter: 'react',
    origin: manifest.origin ?? 'project',
    kind: 'umd',
    settings: JSON.stringify(manifest.settings ?? {}),
    css,
    source,
  };
  if (!isMaterialPackage(item)) throw Error('请检查 manifest 字段、版本号、settings 和产物大小');
  return { tsx: tsx as string, item };
};
