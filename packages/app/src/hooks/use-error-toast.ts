import { useEffect, useRef } from 'react';
import { toast } from '@origamix/ui';

export const useErrorToast = (message: string | null | undefined): void => {
  const notified = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (message && message !== notified.current) toast.add({ title: message, type: 'error' });
    notified.current = message;
  }, [message]);
};
