import { useEffect, useState } from 'react';
import { Button } from '@origamix/ui';
import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import type { Context, Tab } from './workspace';

type Link = { projectId: string; name: string; revision: number; count: number };

// Resolve only the visible projects through their own read boundary. Never infer access from the source.
export const ApplicationLinks = ({ context, tab }: { context: Context; tab: Tab }) => {
  const { project, service } = context;
  const { useWorkspaceStore } = useWorkbench();
  const projects = useWorkspaceStore((s) => s.projects);
  const { apiLibrary } = useBackendServices();
  const [result, setResult] = useState<{ links: Link[]; incomplete: boolean }>();
  useEffect(() => {
    let active = true;
    const load = async () => {
      const links: Link[] = [];
      let incomplete = false;
      const keys = service.operations
        .filter(
          (op) =>
            tab.kind === 'settings' ||
            (tab.kind === 'model' && op.modelIds.includes(tab.key)) ||
            op.operationKey === tab.key,
        )
        .map((op) => op.operationKey);
      for (const app of projects) {
        if (!active) return;
        if (app.runtime === 'external') continue;
        if (app.manifestMissing) {
          incomplete = true;
          continue;
        }
        try {
          const snapshot = await apiLibrary.installed(app.id);
          for (const item of snapshot?.services ?? []) {
            if (
              item.source?.apiProjectId !== project.apiProjectId ||
              item.source.serviceId !== service.serviceId
            )
              continue;
            const count = item.operations.filter((op) => keys.includes(op.operationKey)).length;
            if (count)
              links.push({
                projectId: app.id,
                name: app.name,
                revision: item.source.revision,
                count,
              });
          }
        } catch {
          incomplete = true;
        }
      }
      if (active) setResult({ links, incomplete });
    };
    void load();
    return () => {
      active = false;
    };
  }, [apiLibrary, project.apiProjectId, projects, service, tab.key, tab.kind]);
  if (!result) return <p>正在读取可见应用…</p>;
  return (
    <div className='space-y-2'>
      <h4 className='font-medium'>当前关联的应用副本</h4>
      {result.links.map((item, i) => (
        <div key={i} className='flex flex-wrap items-center gap-2'>
          <span>
            {item.name} · 来源 r{item.revision} · {item.count} 个操作
          </span>
          <Button
            size='sm'
            variant='outline'
            onClick={() => context.showApplication(item.projectId)}
          >
            查看副本
          </Button>
        </div>
      ))}
      <p className='text-xs text-muted-foreground'>
        在副本中选择「检查引用」查看页面节点和历史版本。未打开的离线项目和已解绑副本不在来源查询范围内。
      </p>
      {!result.links.length && <p>未找到可见的关联副本</p>}
      {result.incomplete && <p>部分应用不可读取，结果可能不完整。</p>}
    </div>
  );
};
