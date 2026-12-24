import type { FormItemProps } from 'antd';

export const resolveFieldRules = (fieldRules: unknown): FormItemProps['rules'] =>
  Array.isArray(fieldRules)
    ? fieldRules.map((rule) => {
        const { type, value, message } = rule as {
          type: string;
          value?: string | number;
          message?: string;
        };
        if (type === 'email' || type === 'url') return { type, message };
        if (type === 'pattern') {
          try {
            return { pattern: new RegExp(String(value)), message };
          } catch {
            return { validator: () => Promise.reject(new Error(message || '正则表达式无效')) };
          }
        }
        if (type === 'minLength' || type === 'maxLength')
          return {
            type: 'string' as const,
            [type === 'minLength' ? 'min' : 'max']: Number(value),
            message,
          };
        return { type: 'number' as const, [type]: Number(value), message };
      })
    : [];
