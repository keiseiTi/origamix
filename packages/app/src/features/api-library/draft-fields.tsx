import { Button, Input, Textarea } from '@origamix/ui';
import { pretty, type Tab } from './workspace';

const readObject = (text: string): Record<string, unknown> | undefined => {
  try {
    const value = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {
    /* The user may be halfway through editing the JSON. */
  }
};
type Props = { tab: Tab; update: (patch: Partial<Tab>) => void };

// Simple fields and the JSON editor always update the same tab draft.
export const DraftFields = ({ tab, update }: Props) => {
  const body = readObject(tab.text);
  if (!body) return null;
  const set = (patch: Record<string, unknown>) => update({ text: pretty({ ...body, ...patch }) });
  if (tab.kind === 'operation')
    return (
      <div className='grid gap-3 sm:grid-cols-2'>
        <label>
          接口名称
          <Input
            value={String(body.summary ?? '')}
            onChange={(e) => set({ summary: e.target.value })}
          />
        </label>
        <label>
          操作 ID
          <Input
            value={String(body.operationId ?? '')}
            onChange={(e) => set({ operationId: e.target.value || undefined })}
          />
        </label>
        <label>
          标签（逗号分隔）
          <Input
            value={Array.isArray(body.tags) ? body.tags.join(',') : ''}
            onChange={(e) => set({ tags: e.target.value.split(/[,，]/).map((v) => v.trim()) })}
          />
        </label>
        <label className='flex items-center gap-2'>
          <input
            type='checkbox'
            checked={body.deprecated === true}
            onChange={(e) => set({ deprecated: e.target.checked })}
          />
          标记为已弃用
        </label>
        <label className='sm:col-span-2'>
          说明
          <Textarea
            value={String(body.description ?? '')}
            onChange={(e) => set({ description: e.target.value })}
          />
        </label>
      </div>
    );
  if (
    tab.kind !== 'settings' ||
    !Array.isArray(body.environments) ||
    !body.environments.every(
      (item) => item && typeof item.name === 'string' && typeof item.baseUrl === 'string',
    )
  )
    return null;
  const environments: { name: string; baseUrl: string }[] = body.environments;
  const editEnvironment = (index: number, key: 'name' | 'baseUrl', value: string) => {
    set({
      environments: environments.map((env, i) => (i === index ? { ...env, [key]: value } : env)),
    });
  };
  return (
    <div className='space-y-2'>
      <label>
        服务名称
        <Input value={String(body.name ?? '')} onChange={(e) => set({ name: e.target.value })} />
      </label>
      {environments.map((env, index) => (
        <div key={index} className='flex flex-wrap gap-2'>
          <Input
            className='w-28'
            aria-label={'环境名称 ' + (index + 1)}
            placeholder='测试'
            value={env.name}
            onChange={(e) => editEnvironment(index, 'name', e.target.value)}
          />
          <Input
            className='min-w-36 flex-1'
            aria-label={'环境地址 ' + (index + 1)}
            placeholder='https://example.test'
            value={env.baseUrl}
            onChange={(e) => editEnvironment(index, 'baseUrl', e.target.value)}
          />
          <Button
            size='sm'
            variant='ghost'
            onClick={() => set({ environments: environments.filter((_, i) => i !== index) })}
          >
            移除环境
          </Button>
        </div>
      ))}
      <Button
        size='sm'
        variant='outline'
        onClick={() => set({ environments: [...environments, { name: '', baseUrl: '' }] })}
      >
        添加环境
      </Button>
    </div>
  );
};
