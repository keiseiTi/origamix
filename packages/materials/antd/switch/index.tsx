import { controlProps } from '@/runtime-material';
import type { MaterialEventProps } from '@/runtime-material';
import { Switch as AntdSwitch, type SwitchProps } from 'antd';
import type { RuntimeMaterialProps as MaterialComponentProps } from '@';

export type IProps = MaterialEventProps<SwitchProps, 'onChange'> & MaterialComponentProps & {};

import { useRuntimeValue } from '../runtime-state';
export const Switch = (props: IProps) => {
  const { checked, defaultChecked, onChange, om_setRuntimeState, ...rest } = props;
  const [current, change] = useRuntimeValue(
    'checked',
    checked,
    defaultChecked ?? false,
    om_setRuntimeState,
  );
  return (
    <AntdSwitch
      {...controlProps(rest)}
      checked={current}
      onChange={(...args) => {
        change(args[0]);
        onChange?.({ checked: args[0] });
      }}
    />
  );
};
export default Switch;
