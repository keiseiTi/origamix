import { useMemo } from 'react';
type Props = {
  bundle?: string;
  css?: string;
  settings?: string;
  height?: number;
  materialName?: string;
  materialVersion?: string;
};
// Untrusted code only loads in an opaque-origin document. Never pass the host window or a bridge.
export const buildMaterialDocument = (bundle: string, settings: string, css = '') => {
  const payload = encodeURIComponent(bundle);
  const config = JSON.stringify(settings).replaceAll('<', '\\u003c');
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src data: 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob: https:; connect-src https:; base-uri 'none'; form-action 'none'"><style>body{margin:0;font:14px system-ui}#root{overflow:auto}</style></head><body><div id="root"></div><script src="data:text/javascript;charset=utf-8,${payload}"></script><script>
(()=>{
const style=document.createElement('style')
style.textContent=${JSON.stringify(css).replaceAll('<', '\\u003c')}
document.head.appendChild(style)
const target=document.getElementById('root');
try{
 const props=JSON.parse(${config});
 if(!props||Array.isArray(props)||typeof props!=='object')throw Error();
 const component=globalThis.OrigamixMaterial;
 if(typeof component?.mount!=='function')throw Error();
 component.mount(target,props);
}catch{target.textContent='组件加载失败，请检查 UMD 入口与 JSON 参数。'}
})();</script></body></html>`;
};
const Umd = ({
  bundle,
  css,
  settings = '{}',
  height = 180,
  materialName,
  materialVersion,
}: Props) => {
  const html = useMemo(
    () => (bundle ? buildMaterialDocument(bundle, settings, css) : ''),
    [bundle, settings, css],
  );
  if (!bundle)
    return (
      <div className='rounded border border-dashed p-3 text-sm'>
        {materialName} · {materialVersion}
      </div>
    );
  return (
    <iframe
      sandbox='allow-scripts'
      referrerPolicy='no-referrer'
      title={materialName + '@' + materialVersion}
      style={{ width: '100%', height, border: 0, display: 'block' }}
      srcDoc={html}
    />
  );
};
export default Umd;
