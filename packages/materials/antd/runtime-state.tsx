import { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';
import type { RuntimeMaterialProps } from '../src/runtime-material';
export const RuntimeWrites = createContext<RuntimeMaterialProps['om_runtimeWrites']>(undefined);

export const useRuntimeValue = <T,>(
  field: string,
  supplied: T | undefined,
  initial: T | (() => T),
  publish: RuntimeMaterialProps['om_setRuntimeState'],
): [T, (next: T) => void] => {
  const revision = useContext(RuntimeWrites)?.[field];
  const [fallback] = useState(initial);
  const [value, setValue] = useState<T>(() => (supplied === undefined ? fallback : supplied));
  useLayoutEffect(() => {
    const next = supplied === undefined ? fallback : supplied;
    setValue(next);
    publish?.({ [field]: next });
  }, [field, supplied, publish, fallback, revision]);
  const change = useCallback(
    (next: T) => {
      setValue(next);
      publish?.({ [field]: next });
    },
    [field, publish],
  );
  return [value, change];
};
