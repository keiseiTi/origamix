import { createContext } from 'react';

export const FormRuntimeContext = createContext<{
  syncField: (name: string) => void;
  register: (name: string, publish: (value: unknown) => void) => () => void;
} | null>(null);
