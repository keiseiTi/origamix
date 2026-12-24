import { controlProps } from '@/runtime-material';
import type { MaterialEventProps } from '@/runtime-material';
import type { RuntimeMaterialProps } from '@';
import { Cascader as AntdCascader, type CascaderProps } from 'antd';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type IProps = MaterialEventProps<CascaderProps<any>, 'onChange'> & RuntimeMaterialProps;

import { useRuntimeValue } from '../runtime-state';
export const Cascader = (props: IProps) => {
  const { value, defaultValue, onChange, om_setRuntimeState, ...rest } = props;
  const [current, change] = useRuntimeValue('value', value, defaultValue ?? [], om_setRuntimeState);
  return (
    <AntdCascader
      {...controlProps(rest)}
      value={current}
      onChange={(...args) => {
        change(args[0] ?? []);
        onChange?.({ value: args[0] ?? [] });
      }}
    />
  );
};
export default Cascader;
