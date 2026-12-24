import { controlProps } from '@/runtime-material';
import type { MaterialEventProps } from '@/runtime-material';
import { Select as AntdSelect, type SelectProps } from 'antd';
import type { RuntimeMaterialProps as MaterialComponentProps } from '@';

export type IProps = MaterialEventProps<SelectProps, 'onChange'> & MaterialComponentProps & {};

import { useRuntimeValue } from '../runtime-state';
export const Select = (props: IProps) => {
  const { value, defaultValue, onChange, om_setRuntimeState, ...rest } = props;
  const [current, change] = useRuntimeValue(
    'value',
    value,
    defaultValue ?? (props.mode ? [] : null),
    om_setRuntimeState,
  );
  return (
    <AntdSelect
      {...controlProps(rest)}
      value={current}
      onChange={(...args) => {
        change(args[0] ?? (props.mode ? [] : null));
        onChange?.({ value: args[0] ?? (props.mode ? [] : null) });
      }}
    />
  );
};
export default Select;
