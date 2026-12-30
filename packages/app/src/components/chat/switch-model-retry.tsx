import { errorMessage } from '@/lib/error-message';
import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@origamix/ui';

import { toast } from '@/lib/workbench-toast';

type Props = {
  disabled: boolean;
  onContinue: () => void | Promise<void>;
  progress?: string;
};

export const SwitchModelRetry = ({ disabled, onContinue, progress }: Props) =>
  disabled ? (
    <Button size='sm' variant='outline' disabled>
      <ArrowRightLeft size={14} />
      切换模型并继续
    </Button>
  ) : (
    <ReadyModelRetry onContinue={onContinue} progress={progress} />
  );

const ReadyModelRetry = ({ onContinue, progress }: Omit<Props, 'disabled'>) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size='sm' variant='outline' onClick={() => setOpen(true)}>
        <ArrowRightLeft size={14} />
        切换模型并继续
      </Button>
      {open && (
        <ModelChoice progress={progress} close={() => setOpen(false)} onContinue={onContinue} />
      )}
    </>
  );
};

const ModelChoice = ({
  close,
  onContinue,
  progress,
}: Omit<Props, 'disabled'> & { close: () => void }) => {
  const { useModelStatus } = useWorkbench();
  const { getModelSettings, saveModelSettings } = useBackendServices();
  const [config, setConfig] = useState<Awaited<ReturnType<typeof getModelSettings>>>();
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const continuing = useRef(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    getModelSettings()
      .then((result) => {
        if (active) setConfig(result);
      })
      .catch(() => {
        if (active) setError('无法读取模型设置，请关闭后重试。');
      });
    return () => {
      active = false;
    };
  }, [getModelSettings]);
  const options =
    config?.providers
      .filter((p) => p.hasApiKey)
      .flatMap((p) =>
        p.models
          .filter(
            (m) =>
              !m.pending &&
              (m.dedicatedKey ||
                (p.id === config.settings.provider &&
                  m.id === config.settings.model &&
                  config.settings.hasApiKey)),
          )
          .map((m) => ({
            provider: p.id,
            model: m.id,
            id: p.id + '/' + m.id,
            label: p.name + ' / ' + m.name,
          })),
      ) ?? [];
  const current = options.find(
    (o) => o.provider === config?.settings.provider && o.model === config?.settings.model,
  );
  const alternatives = options.filter((o) => o !== current);
  const choice = alternatives.find((o) => o.id === selected);
  const confirm = async () => {
    if (!choice || continuing.current) return;
    continuing.current = true;
    setSaving(true);
    setError('');
    try {
      await saveModelSettings({ provider: choice.provider, model: choice.model });
    } catch (reason) {
      continuing.current = false;
      setSaving(false);
      setError(errorMessage(reason, '切换失败，请重试。'));
      return;
    }
    useModelStatus.getState().setHasModelApiKey(true);
    // A settings write may outlive its originating conversation.
    if (!mounted.current) return;
    close();
    try {
      await onContinue();
    } catch (reason) {
      toast.add({
        type: 'error',
        title: errorMessage(reason, '模型已切换，任务未能继续，请核对运行状态。'),
      });
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(value) => {
        if (!value && !saving) close();
      }}
    >
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>切换模型并继续</DialogTitle>
          <DialogDescription>
            {progress}确认后会将所选模型设为当前工作台的默认模型，并用它继续任务。请求可能产生费用。
          </DialogDescription>
        </DialogHeader>
        {config ? (
          <div className='min-w-0 space-y-3'>
            <p className='text-sm text-muted-foreground'>当前模型 {current?.label ?? '未配置'}</p>
            {alternatives.length ? (
              <Select
                value={selected || null}
                disabled={saving}
                onValueChange={(value) => {
                  setSelected(value ?? '');
                  setError('');
                }}
              >
                <SelectTrigger aria-label='选择其他已配置的模型' className='w-full'>
                  <SelectValue>{choice?.label ?? '选择其他已配置的模型'}</SelectValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  {alternatives.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <p className='text-sm'>没有其他可用模型，请前往「设置 → 模型」配置模型密钥。</p>
            )}
          </div>
        ) : (
          !error && (
            <p role='status' className='text-sm text-muted-foreground'>
              正在读取模型…
            </p>
          )
        )}
        {error && (
          <p role='alert' className='text-sm text-destructive'>
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant='outline' disabled={saving} onClick={close}>
            取消
          </Button>
          <Button disabled={!choice || saving} onClick={() => void confirm()}>
            {saving ? '正在切换…' : '确认切换并继续'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
