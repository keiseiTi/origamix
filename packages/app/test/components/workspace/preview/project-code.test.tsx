// @vitest-environment happy-dom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import {
  SCHEMA_VERSION,
  codeType,
  materialKey,
  type MaterialPackage,
  type OrigamixPageSchema,
  type PageFlow,
} from '@origamix/shared';
import { OrigamixPage, OrigamixAppProvider, createOrigamixApp } from '@origamix/runtime';
import { projectMaterials } from '@origamix/materials/antd';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const item: MaterialPackage = {
  name: 'patient-selector',
  version: '1.0.0',
  title: '患者',
  description: '',
  kind: 'umd',
  adapter: 'react',
  source: 'throw Error("not reviewed")',
  tsx: 'function Component(){}',
  settings: '{"value":""}',
  contract: {
    props: { value: 'string' },
    state: ['value'],
    writable: ['value'],
    events: ['onChange'],
    actions: ['reset'],
    editorConfig: [],
    formField: true,
  },
};
const flow = (type: string, props: Record<string, unknown>): PageFlow => ({
  startId: 'start',
  nodes: {
    start: { id: 'start', props: {}, type: 'start', next: ['action'], prev: [] },
    action: { id: 'action', type, props, prev: ['start'], next: [] },
  },
});
const schema: OrigamixPageSchema = {
  imports: [{ name: item.name, version: item.version }],
  elements: {
    root: { type: 'basicPage', props: {} },
    form: { type: 'form', props: {} },
    selector: {
      type: codeType(item),
      props: {
        materialName: item.name,
        materialVersion: item.version,
        settings: item.settings,
        fieldName: 'patient',
      },
    },
    set: { type: 'button', props: { text: 'Write' } },
    reset: { type: 'button', props: { text: 'Reset' } },
    read: { type: 'button', props: { text: 'Read form' } },
    output: { type: 'text', props: { text: 'empty' } },
  },
  layout: {
    root: 'root',
    structure: { root: ['form', 'set', 'reset', 'read', 'output'], form: ['selector'] },
  },
  flows: {
    query: flow('interfaceRequest', {
      apiId: 'list',
      queryParams: { patient: { type: 'contextValue', value: 'state.selector.value' } },
    }),
    set: flow('setElementProps', {
      setters: [
        { elementId: 'selector', propName: 'value', value: { type: 'string', value: 'p2' } },
      ],
    }),
    read: flow('setElementProps', {
      setters: [
        {
          elementId: 'output',
          propName: 'text',
          value: { type: 'contextValue', value: 'state.form.value.patient' },
        },
      ],
    }),
    reset: flow('emitElementAction', {
      setters: [
        { elementId: 'selector', methodName: 'reset', value: { type: 'null', value: null } },
      ],
    }),
  },
  bindElements: [
    { id: 'selector', event: 'onChange', flowId: 'query' },
    ...['set', 'reset', 'read'].map((id) => ({ id, event: 'onClick', flowId: id })),
  ],
  context: { globalVariables: [] },
  extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
};
it('requires approval for each untrusted registration without loading scripts or iframes', async () => {
  const load = vi.spyOn(URL, 'createObjectURL');
  try {
    const view = render(
      <OrigamixPage
        schema={schema}
        installedMaterials={[item]}
        materials={projectMaterials([item])}
      />,
    );
    await view.findByText('信任并运行本次预览');
    expect(load).not.toHaveBeenCalled();
    expect(view.container.querySelector('iframe')).toBeNull();
  } finally {
    load.mockRestore();
  }
});
it('shares form state, routes change to the page API, supports writes and reset and unmounts', async () => {
  const app = createOrigamixApp(undefined, {
    environmentId: 'dev',
    origin: 'https://test.invalid',
    api: {
      version: 1,
      projectId: 'project_test',
      revision: 1,
      snapshotId: 'demo',
      services: [
        {
          serviceId: 'svc',
          auth: 'none',
          responsePolicy: {},
          endpoints: [{ environmentId: 'dev', baseUrl: '/api' }],
        },
      ],
      operations: [
        {
          apiId: 'list',
          serviceId: 'svc',
          contractDigest: 'a'.repeat(64),
          method: 'GET',
          path: '/patients',
          responses: [{ status: '200', mediaType: 'application/json', decoder: 'json' }],
          parameters: [{ name: 'patient', in: 'query', type: 'string', required: true }],
          bodies: [],
        },
      ],
    },
  });
  const request = vi.fn(async (url: unknown) => Response.json({ ok: true, url }));
  vi.stubGlobal('fetch', request);
  const unmount = vi.fn();
  const Selector = ({ value, onChange }: Record<string, unknown>) => {
    useEffect(
      () => () => {
        unmount();
      },
      [],
    );
    return (
      <select
        aria-label='患者'
        value={String(value)}
        onChange={(e) => (onChange as (s: string) => void)(e.target.value)}
      >
        <option value='' />
        <option value='p1'>甲</option>
        <option value='p2'>乙</option>
      </select>
    );
  };
  const materials = projectMaterials([item], {
    [materialKey(item)]: async () => ({ default: Selector }),
  });
  const view = render(
    <OrigamixAppProvider app={app}>
      <OrigamixPage schema={schema} installedMaterials={[item]} materials={materials} />
    </OrigamixAppProvider>,
  );
  const select = (await view.findByLabelText('患者', {}, { timeout: 4000 })) as HTMLSelectElement;
  fireEvent.change(select, { target: { value: 'p1' } });
  await waitFor(() =>
    expect(String(request.mock.calls[0]?.[0])).toContain('/api/patients?patient=p1'),
  );
  fireEvent.click(view.getByText('Write'));
  await waitFor(() => expect(select.value).toBe('p2'));
  fireEvent.click(view.getByText('Read form'));
  await view.findByText('p2');
  fireEvent.click(view.getByText('Reset'));
  await waitFor(() => expect(select.value).toBe(''));
  expect(view.container.querySelector('iframe')).toBeNull();
  view.unmount();
  app.dispose();
  expect(unmount).toHaveBeenCalledOnce();
});
