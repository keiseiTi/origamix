import { expect, it } from 'vitest';
import {
  compileJsonSchema,
  instantiateBlock,
  SCHEMA_VERSION,
  type OrigamixPageSchema,
} from '@origamix/shared';
import { antdBlocks } from 'antd/editor';
import { antdValidationMaterialRegistry } from 'antd/manifest';
import { validateAntdMaterialSemantics } from 'antd/validation';

it('expands configured login flows into independent, validated page operations', () => {
  let schema: OrigamixPageSchema = {
    layout: { root: 'page', structure: { page: [] } },
    elements: { page: { type: 'basicPage', props: {} } },
    flows: {},
    bindElements: [],
    context: { globalVariables: [] },
    extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
  };
  let sequence = 0;
  for (const [id, options] of [
    [
      'login-page',
      {
        mode: 'sms',
        smsEndpoint: '/send',
        layout: 'right',
        background: '/banner.png',
        remember: 'yes',
        agreement: '/terms',
      },
    ],
    ['login-card', { auth: 'cookie', captcha: 'yes', captchaURL: '/captcha', logo: '/logo.png' }],
  ] as const) {
    const block = antdBlocks.find((item) => item.id === id)!;
    if (!block.configure) throw new Error('Missing block builder');
    const parameters = { ...block.configure.defaults, ...options, endpoint: `/session/${id}` };
    expect(() => block.configure!.build({ ...parameters, account: 'code' })).toThrow();
    expect(() => block.configure!.build({ ...parameters, logo: 'javascript:invalid' })).toThrow();
    const result = instantiateBlock({
      block: block.configure.build(parameters),
      schema,
      parentId: 'page',
      parameters,
      createId: () => 'item_' + ++sequence,
      createElementId: (type) => type + '_' + String(++sequence).padStart(8, '0'),
    });
    schema = result.schema;
    expect(validateAntdMaterialSemantics(schema)).toEqual([]);
    for (const element of Object.values(schema.elements)) {
      const validate = compileJsonSchema(antdValidationMaterialRegistry[element.type]!.propsSchema);
      expect(validate(element.props), JSON.stringify([element, validate.errors])).toBe(true);
    }
    const login = Object.values(schema.flows).find((flow) =>
      Object.values(flow.nodes).some(
        (node) =>
          node.type === 'interfaceRequest' &&
          (node.props.url as { value: string }).value === parameters.endpoint,
      ),
    );
    expect(login).toBeDefined();
    for (const { nodes } of Object.values(schema.flows))
      for (const node of Object.values(nodes)) {
        if (node.type === 'setElementProps')
          for (const { elementId } of node.props.setters as { elementId: string }[])
            expect(schema.elements[elementId]).toBeDefined();
        if (node.type === 'condition') expect(nodes[node.next[0]!]).toBeDefined();
      }
    expect(structuredClone(result.operations)).toEqual(result.operations);
  }
});
