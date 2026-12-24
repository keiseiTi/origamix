import type { MaterialEventProps } from '@/runtime-material';
import { MaterialGrid, type GridColumns } from '../grid';
import { FormRuntimeContext } from './form-context';
import React, { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { Form as AntdForm, theme, type FormProps } from 'antd';
import type { RuntimeMaterialProps as MaterialComponentProps } from '@';

interface FormContentProps
  extends
    MaterialEventProps<FormProps, 'onValuesChange' | 'onFinish' | 'onFinishFailed'>,
    MaterialComponentProps {
  children?: React.ReactNode;
  gridColumns?: GridColumns | 'none';
  labelColVal?: number;
  wrapperColVal?: number;
  value?: Record<string, unknown>;
}

export interface IProps extends FormContentProps {
  ref?: React.Ref<HTMLDivElement>;
}

const FormContent = (props: FormContentProps) => {
  const {
    children,
    gridColumns,
    labelColVal,
    wrapperColVal,
    value,
    onValuesChange: onValuesChangeProp,
    onFinish,
    onFinishFailed,
    om_mode,
    om_readonly,
    om_dropPlaceholder,
    om_setContextActions,
    om_setRuntimeState,
    ...restProps
  } = props;
  const [form] = AntdForm.useForm();
  const { token } = theme.useToken();
  const fieldPublishers = useRef(new Map<string, (value: unknown) => void>());
  const publish = useCallback(() => {
    const values = form.getFieldsValue(true);
    for (const [name, send] of fieldPublishers.current) send(values[name]);
    om_setRuntimeState?.({ value: form.getFieldsValue(true) });
  }, [form, om_setRuntimeState]);
  const fieldContext = useMemo(
    () => ({
      // A field registration or a single flow write must not republish every sibling.
      syncField: (name: string) => {
        fieldPublishers.current.get(name)?.(form.getFieldValue(name));
        // A reset can restore a default in the publisher. Read the form after that write.
        om_setRuntimeState?.({ value: form.getFieldsValue(true) });
      },
      register: (name: string, send: (value: unknown) => void) => {
        fieldPublishers.current.set(name, send);
        return () => {
          if (fieldPublishers.current.get(name) === send) fieldPublishers.current.delete(name);
        };
      },
    }),
    [form, om_setRuntimeState],
  );

  useLayoutEffect(() => {
    if (value) {
      form.setFieldsValue({
        ...value,
      });
      publish();
    }
  }, [value, form, publish]);

  useLayoutEffect(() => {
    om_setContextActions?.({
      setFieldsValue: (fields: Record<string, unknown>) => {
        form.setFieldsValue(fields);
        publish();
      },
      validateFields: async () => {
        const result = await form.validateFields();
        publish();
        return result;
      },
      resetFields: (fields?: string[]) => {
        form.resetFields(fields);
        publish();
      },
    });
    publish();
  }, [form, om_setContextActions, publish]);

  const onValuesChange = (_: Record<string, unknown>, allValues: Record<string, unknown>) => {
    om_setRuntimeState?.({ value: allValues });
    onValuesChangeProp?.({ changedValues: _, value: allValues });
  };

  return (
    <FormRuntimeContext.Provider value={fieldContext}>
      <AntdForm
        className='w-full'
        form={form}
        onValuesChange={onValuesChange}
        onFinish={(values) => {
          om_setRuntimeState?.({ value: values });
          onFinish?.({ value: values });
        }}
        onFinishFailed={(info) => {
          om_setRuntimeState?.({ value: info.values });
          onFinishFailed?.({ value: info.values, errors: info.errorFields });
        }}
        labelCol={
          labelColVal !== undefined
            ? {
                span: labelColVal,
              }
            : undefined
        }
        wrapperCol={
          wrapperColVal !== undefined
            ? {
                span: wrapperColVal,
              }
            : undefined
        }
        {...restProps}
        style={{
          backgroundColor: token.colorBgContainer,
          color: token.colorText,
          ...restProps.style,
        }}
      >
        {gridColumns && gridColumns !== 'none' ? (
          <MaterialGrid columns={gridColumns} placeholder={om_dropPlaceholder}>
            {children}
          </MaterialGrid>
        ) : (
          (children ?? om_dropPlaceholder)
        )}
      </AntdForm>
    </FormRuntimeContext.Provider>
  );
};

export const Form = ({ ref, ...props }: IProps) => {
  return (
    <div ref={ref} className='min-h-12 w-full'>
      <FormContent
        key={props.om_mode === 'design' ? JSON.stringify(props.initialValues) : undefined}
        {...props}
      />
    </div>
  );
};

export default Form;
