import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Ellipsis, Plus, Box } from 'lucide-react';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@origamix/ui';
import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import { toast } from '@/lib/workbench-toast';
import { errorMessage } from '@/lib/error-message';
import type { ModelSettingsInput } from '@origamix/shared';
import { ModelForm, type Entry } from './model-form';

export const ModelSettingsPanel = ({ hidden }: { hidden: boolean }) => {
  const { useModelStatus } = useWorkbench();
  const { getModelSettings, saveModelSettings, testModelSettings } = useBackendServices();
  const [data, setData] = useState<Awaited<ReturnType<typeof getModelSettings>>>();
  const [busy, setBusy] = useState('');
  const [editor, setEditor] = useState<Entry | 'new'>();
  const panel = useRef<HTMLElement>(null);
  const previousEditor = useRef(editor);
  useLayoutEffect(() => {
    if (previousEditor.current === editor) return;
    previousEditor.current = editor;
    if (hidden) return;
    panel.current?.scrollIntoView({ block: 'start' });
    panel.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [editor, hidden]);
  const [remove, setRemove] = useState<Entry>();
  const [errors, setErrors] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const setKey = useModelStatus((s) => s.setHasModelApiKey);
  useEffect(() => {
    let live = true;
    getModelSettings()
      .then((result) => {
        if (live && result?.settings) {
          setData(result);
          setKey(result.settings.hasApiKey);
          setFailed(false);
        }
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [getModelSettings, setKey, reload]);
  const rows =
    data?.providers.flatMap((p) =>
      p.models.flatMap((m) => {
        const active =
          data.settings.hasApiKey &&
          p.id === data.settings.provider &&
          m.id === data.settings.model;
        return m.dedicatedKey || active ? [{ p, m, active }] : [];
      }),
    ) ?? [];
  const run = async (input: ModelSettingsInput, action: 'test' | 'save' | 'use' | 'remove') => {
    const id = input.provider + '/' + input.model;
    setBusy(action + id);
    try {
      if (action === 'test') await testModelSettings(input);
      else {
        await saveModelSettings(input);
        setEditor(undefined);
        setRemove(undefined);
        try {
          const result = await getModelSettings();
          setData(result);
          setKey(result.settings.hasApiKey);
        } catch {
          setFailed(true);
          return;
        }
      }
      setErrors((old) => old.filter((x) => x !== id));
      toast.add({
        type: 'success',
        title: {
          test: '连接成功',
          save: '模型配置已保存',
          use: '已切换模型，新任务将使用它',
          remove: '已移除模型',
        }[action],
      });
    } catch (e) {
      if (action === 'test') setErrors((old) => [...old, id]);
      toast.add({ type: 'error', title: errorMessage(e, '操作失败，请重试。') });
    } finally {
      setBusy('');
    }
  };
  return (
    <section ref={panel} hidden={hidden} className='scroll-mt-6'>
      {editor && data ? (
        <ModelForm
          providers={data.providers}
          entry={editor === 'new' ? undefined : editor}
          first={!data.settings.hasApiKey}
          saving={!!busy}
          close={() => setEditor(undefined)}
          save={(input) => run(input, 'save')}
        />
      ) : (
        <>
          <div className='mb-5 flex items-start justify-between gap-3'>
            <div>
              <h2 className='text-base font-semibold'>模型设置</h2>
              <p className='mt-1 text-xs text-muted-foreground'>
                同一时间仅使用一个模型，切换只影响新任务。
              </p>
            </div>
            <Button size='sm' disabled={!data || !!busy || failed} onClick={() => setEditor('new')}>
              <Plus size={15} />
              添加模型
            </Button>
          </div>
          {data?.unavailable && (
            <p role='alert' className='mb-3 text-sm text-destructive'>
              之前的模型已不可用，原密钥已保留。请重新选择支持推理的模型。
            </p>
          )}
          {failed ? (
            <Button variant='outline' onClick={() => setReload((x) => x + 1)}>
              加载失败，重新读取
            </Button>
          ) : !data ? (
            <p role='status'>正在加载…</p>
          ) : !rows.length ? (
            <div className='flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-12 text-sm'>
              <Box className='text-muted-foreground' />
              尚未添加模型
              <p className='text-xs text-muted-foreground'>
                添加支持推理的模型并配置 API Key 后，即可使用 Agent。
              </p>
            </div>
          ) : (
            <>
              <h3 className='mb-2 text-sm font-medium'>已配置的模型（{rows.length}）</h3>
              <div className='divide-y rounded-xl border'>
                {rows.map(({ p, m, active }) => {
                  const input = { provider: p.id, model: m.id };
                  const id = p.id + '/' + m.id;
                  return (
                    <div
                      key={id}
                      className='flex items-center justify-between gap-2 px-3 py-3 sm:px-4'
                    >
                      <div className='min-w-0'>
                        <div className='break-all text-sm font-medium'>{m.name}</div>
                        <div className='mt-1 break-all text-xs text-muted-foreground'>
                          {p.name}
                          {m.custom ? ' · ' + m.id : ''}
                        </div>
                        {errors.includes(id) && (
                          <span className='text-xs text-destructive'>连接异常，请检查配置</span>
                        )}
                      </div>
                      <div className='flex shrink-0 items-center gap-2'>
                        {active ? (
                          <Badge
                            variant='secondary'
                            className='bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          >
                            <Check size={13} />
                            使用中
                          </Badge>
                        ) : m.pending ? (
                          <Button
                            size='sm'
                            variant='outline'
                            disabled={!!busy}
                            onClick={() => setEditor({ p, m, active })}
                          >
                            待验证
                          </Button>
                        ) : (
                          <Button
                            variant='outline'
                            size='sm'
                            disabled={!!busy}
                            onClick={() => run({ ...input, activate: true }, 'use')}
                          >
                            {busy === 'use' + id ? '切换中…' : '使用'}
                          </Button>
                        )}
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                aria-label={m.name + ' 更多操作'}
                                size='icon-sm'
                                variant='ghost'
                                disabled={!!busy}
                              />
                            }
                          >
                            <Ellipsis size={16} />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align='end'>
                            <DropdownMenuItem onClick={() => setEditor({ p, m, active })}>
                              编辑配置
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => run(input, 'test')}>
                              测试连接
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className='text-destructive'
                              onClick={() => setRemove({ p, m, active })}
                            >
                              {m.dedicatedKey ? '删除模型' : '停用模型'}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className='mt-3 text-xs text-muted-foreground'>
                测试连接会发送一次简短请求，可能消耗额度。
              </p>
            </>
          )}
          {remove && (
            <Dialog
              open
              onOpenChange={(open) => {
                if (!open && !busy) setRemove(undefined);
              }}
            >
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>
                    {remove.active ? '停用' : '删除'} {remove.m.name}？
                  </DialogTitle>
                  <DialogDescription>
                    {remove.active ? '停用后需要选择其他模型才能继续使用 Agent。' : ''}
                    {remove.m.dedicatedKey ? '将删除此模型的配置和独立密钥。' : '共享密钥将保留。'}
                    其他模型不受影响。
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <Button variant='outline' disabled={!!busy} onClick={() => setRemove(undefined)}>
                    取消
                  </Button>
                  <Button
                    disabled={!!busy}
                    onClick={() =>
                      run(
                        {
                          provider: remove.p.id,
                          model: remove.m.id,
                          remove: true,
                          confirmStop: remove.active,
                        },
                        'remove',
                      )
                    }
                  >
                    {remove.active ? '确认停用' : '确认删除'}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </>
      )}
    </section>
  );
};
