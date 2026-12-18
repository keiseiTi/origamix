import type { MaterialEventProps } from '@/runtime-material';
import { DatePicker as AntdDatePicker } from 'antd';
import type { RangePickerProps } from 'antd/es/date-picker';
import type { RuntimeMaterialProps } from '@';
import { parseDateValue, serializeDateValue } from '../utils/date-value';
import { useRuntimeValue } from '../runtime-state';

type Range = [string | null, string | null];
const EMPTY_RANGE: Range = [null, null];
export type IProps = MaterialEventProps<
  Omit<RangePickerProps, 'value' | 'defaultValue' | 'placeholder' | 'minDate' | 'maxDate'>,
  'onChange' | 'onOk'
> &
  RuntimeMaterialProps & {
    value?: Range;
    startPlaceholder?: string;
    endPlaceholder?: string;
    defaultStart?: string;
    defaultEnd?: string;
    allowEmptyStart?: boolean;
    allowEmptyEnd?: boolean;
    minDate?: string;
    maxDate?: string;
  };

export const DatePickerRange = (props: IProps) => {
  const {
    value,
    startPlaceholder,
    endPlaceholder,
    defaultStart,
    defaultEnd,
    allowEmptyStart,
    allowEmptyEnd,
    minDate,
    maxDate,
    onChange,
    onOk,
    fieldName,
    fieldLabel,
    om_setRuntimeState,
    om_mode,
    om_readonly,
    om_dropPlaceholder,
    om_setContextActions,
    ...rest
  } = props;

  const [current, change] = useRuntimeValue<Range>(
    'value',
    value === undefined ? undefined : Array.isArray(value) ? value : EMPTY_RANGE,
    [
      serializeDateValue(
        defaultStart,
        Boolean(props.showTime) && (!props.picker || props.picker === 'date'),
      ),
      serializeDateValue(
        defaultEnd,
        Boolean(props.showTime) && (!props.picker || props.picker === 'date'),
      ),
    ],
    om_setRuntimeState,
  );
  return (
    <AntdDatePicker.RangePicker
      {...rest}
      value={[parseDateValue(current[0]) ?? null, parseDateValue(current[1]) ?? null]}
      placeholder={[startPlaceholder ?? '开始日期', endPlaceholder ?? '结束日期']}
      allowEmpty={[Boolean(allowEmptyStart), Boolean(allowEmptyEnd)]}
      minDate={parseDateValue(minDate)}
      maxDate={parseDateValue(maxDate)}
      onChange={(dates) => {
        const withTime = Boolean(rest.showTime) && (!rest.picker || rest.picker === 'date');
        const next: Range = [
          serializeDateValue(dates?.[0], withTime),
          serializeDateValue(dates?.[1], withTime),
        ];
        change(next);
        onChange?.({ value: next });
      }}
      onOk={(dates) => {
        const withTime = Boolean(rest.showTime) && (!rest.picker || rest.picker === 'date');
        const next: Range = [
          serializeDateValue(dates[0], withTime),
          serializeDateValue(dates[1], withTime),
        ];
        change(next);
        onOk?.({ value: next });
      }}
    />
  );
};

export default DatePickerRange;
