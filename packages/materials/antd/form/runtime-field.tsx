import { useCallback, useContext, useRef, useLayoutEffect, type ComponentType } from 'react';
import { Form, type FormItemProps } from 'antd';
import type { RuntimeMaterialProps } from '../../src/runtime-material';
import { FormRuntimeContext } from './form-context';

export const RuntimeField = ({
  Component,
  props,
  name,
  label,
  required,
  field,
  tooltip,
  rules,
}: {
  Component: ComponentType<RuntimeMaterialProps>;
  props: RuntimeMaterialProps;
  name: string;
  label?: string;
  required?: boolean;
  field: string;
  tooltip?: string;
  rules?: FormItemProps['rules'];
}) => {
  const form = Form.useFormInstance();
  const context = useContext(FormRuntimeContext);
  const initial = useRef<{ value: unknown } | null>(null);
  const publish = useCallback(
    (patch: Record<string, unknown>) => {
      if (Object.hasOwn(patch, field) && !initial.current) {
        initial.current = { value: patch[field] };
        if (form.getFieldValue(name) === undefined) form.setFieldValue(name, patch[field]);
      }
      props.om_setRuntimeState?.(patch);
    },
    [field, form, name, props.om_setRuntimeState],
  );

  useLayoutEffect(() => {
    const unregister = context?.register(name, (value) => {
      const next = value === undefined ? initial.current?.value : value;
      // resetFields clears Form's store; restore the component's published default there too.
      if (value === undefined && initial.current) form.setFieldValue(name, next);
      props.om_setRuntimeState?.({ [field]: next });
    });
    props.om_setContextActions?.({
      $writeField: (value: unknown) => {
        form.setFieldValue(name, value);
        context?.syncField(name);
      },
    });
    context?.syncField(name);
    return () => {
      unregister?.();
      props.om_setContextActions?.({ $writeField: undefined });
    };
  }, [context, field, form, name, props.om_setContextActions, props.om_setRuntimeState]);

  return (
    <Form.Item
      name={name}
      label={label}
      tooltip={tooltip}
      required={required}
      valuePropName={field}
      rules={
        required
          ? [
              ...(rules ?? []),
              {
                validator: (_rule, value: unknown) =>
                  value === null ||
                  value === undefined ||
                  value === '' ||
                  (Array.isArray(value) &&
                    (!value.length || value.every((item) => item === null || item === undefined)))
                    ? Promise.reject(new Error(`${label || name}不能为空`))
                    : Promise.resolve(),
              },
            ]
          : rules
      }
      getValueFromEvent={(payload: Record<string, unknown>) => payload[field]}
    >
      <Component {...props} om_setRuntimeState={publish} />
    </Form.Item>
  );
};
