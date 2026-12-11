import { useEffect, useRef } from 'react';
import { toast } from '@/lib/workbench-toast';

export const useErrorToast = (message: string | null | undefined): void => {
  const notified = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (message && message !== notified.current) toast.add({ title: message, type: 'error' });
    notified.current = message;
  }, [message]);
};
