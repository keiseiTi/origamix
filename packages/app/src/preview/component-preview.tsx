import { useEffect, useRef, useState } from 'react';
import type { MaterialPackage } from '@origamix/shared';
// The preview application receives a single version, never host services or a project snapshot.
export const ComponentPreview = ({ item }: { item: MaterialPackage }) => {
  const frame = useRef<HTMLIFrameElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const receive = (event: MessageEvent) => {
      if (
        event.source !== frame.current?.contentWindow ||
        event.origin !== 'null' ||
        event.data !== 'component-ready'
      )
        return;
      const channel = new MessageChannel();
      frame.current?.contentWindow?.postMessage('component-connect', '*', [channel.port2]);
      channel.port1.postMessage(item);
      channel.port1.close();
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [open, item]);

  return (
    <div>
      <button type='button' onClick={() => setOpen(!open)}>
        {open ? '关闭预览' : '预览草稿'}
      </button>
      {open && (
        <iframe
          ref={frame}
          className='w-full rounded border'
          style={{ height: 320 }}
          sandbox='allow-scripts'
          title='组件草稿预览'
          src={new URL('preview.html?component=1', document.baseURI).toString()}
        />
      )}
    </div>
  );
};
