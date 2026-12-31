import { useState } from 'react';
import { nanoid } from 'nanoid';
import type { ApiCenterResponse, ApiChangeRequest } from '@origamix/shared';
import { useBackendServices } from '@/services/context';
import { isMutationRejected } from '@/services/request';
import type { ReceiptScope } from '@/services/api-library';
import { errorMessage } from '@/lib/error-message';

type Review = { change: ApiChangeRequest; preview: ApiCenterResponse['preview'] };
type Submit = (id: string) => Promise<ApiCenterResponse['saved']>;
type Pending = { requestId: string; scope: ReceiptScope; send: Submit; checked: boolean };

export const useApiReview = (onSaved: (scope: ReceiptScope, id: string) => void) => {
  const { apiLibrary: api } = useBackendServices();
  const [review, setReview] = useState<Review>();
  const [pending, setPending] = useState<Pending>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (reason) {
      setError(errorMessage(reason, '操作未完成，请重试'));
    } finally {
      setBusy(false);
    }
  };

  const preview = (change: ApiChangeRequest) =>
    run(async () => {
      setReview({ change, preview: await api.preview(change) });
    });

  const save = (scope: ReceiptScope, send: Submit, requestId = nanoid()) =>
    run(async () => {
      try {
        const saved = await send(requestId);
        setPending(undefined);
        onSaved(scope, saved.id);
      } catch (reason) {
        setPending(
          isMutationRejected(reason) ? undefined : { scope, requestId, send, checked: false },
        );
        throw reason;
      } finally {
        setReview(undefined);
      }
    });
  const confirm = () => {
    if (!review) return;
    const { change, preview } = review;
    const scope =
      'projectId' in change
        ? { projectId: change.projectId }
        : { apiProjectId: change.apiProjectId };
    return save(scope, (id) => api.confirm(change, preview.confirmation, id));
  };
  // A lost response is not permission to repeat the write.
  const checkReceipt = () =>
    run(async () => {
      if (!pending) return;
      const result = await api.receipt(pending.scope, pending.requestId);
      if (!result) {
        setPending({ ...pending, checked: true });
        throw new Error('尚未查到回执。可继续查询，或使用原请求 ID 重试。');
      }
      onSaved(pending.scope, result.id);
      setPending(undefined);
    });
  return {
    review,
    preview,
    confirm,
    busy,
    pending,
    error,
    checkReceipt,
    save,
    retry: () => pending?.checked && save(pending.scope, pending.send, pending.requestId),
    create: (name: string) => save({ creation: true }, (id) => api.create(name, id)),
    cancel: () => setReview(undefined),
  };
};
