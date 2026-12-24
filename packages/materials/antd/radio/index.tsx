import { controlProps } from '@/runtime-material';
import type { MaterialEventProps } from '@/runtime-material';
import { Radio as AntdRadio, type RadioGroupProps } from 'antd';
import type { RuntimeMaterialProps as MaterialComponentProps } from '@';

export interface IProps
  extends MaterialEventProps<RadioGroupProps, 'onChange'>, MaterialComponentProps {
  label?: string;
}

import { useRuntimeValue } from '../runtime-state';
export const Radio = (props: IProps) => {
  const { label, value, defaultValue, onChange, om_setRuntimeState, ...rest } = props;
  const [current, change] = useRuntimeValue(
    'value',
    value,
    defaultValue ?? null,
    om_setRuntimeState,
  );
  return (
    <AntdRadio.Group
      {...controlProps(rest)}
      value={current}
      onChange={(event) => {
        change(event.target.value);
        onChange?.({ value: event.target.value });
      }}
    />
  );
};
export default Radio;
