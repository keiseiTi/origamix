const SchemaReference = ({
  materialName,
  materialVersion,
}: {
  materialName?: string;
  materialVersion?: string;
}) => (
  <div style={{ padding: 20, border: '1px dashed #8a94a8', borderRadius: 8 }}>
    Schema 引用 · {materialName} @{materialVersion} · 在预览中查看内容
  </div>
);
export default SchemaReference;
