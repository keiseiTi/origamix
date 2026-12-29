import { isMaterialPackage } from '@origamix/shared';

export const parseMaterialImport = (form: FormData, source: string) => {
  const format = form.get('format');
  const item: unknown =
    format === 'package'
      ? JSON.parse(source)
      : format === 'schema'
        ? {
            kind: 'schema',
            origin: 'upload',
            name: form.get('name'),
            version: form.get('version'),
            title: form.get('title'),
            description: form.get('description'),
            block: {
              id: form.get('name'),
              title: form.get('title'),
              description: form.get('description'),
              parameters: [],
              schema: JSON.parse(source),
            },
          }
        : {
            kind: 'umd',
            adapter: 'react',
            origin: 'upload',
            name: form.get('name'),
            version: form.get('version'),
            title: form.get('title'),
            description: form.get('description'),
            source,
            css: form.get('css'),
            settings: form.get('settings'),
          };
  if (format === 'umd' && !/\bregister\b/.test(source))
    throw Error('缺少 React register 适配入口，不能使用独立 mount');
  if (!isMaterialPackage(item)) throw Error('请检查名称、版本、物料包和 JSON 参数');
  return item;
};
