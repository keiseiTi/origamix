// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useApiReview } from '@/features/api-library/use-api-review';
import { defaultAppServices } from '@/services/backend';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('checks a lost confirmation before allowing an explicit retry with the original request identity', async () => {
  const api = defaultAppServices.backend.apiLibrary;
  const change = { kind: 'archive', apiProjectId: 'clinic', revision: 1 } as const;
  const saved = vi.fn();
  vi.spyOn(api, 'preview').mockResolvedValue({
    confirmation: 'a'.repeat(64),
    revision: 2,
    operations: [],
    warnings: [],
  });
  const send = vi
    .spyOn(api, 'confirm')
    .mockRejectedValueOnce(new Error('连接中断'))
    .mockImplementation(async (_, __, requestId) => ({ requestId, id: 'clinic', revision: 2 }));
  const receipt = vi.spyOn(api, 'receipt').mockResolvedValue(null);
  const { result } = renderHook(() => useApiReview(saved));
  await act(async () => {
    await result.current.preview(change);
  });
  await act(async () => {
    await result.current.confirm();
  });
  expect(send).toHaveBeenCalledTimes(1);
  const requestId = send.mock.calls[0]![2];
  expect(result.current.pending?.checked).toBe(false);
  await act(async () => {
    await result.current.checkReceipt();
  });
  expect(receipt).toHaveBeenCalledWith({ apiProjectId: 'clinic' }, requestId);
  expect(send).toHaveBeenCalledTimes(1);
  expect(saved).not.toHaveBeenCalled();
  await act(async () => {
    await result.current.retry();
  });
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  expect(result.current.pending).toBeUndefined();
  expect(saved).toHaveBeenCalledOnce();
});
