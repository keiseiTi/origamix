import { useAppExtensions } from '@/extensions';
import { isProductionWeb } from '@/services/web-session';
import { ProfileSettingsPanel } from './profile-settings-panel';
import { ModelSettingsPanel } from './model-settings-panel';
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  RadioGroup,
  RadioGroupItem,
} from '@origamix/ui';

import { Activity, Bot, Moon, Palette, Sun, User, X } from 'lucide-react';
import { lazy, Suspense, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePreferencesStore, type AppTheme } from '@/store/preferences';
import type { AgentUsageScope } from '@origamix/shared';

const DailyUsage = lazy(() =>
  import('@/features/usage/daily-usage').then(({ DailyUsage }) => ({ default: DailyUsage })),
);

const sections = [
  { value: 'profile', label: '个人资料', icon: User },
  { value: 'appearance', label: '外观', icon: Palette },
  { value: 'model', label: '模型', icon: Bot },
  { value: 'usage', label: '用量', icon: Activity },
] as const;

export type SettingsSection = (typeof sections)[number]['value'];

interface SettingsPageProps {
  initialSection?: SettingsSection;
  usageScope?: AgentUsageScope;
  onClose: () => void;
}

interface SettingsModalProps extends SettingsPageProps {
  isOpen: boolean;
}

export const SettingsModal = ({
  isOpen,
  initialSection,
  onClose,
  usageScope,
}: SettingsModalProps): React.JSX.Element => (
  <Dialog open={isOpen} onOpenChange={(open: boolean) => !open && onClose()}>
    <DialogContent
      showCloseButton={false}
      className='flex h-[min(760px,calc(100vh-32px))] w-[min(920px,calc(100vw-32px))] max-w-none flex-col overflow-hidden p-0 sm:max-w-none'
    >
      <SettingsPage
        key={`${initialSection}:${usageScope?.projectId}:${usageScope?.pageId}`}
        initialSection={initialSection}
        usageScope={usageScope}
        onClose={onClose}
      />
    </DialogContent>
  </Dialog>
);

export const SettingsPage = ({
  initialSection = 'profile',
  usageScope,
  onClose,
}: SettingsPageProps): React.JSX.Element => {
  const { theme, setTheme } = usePreferencesStore(
    useShallow((state) => ({
      theme: state.theme,
      setTheme: state.setTheme,
    })),
  );
  const productionWeb = isProductionWeb();
  const [section, setSection] = useState<string>(
    productionWeb && initialSection === 'profile' ? 'appearance' : initialSection,
  );
  const extra = useAppExtensions().settings ?? [];
  const Extension = extra.find((item) => 'extension:' + item.id === section)?.component;
  const entries = [
    ...sections,
    ...extra.map(({ id, label, icon }) => ({ value: 'extension:' + id, label, icon })),
  ];
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  return (
    <section className='flex min-h-0 flex-1 flex-col bg-white dark:bg-zinc-950'>
      <header className='window-no-drag-region relative flex h-10 min-h-10 items-center border-b border-zinc-200 px-4.5 dark:border-zinc-800'>
        <div className='relative z-10'>
          <DialogTitle className='m-0 text-sm font-semibold'>设置</DialogTitle>
        </div>
        <Button
          size='icon'
          variant='ghost'
          className='window-no-drag-region ml-auto h-8 min-h-8 w-8 min-w-8'
          onClick={onClose}
          aria-label='关闭设置'
        >
          <X size={17} />
        </Button>
      </header>

      <div className='flex min-h-0 flex-1 flex-col sm:flex-row'>
        <nav
          aria-label='设置分类'
          className='flex shrink-0 gap-1 overflow-x-auto border-b bg-muted/35 p-2 sm:w-44 sm:flex-col sm:border-r sm:border-b-0 sm:p-3'
        >
          {entries
            .filter(({ value }) => !productionWeb || value !== 'profile')
            .map(({ value, label, icon: Icon }) => (
              <Button
                key={value}
                size='sm'
                variant={section === value ? 'secondary' : 'ghost'}
                aria-current={section === value ? 'true' : undefined}
                className='shrink-0 justify-start gap-2'
                onClick={() => {
                  setSection(value);
                  scrollContainerRef.current?.scrollTo({ top: 0 });
                }}
              >
                <Icon size={15} />
                {label}
              </Button>
            ))}
        </nav>
        <div ref={scrollContainerRef} className='min-h-0 min-w-0 flex-1 overflow-auto'>
          <div className='mx-auto w-full max-w-3xl px-4 py-5 sm:px-7 sm:py-6'>
            {Extension && <Extension />}
            <ProfileSettingsPanel hidden={productionWeb || section !== 'profile'} />
            <section hidden={section !== 'appearance'}>
              <div className='mb-4'>
                <h2 className='m-0 text-base font-semibold'>主题设置</h2>
                <p className='mt-1 text-xs text-zinc-500 dark:text-zinc-400'>
                  选择 Origamix 工作区的显示主题。
                </p>
              </div>
              <RadioGroup
                aria-label='主题设置'
                value={theme}
                onValueChange={(value) => setTheme(value as AppTheme)}
                className='grid gap-3 sm:grid-cols-2'
              >
                <label className='flex cursor-pointer items-center gap-3 rounded-xl border border-zinc-200 bg-white p-4 text-sm hover:border-zinc-300 dark:border-zinc-700 dark:bg-zinc-900'>
                  <RadioGroupItem value='light' />
                  <Sun size={17} className='text-amber-500' />
                  <span>
                    <strong className='block'>浅色</strong>
                    <small className='text-zinc-500'>明亮、清晰的默认主题</small>
                  </span>
                </label>
                <label className='flex cursor-pointer items-center gap-3 rounded-xl border border-zinc-200 bg-white p-4 text-sm hover:border-zinc-300 dark:border-zinc-700 dark:bg-zinc-900'>
                  <RadioGroupItem value='dark' />
                  <Moon size={17} className='text-blue-500' />
                  <span>
                    <strong className='block'>深色</strong>
                    <small className='text-zinc-500'>适合低光环境</small>
                  </span>
                </label>
              </RadioGroup>
            </section>

            <ModelSettingsPanel hidden={section !== 'model'} />
            {section === 'usage' && (
              <Suspense
                fallback={
                  <p role='status' className='text-sm text-muted-foreground'>
                    正在加载用量…
                  </p>
                }
              >
                <DailyUsage initialScope={usageScope} />
              </Suspense>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
