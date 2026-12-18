import type { MaterialEventProps } from '@/runtime-material';
import React from 'react';
import { Input as AntdInput, type InputProps } from 'antd';
import type { RuntimeMaterialProps as MaterialComponentProps } from '@';

export type IProps = MaterialEventProps<InputProps, 'onChange' | 'onPressEnter'> &
  MaterialComponentProps & {
    value?: string;
    visibilityToggle?: boolean;
  };

import { useRuntimeValue } from '../runtime-state';

export const Input = (props: IProps) => {
  const {
    onChange,
    onPressEnter,
    value,
    defaultValue,
    type,
    visibilityToggle,
    fieldName,
    fieldRequired,
    fieldLabel,
    om_setRuntimeState,
    om_mode,
    om_readonly,
    om_dropPlaceholder,
    om_setContextActions,
    ...rest
  } = props;
  const [current, change] = useRuntimeValue('value', value, defaultValue ?? '', om_setRuntimeState);
  const Control = type === 'password' ? AntdInput.Password : AntdInput;

  return (
    <Control
      {...(type === 'password' ? { visibilityToggle: visibilityToggle ?? false } : { type })}
      {...rest}
      value={current}
      onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
        change(event.target.value);
        onChange?.({ value: event.target.value });
      }}
      onPressEnter={(event) => {
        change(event.currentTarget.value);
        if (!event.nativeEvent.isComposing)
          onPressEnter?.({ value: event.currentTarget.value, key: 'Enter' });
      }}
    />
  );
};
export default Input;
