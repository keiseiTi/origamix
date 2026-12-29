import { errorMessage } from '@/lib/error-message';
import { useEffect, useState } from 'react';
import { materialKey, type MaterialList, type MaterialPackage } from '@origamix/shared';
import { useBackendServices } from '@/services/context';

import { visibleMaterials, type CatalogTab } from './catalog-view';

export const useMaterialCatalog = () => {
  const { materialCenter: api } = useBackendServices();
  const [cursors, setCursors] = useState<string[]>([]);
  const after = cursors.at(-1);
  const [detail, setDetail] = useState<MaterialPackage>();
  const [catalog, setCatalog] = useState<MaterialList>({
    next: null,
    builtin: [],
    items: [],
  });
  const [project, setProject] = useState('');
  const [installed, setInstalled] = useState<MaterialPackage[]>([]);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<CatalogTab>('全部');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (tab === '项目已安装') return;
    let active = true;
    const timer = window.setTimeout(
      () =>
        void api
          .list({
            query,
            after,
            includeBuiltin: !after && (tab === '全部' || tab === 'Schema'),
            kind: tab === 'UMD' ? 'umd' : tab === 'Schema' ? 'schema' : undefined,
          })
          .then((result) => {
            if (active) setCatalog(result);
          })
          .catch((e) => {
            if (active) setError(errorMessage(e, '操作失败'));
          }),
      query ? 180 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      active = false;
    };
  }, [api, revision, after, query, tab]);

  useEffect(() => {
    let active = true;
    if (project)
      api
        .installed(project)
        .then((items) => {
          if (active) setInstalled(items);
        })
        .catch((e) => {
          if (active) setError(errorMessage(e, '操作失败'));
        });
    return () => {
      active = false;
    };
  }, [api, revision, project]);

  const run = async (task: () => Promise<void>, success: string, reload = true) => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await task();
      setNotice(success);
      if (reload) {
        setDetail(undefined);
        setRevision((n) => n + 1);
      }
    } catch (e) {
      setError(errorMessage(e, '操作失败'));
      return false;
    } finally {
      setBusy(false);
    }
    return true;
  };

  const visible = visibleMaterials(catalog, installed, detail, tab, query);
  const pagination = {
    number: cursors.length + 1,
    hasPrevious: Boolean(after),
    hasNext: Boolean(catalog.next),
    previous: () => setCursors(cursors.slice(0, -1)),
    next: () => {
      if (catalog.next) setCursors([...cursors, catalog.next]);
    },
  };

  const selectProject = (id: string) => {
    setProject(id);
    setInstalled([]);
    setNotice('');
    setError('');
  };

  const selectTab = (value: CatalogTab) => {
    setTab(value);
    setCursors([]);
    setDetail(undefined);
  };

  const search = (value: string) => {
    setQuery(value);
    setCursors([]);
  };

  const inspectVersion = (key: string) =>
    void run(
      async () => {
        const selected = await api.get(key);
        if (!selected) throw new Error('此版本已移除，请刷新目录');
        setDetail(selected);
      },
      '',
      false,
    );

  const publish = (item: MaterialPackage) =>
    run(async () => {
      await api.publish(item);
      selectTab('我的物料');
      search(materialKey(item));
    }, '物料已加入中心');

  const install = (item: MaterialPackage) =>
    void run(() => api.install(project, item), '安装完成，已有页面保持原版本');

  const remove = (item: MaterialPackage) =>
    void run(async () => {
      await api.remove(item);
    }, '已从中心删除');

  return {
    publish,
    install,
    remove,
    inspectVersion,
    selectProject,
    selectTab,
    search,
    visible,
    project,
    query,
    tab,
    error,
    notice,
    busy,
    setError,
    pagination,
  };
};
