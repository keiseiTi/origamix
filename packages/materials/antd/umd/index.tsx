import type { RuntimeMaterialProps } from '../../src/runtime-material';

// Editor and studio are trusted surfaces. Never resolve executable code here.
const CodePlaceholder = ({ materialName, materialVersion, height }: RuntimeMaterialProps) => (
  <div
    style={{ minHeight: Number(height) || 80 }}
    className='flex items-center justify-center rounded border border-dashed p-3 text-sm'
  >
    {String(materialName)} · {String(materialVersion)} · 设计预览
  </div>
);
export default CodePlaceholder;
