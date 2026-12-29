import { errorMessage } from '@/lib/error-message';
import { Button, Card, Input } from '@origamix/ui';
import { toast } from '@/lib/workbench-toast';
import { Check, Save, User } from 'lucide-react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePreferencesStore } from '@/store/preferences';

export const ProfileSettingsPanel = ({ hidden }: { hidden: boolean }) => {
  const { userProfile, setUserProfile } = usePreferencesStore(
    useShallow(({ userProfile, setUserProfile }) => ({ userProfile, setUserProfile })),
  );
  const [userName, setUserName] = useState(userProfile.name);
  const [iconBackground, setIconBackground] = useState(userProfile.iconBackground);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileStatus, setProfileStatus] = useState<string | null>(null);
  const saveProfile = async (): Promise<void> => {
    setIsSavingProfile(true);
    setProfileStatus(null);
    try {
      const profile = await window.api?.settings?.saveProfile?.({
        name: userName,
        iconBackground,
      });
      if (!profile) throw new Error('当前环境不支持保存用户资料，请在桌面应用中操作。');
      setUserProfile(profile);
      setUserName(profile.name);
      setProfileStatus('用户资料已保存。');
    } catch (reason) {
      toast.add({ title: errorMessage(reason, '保存失败。'), type: 'error' });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const profileColors = [
    '#2563eb',
    '#7c3aed',
    '#db2777',
    '#dc2626',
    '#d97706',
    '#059669',
    '#475569',
  ];

  return (
    <section hidden={hidden}>
      <div className='mb-4'>
        <h2 className='m-0 text-base font-semibold'>用户设置</h2>
        <p className='mt-1 text-xs text-zinc-500 dark:text-zinc-400'>
          设置显示在侧边栏底部的名称与图标颜色。
        </p>
      </div>
      <Card className='p-4'>
        <div className='flex items-start gap-4'>
          <span
            className='grid h-12 w-12 shrink-0 place-items-center rounded-full text-white shadow-sm'
            style={{ backgroundColor: iconBackground }}
          >
            <User size={27} />
          </span>
          <div className='min-w-0 flex-1'>
            <label className='mb-2 block text-xs font-medium'>用户名称</label>
            <Input
              value={userName}
              onChange={(event) => setUserName(event.target.value)}
              placeholder='输入用户名称'
              maxLength={40}
              aria-label='用户名称'
            />
            <fieldset className='mt-4 border-0 p-0'>
              <legend className='mb-2 text-xs font-medium'>图标背景色</legend>
              <div className='flex flex-wrap gap-2'>
                {profileColors.map((color) => (
                  <Button
                    key={color}
                    size='icon'
                    variant='ghost'
                    className={`h-8 min-h-8 w-8 min-w-8 rounded-full border-2 p-0 ${
                      iconBackground === color
                        ? 'border-zinc-900 dark:border-white'
                        : 'border-transparent'
                    }`}
                    style={{ backgroundColor: color }}
                    onClick={() => setIconBackground(color)}
                    aria-label={`选择背景色 ${color}`}
                  >
                    {iconBackground === color && <Check size={14} className='text-white' />}
                  </Button>
                ))}
              </div>
            </fieldset>
            <div className='mt-4 flex items-center justify-between gap-3'>
              <div>
                {profileStatus && (
                  <p role='status' className='m-0 text-xs text-emerald-600 dark:text-emerald-400'>
                    {profileStatus}
                  </p>
                )}
              </div>
              <Button
                size='sm'
                className='gap-1.5'
                onClick={saveProfile}
                disabled={isSavingProfile || !userName.trim()}
              >
                <Save size={14} />
                {isSavingProfile ? '保存中…' : '保存用户设置'}
              </Button>
            </div>
          </div>
        </div>
      </Card>
    </section>
  );
};
