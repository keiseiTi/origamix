// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"navigation":{"disableChildFrameNavigation":true}}}
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { it, expect, afterEach } from 'vitest';
import { ComponentPreview } from '@/preview/component-preview';
import { ComponentPreviewApp } from '@/preview/component-preview-app';

const widget = {
  name: 'patient-selector',
  version: '1.0.0',
  title: '患者选择器',
  description: '合成样例',
  kind: 'umd',
  adapter: 'react',
  settings: '{}',
  source: 'throw Error("unapproved code")',
} as const;
afterEach(cleanup);
it('isolates the preview and waits for approval before loading the draft adapter', async () => {
  const host = render(<ComponentPreview item={widget} />);
  expect(screen.queryByTitle('组件草稿预览')).toBeNull();
  fireEvent.click(screen.getByText('预览草稿'));
  const frame = screen.getByTitle('组件草稿预览');
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
  expect(frame.getAttribute('src')).toMatch(/preview\.html\?component=1$/);
  host.unmount();
  render(<ComponentPreviewApp />);
  const channel = new MessageChannel();
  try {
    const connect = (origin: string) =>
      window.dispatchEvent(
        new MessageEvent('message', {
          source: window.parent,
          origin,
          data: 'component-connect',
          ports: [channel.port2],
        }),
      );
    connect('https://other.invalid');
    expect(channel.port2.onmessage).toBeNull();
    connect(location.origin);
    expect(channel.port2.onmessage).toBeTypeOf('function');
    await act(async () => {
      channel.port1.postMessage(widget);
    });
    expect(await screen.findByText('信任并运行本次预览')).toBeTruthy();
  } finally {
    channel.port1.close();
    channel.port2.close();
  }
});
