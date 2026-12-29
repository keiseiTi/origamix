import { errorMessage } from '@/lib/error-message';
import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import { toast } from '@/lib/workbench-toast';

import {
  Badge,
  Button,
  Card,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@origamix/ui';
import { Check, Eye, EyeOff, KeyRound, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ModelProviderOption } from '@origamix/shared';

export const ModelSettingsPanel = ({ hidden }: { hidden: boolean }) => {
  const { useModelStatus } = useWorkbench();
  const { getModelSettings, testModelSettings, saveModelSettings } = useBackendServices();
  const setHasModelApiKey = useModelStatus((state) => state.setHasModelApiKey);
  const [apiKey, setApiKey] = useState('');
  const [providers, setProviders] = useState<
    readonly (ModelProviderOption & { hasApiKey: boolean })[]
  >([]);
  const [providerId, setProviderId] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const provider = providers.find(({ id }) => id === providerId);
  const [testing, setTesting] = useState(false);
  const hasSavedKey = Boolean(provider?.hasApiKey);
  const [showApiKey, setShowApiKey] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    getModelSettings()
      .then(({ settings, providers: available }) => {
        if (!active || !settings || !available) return;
        setProviders(available);
        setProviderId(settings.provider);
        setSelectedModel(settings.model);
        setHasModelApiKey(settings.hasApiKey);
      })
      .catch((reason: unknown) => {
        if (active)
          toast.add({
            title: errorMessage(reason, '无法读取模型设置。'),
            type: 'error',
          });
      })
      .finally(() => active && setIsLoading(false));
    return () => {
      active = false;
    };
  }, [getModelSettings, setHasModelApiKey]);

  const submit = async (test: boolean): Promise<void> => {
    setTesting(test);
    setIsSaving(true);
    setStatus(null);
    try {
      const input = {
        provider: providerId,
        model: selectedModel,
        apiKey: apiKey || undefined,
      };
      if (test) {
        await testModelSettings(input);
        setStatus('连接成功，测试未更改已保存的配置。');
        return;
      }
      const result = await saveModelSettings(input);
      setProviders((current) =>
        current.map((entry) =>
          entry.id === providerId ? { ...entry, hasApiKey: result.hasApiKey } : entry,
        ),
      );
      setHasModelApiKey(result.hasApiKey);
      setApiKey('');
      setStatus('模型设置已安全保存。');
    } catch (reason) {
      toast.add({ title: errorMessage(reason, '保存失败。'), type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const disabled = isLoading || isSaving || !selectedModel || (!apiKey.trim() && !hasSavedKey);
  return (
    <section hidden={hidden}>
      <div className='mb-4 flex items-start justify-between gap-4'>
        <div>
          <h2 className='m-0 text-base font-semibold'>模型设置</h2>
          <p className='mt-1 text-xs text-zinc-500 dark:text-zinc-400'>
            选择供应商和站点，再填写该站点的 API Key。
          </p>
        </div>
        {hasSavedKey && (
          <Badge variant='secondary' className='text-emerald-700 dark:text-emerald-300'>
            <Check size={12} />
            已配置
          </Badge>
        )}
      </div>

      <div className='mb-4 grid gap-3 sm:grid-cols-2'>
        <div className='min-w-0 space-y-1.5'>
          <label htmlFor='model-provider' className='block text-xs font-medium'>
            供应商与站点
          </label>
          <Select
            value={providerId || null}
            disabled={isLoading || isSaving || !providers.length}
            onValueChange={(value) => {
              const next = providers.find(({ id }) => id === value);
              if (!next) return;
              setProviderId(next.id);
              setSelectedModel(next.models[0]?.id ?? '');
              setApiKey('');
              setShowApiKey(false);
              setStatus(null);
            }}
          >
            <SelectTrigger id='model-provider' className='w-full'>
              <SelectValue>
                {provider?.name ?? (isLoading ? '正在加载…' : '请选择供应商')}
              </SelectValue>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              {providers.map(({ id, name }) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className='min-w-0 space-y-1.5'>
          <label htmlFor='model-choice' className='block text-xs font-medium'>
            模型
          </label>
          <Select
            value={selectedModel || null}
            disabled={isLoading || isSaving || !provider?.models.length}
            onValueChange={(value) => {
              setStatus(null);
              setSelectedModel(value ?? '');
            }}
          >
            <SelectTrigger id='model-choice' className='w-full'>
              <SelectValue>
                {provider?.models.find(({ id }) => id === selectedModel)?.name ?? '选择模型'}
              </SelectValue>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              {provider?.models.map(({ id, name }) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <Card className='p-4'>
        <label htmlFor='model-api-key' className='mb-2 block text-xs font-medium'>
          API Key
        </label>
        <div className='flex items-center gap-2'>
          <div className='relative min-w-0 flex-1'>
            <KeyRound
              size={15}
              className='pointer-events-none absolute top-1/2 left-3 z-10 -translate-y-1/2 text-zinc-400'
            />
            <Input
              id='model-api-key'
              type={showApiKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(event) => {
                setApiKey(event.target.value);
                setStatus(null);
              }}
              placeholder={hasSavedKey ? '已保存密钥，输入新值可替换' : '输入所选站点的 API Key'}
              className='w-full pl-9 pr-9'
              disabled={isLoading || isSaving || !provider}
            />
            <Button
              size='icon-sm'
              variant='ghost'
              className='absolute top-1/2 right-1 h-7 min-h-7 w-7 min-w-7 -translate-y-1/2'
              onClick={() => setShowApiKey((value) => !value)}
              aria-label={showApiKey ? '隐藏 API Key' : '显示 API Key'}
            >
              {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
            </Button>
          </div>
          <Button className='gap-1.5' onClick={() => submit(false)} disabled={disabled}>
            <Save size={14} />
            {isSaving && !testing ? '保存中…' : '保存'}
          </Button>
        </div>
        <div className='mt-3 flex flex-wrap items-center gap-2'>
          <Button size='sm' variant='outline' disabled={disabled} onClick={() => submit(true)}>
            {isSaving && testing ? '测试中…' : '测试连接'}
          </Button>
          <span className='text-xs text-muted-foreground'>将发送一次简短请求，可能消耗额度。</span>
        </div>
        {status && (
          <p role='status' className='mt-3 mb-0 text-xs text-emerald-600 dark:text-emerald-400'>
            {status}
          </p>
        )}
      </Card>
    </section>
  );
};
