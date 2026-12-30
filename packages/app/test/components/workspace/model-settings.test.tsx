// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ModelSettingsPanel } from '@/features/settings/model-settings-panel';
import { defaultAppServices } from '@/services/backend';

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove('dark');
  vi.restoreAllMocks();
});

it.each(['light', 'dark'])(
  'keeps standby keys separate from the active model in %s mode',
  async (theme) => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const backend = defaultAppServices.backend;
    vi.spyOn(backend, 'getModelSettings').mockResolvedValue({
      settings: { provider: 'p', model: 'a', hasApiKey: true },
      providers: [
        ...Array.from({ length: 5 }, (_, i) => ({
          id: 'p' + i,
          name: 'Provider ' + i,
          models: [],
          hasApiKey: false,
        })),
        {
          id: 'p',
          name: 'Provider',
          hasApiKey: true,
          models: ['a', 'b'].map((id) => ({ id, name: id, hasApiKey: true, dedicatedKey: true })),
        },
      ],
    });
    const save = vi.spyOn(backend, 'saveModelSettings').mockResolvedValue({ hasApiKey: true });
    render(<ModelSettingsPanel hidden={false} />);
    const use = await screen.findByRole('button', { name: '使用' });
    expect(screen.getAllByText('使用中')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '选择' })).toBeNull();
    expect(screen.queryByLabelText('API Key')).toBeNull();
    fireEvent.click(use);
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({ provider: 'p', model: 'b', activate: true }),
    );
    fireEvent.click(screen.getByRole('button', { name: '添加模型' }));
    expect(await screen.findByLabelText('API Key')).toHaveProperty('type', 'password');
    fireEvent.click(screen.getByRole('button', { name: '显示 API Key' }));
    expect(screen.getByLabelText('API Key')).toHaveProperty('type', 'text');
    fireEvent.click(screen.getByRole('button', { name: '隐藏 API Key' }));
    expect(screen.getByLabelText('API Key')).toHaveProperty('type', 'password');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('模型设置')).toBeNull();
    expect(screen.queryByText('使用中')).toBeNull();
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'discard-on-return' } });
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(screen.getByText('模型设置')).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '添加模型' }));
    expect(screen.getByLabelText('API Key')).toHaveProperty('value', '');
    expect(screen.getByRole('button', { name: '添加' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '搜索供应商与站点' }));
    fireEvent.change(screen.getByRole('textbox', { name: '搜索供应商与站点' }), {
      target: { value: '自定义' },
    });
    fireEvent.click(screen.getByRole('button', { name: '自定义供应商' }));
    fireEvent.change(screen.getByLabelText('供应商名称'), { target: { value: 'Demo' } });
    fireEvent.change(screen.getByLabelText('Base URL'), {
      target: { value: 'https://models.example.com/v1' },
    });
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'fake-only' } });
    fireEvent.change(screen.getByLabelText('模型 ID'), { target: { value: 'test-model' } });
    fireEvent.click(screen.getByRole('button', { name: '存为待验证' }));
    await waitFor(() =>
      expect(save).toHaveBeenLastCalledWith(
        expect.objectContaining({
          activate: false,
          draft: true,
          model: 'test-model',
          custom: expect.objectContaining({ name: 'Demo' }),
        }),
      ),
    );
    expect(await screen.findByText('模型设置')).toBeTruthy();
    expect(screen.queryByLabelText('API Key')).toBeNull();
  },
);
