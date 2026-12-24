import { useContext, useEffect, useRef, type ComponentType } from 'react';
import { Form } from 'antd';
import {
  getMaterialValueProp,
  type MaterialManifest,
  type RuntimeMaterialMetadata,
} from '@origamix/shared';
import type { RuntimeMaterialProps } from '../src/runtime-material';
import { RuntimeWrites } from './runtime-state';
import { RuntimeField } from './form/runtime-field';
import { FormRuntimeContext } from './form/form-context';
import { resolveFieldRules } from './form/field-rules';

/** The runtime entry attaches only its pure capability data and a Form field boundary. */
export const registerRuntimeMaterial = (component: unknown, manifest: MaterialManifest) => {
  const Component = component as ComponentType<RuntimeMaterialProps>;
  const field = getMaterialValueProp(manifest);
  const supportsField = Object.hasOwn(manifest.propsSchema.properties ?? {}, 'fieldName');
  const MaterialContent = (props: RuntimeMaterialProps) => {
    const {
      fieldName,
      fieldLabel,
      fieldRequired,
      fieldTooltip,
      fieldRules,
      init,
      alias,
      tabKey,
      ...rest
    } = props;
    const formContext = useContext(FormRuntimeContext);
    const initialized = useRef(false);

    useEffect(() => {
      if (!initialized.current && props.om_mode !== 'design') {
        initialized.current = true;
        if (typeof init === 'function') init();
      }
    }, [init, props.om_mode]);

    if (!supportsField || !formContext) return <Component {...rest} />;

    const label = typeof fieldLabel === 'string' ? fieldLabel : undefined;
    const tooltip = typeof fieldTooltip === 'string' ? fieldTooltip : undefined;

    if (props.om_mode === 'design')
      return (
        <Form.Item label={label} tooltip={tooltip} required={Boolean(fieldRequired)}>
          <Component {...rest} />
        </Form.Item>
      );

    if (typeof fieldName !== 'string' || !fieldName) return <Component {...rest} />;

    const rules = resolveFieldRules(fieldRules);

    return (
      <RuntimeField
        Component={Component}
        props={rest}
        name={fieldName}
        required={Boolean(fieldRequired)}
        label={typeof fieldLabel === 'string' ? fieldLabel : undefined}
        field={field}
        tooltip={tooltip}
        rules={rules}
      />
    );
  };

  const BoundMaterial = ({ om_runtimeWrites, ...props }: RuntimeMaterialProps) => (
    <RuntimeWrites.Provider value={om_runtimeWrites}>
      <MaterialContent {...props} />
    </RuntimeWrites.Provider>
  );

  return Object.assign(BoundMaterial, {
    origamixLayout: manifest.layout,
    origamixRuntime: {
      context: manifest.context,
      defaultProps: manifest.defaultProps,
      role: manifest.role,
      valueProp: manifest.valueProp,
    } satisfies RuntimeMaterialMetadata,
  });
};
