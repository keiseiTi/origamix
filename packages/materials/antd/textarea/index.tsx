import { controlProps } from '@/runtime-material';
import type { MaterialEventProps } from '@/runtime-material';
import React from 'react';
import { Input as AntdInput } from 'antd';
import type { TextAreaProps } from 'antd/es/input/TextArea';
import type { RuntimeMaterialProps as MaterialComponentProps } from '@';

export type IProps = MaterialEventProps<TextAreaProps, 'onChange' | 'onPressEnter'> &
  MaterialComponentProps & {
    minRows?: number;
    maxRows?: number;
    value?: string;
  };

import { useRuntimeValue } from '../runtime-state';
export const Textarea = (props: IProps) => {
  const {
    onChange,
    onPressEnter,
    value,
    defaultValue,
    minRows,
    maxRows,
    autoSize,
    om_setRuntimeState,
    ...rest
  } = props;
  const [current, change] = useRuntimeValue('value', value, defaultValue ?? '', om_setRuntimeState);
  return (
    <AntdInput.TextArea
      {...controlProps(rest)}
      value={current}
      autoSize={
        autoSize
          ? {
              ...(typeof autoSize === 'object' ? autoSize : {}),
              ...(minRows !== undefined ? { minRows } : {}),
              ...(maxRows !== undefined ? { maxRows } : {}),
            }
          : false
      }
      onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => {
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
export default Textarea;
