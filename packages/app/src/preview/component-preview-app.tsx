import { useEffect, useState } from 'react';
import { isMaterialPackage, resolveMaterial, type MaterialPackage } from '@origamix/shared';
import { OrigamixPage } from '@origamix/runtime';
import { projectMaterials } from '@origamix/materials/antd';

export const ComponentPreviewApp = () => {
  const [item, setItem] = useState<MaterialPackage>();

  useEffect(() => {
    const origin = location.protocol === 'file:' ? '*' : location.origin;
    const connect = (event: MessageEvent) => {
      if (
        event.source !== window.parent ||
        event.data !== 'component-connect' ||
        (origin !== '*' && event.origin !== origin)
      )
        return;
      const port = event.ports[0];
      if (!port) return;
      window.removeEventListener('message', connect);
      port.onmessage = ({ data }) => {
        port.close();
        if (isMaterialPackage(data) && data.kind === 'umd') setItem(data);
      };
    };
    window.addEventListener('message', connect);
    window.parent.postMessage('component-ready', origin);
    return () => window.removeEventListener('message', connect);
  }, []);

  if (!item) return null;
  return (
    <OrigamixPage
      schema={resolveMaterial(item).schema}
      installedMaterials={[item]}
      materials={projectMaterials([item])}
    />
  );
};
