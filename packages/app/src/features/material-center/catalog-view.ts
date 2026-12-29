import {
  materialKey,
  type MaterialList,
  type MaterialPackage,
  type MaterialSummary,
} from '@origamix/shared';

export const materialSelectClass =
  'rounded-md border border-border bg-background px-3 py-2 text-sm';
export const catalogTabs = ['全部', '我的物料', 'Schema', 'UMD', '项目已安装'] as const;
export type MaterialSource = 'published' | 'builtin' | 'installed';
export type CatalogTab = (typeof catalogTabs)[number];

export const materialErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : '操作失败';

export const visibleMaterials = (
  catalog: MaterialList,
  installed: MaterialPackage[],
  detail: MaterialPackage | undefined,
  tab: CatalogTab,
  query: string,
) => {
  const keyword = query.trim().toLowerCase();
  const installedKeys = new Set(installed.map(materialKey));
  // Published entries are summaries until opened. Built-in and installed entries are complete.
  const row = (summary: MaterialSummary, source: MaterialSource, item?: MaterialPackage) => {
    const key = materialKey(summary);
    return {
      key,
      summary,
      source,
      item: item ?? (detail && materialKey(detail) === key ? detail : undefined),
      isInstalled: installedKeys.has(key),
    };
  };
  const matches = ({ summary, key }: ReturnType<typeof row>) => {
    if (tab === 'Schema' && summary.kind !== 'schema') return false;
    if (tab === 'UMD' && summary.kind !== 'umd') return false;
    return [summary.title, summary.description, key].join(' ').toLowerCase().includes(keyword);
  };
  if (tab === '项目已安装')
    return installed.map((item) => row(item, 'installed', item)).filter(matches);
  const rows = catalog.items.map((item) => row(item, 'published'));
  if (tab !== '我的物料') rows.push(...catalog.builtin.map((item) => row(item, 'builtin', item)));
  return rows.filter(matches);
};
