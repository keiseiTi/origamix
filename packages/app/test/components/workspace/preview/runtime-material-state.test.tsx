// @vitest-environment happy-dom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { SCHEMA_VERSION, type OrigamixPageSchema, type PageFlow } from '@origamix/shared';
import { OrigamixPage } from '@origamix/runtime';
import materials from '@origamix/materials/antd';

afterEach(cleanup);

const flow = (propName: string, elementId: string, value: unknown): PageFlow => ({
  startId: 'start',
  nodes: {
    start: { id: 'start', props: {}, type: 'start', next: ['write'], prev: [] },
    write: {
      id: 'write',
      type: 'setElementProps',
      props: { setters: [{ elementId, propName, value }] },
      next: [],
      prev: ['start'],
    },
  },
});

it('keeps the table mounted when initialization clears a paginated data source', async () => {
  const schema: OrigamixPageSchema = {
    elements: {
      root: { type: 'container', props: {} },
      table: {
        type: 'table',
        props: {
          pagination: { pageSize: 10 },
          rowKey: 'id',
          columns: [{ title: 'Name', dataIndex: 'name' }],
          dataSource: [{ id: 'one', name: 'Before' }],
        },
      },
    },
    layout: { root: 'root', structure: { root: ['table'] } },
    flows: { clear: flow('dataSource', 'table', { type: 'null', value: null }) },
    bindElements: [{ id: 'table', event: 'init', flowId: 'clear' }],
    context: { globalVariables: [] },
    extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
  };
  const completed: string[] = [];
  const view = render(
    <OrigamixPage
      schema={schema}
      materials={materials}
      onObservation={(record) => {
        if (record.kind === 'flow' && record.status === 'completed') completed.push(record.flowId);
      }}
    />,
  );
  await waitFor(() => expect(completed).toContain('clear'));
  await waitFor(() => expect(view.queryByText('Before')).toBeNull());
  expect(view.getByRole('table')).toBeTruthy();
  expect(schema.elements.table?.props.dataSource).toHaveLength(1);
});

it('restores the visible material value and flow state on a repeated write after user input', async () => {
  const schema: OrigamixPageSchema = {
    elements: {
      root: { type: 'basicPage', props: {} },
      tabs: { type: 'tabs', props: {} },
      resetButton: { type: 'button', props: { text: 'Reset tabs' } },
      readButton: { type: 'button', props: { text: 'Read tab' } },
      output: { type: 'text', props: { text: 'No result' } },
    },
    layout: { root: 'root', structure: { root: ['tabs', 'resetButton', 'readButton', 'output'] } },
    flows: {
      reset: flow('activeKey', 'tabs', { type: 'string', value: '1' }),
      read: flow('text', 'output', { type: 'contextValue', value: 'state.tabs.activeKey' }),
    },
    bindElements: [
      { id: 'resetButton', event: 'onClick', flowId: 'reset' },
      { id: 'readButton', event: 'onClick', flowId: 'read' },
    ],
    context: { globalVariables: [] },
    extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
  };
  const completed: string[] = [];
  const view = render(
    <OrigamixPage
      schema={schema}
      materials={materials}
      onObservation={(record) => {
        if (record.kind === 'flow' && record.status === 'completed') completed.push(record.flowId);
      }}
    />,
  );
  const [first, second] = view.getAllByRole('tab');
  const reset = view.getByRole('button', { name: 'Reset tabs' });
  fireEvent.click(reset);
  await waitFor(() => expect(completed).toEqual(['reset']));
  fireEvent.click(second!);
  expect(second?.getAttribute('aria-selected')).toBe('true');
  fireEvent.click(reset);
  await waitFor(() => expect(completed).toEqual(['reset', 'reset']));
  expect(first?.getAttribute('aria-selected')).toBe('true');

  fireEvent.click(view.getByRole('button', { name: 'Read tab' }));
  await waitFor(() => expect(view.getByText('1')).toBeTruthy());
  expect(schema.elements.tabs?.props).toEqual({});
});
