import { createEditorElementId } from '../../schema/create-editor-element-id';
import { nanoid } from 'nanoid';
import { useMemo, useState } from 'react';
import {
  Button,
  Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@origamix/ui';
import type { EditorBlock, BlockField } from '../../interfaces/editor';
import { FlowSelect } from '../../flow-editor/flow-select';
import { instantiateBlock } from '@origamix/shared';
import { useEditorStore } from '../../session/editor-context';
import { Draggable } from '../canvas/canvas-drag-controls';

const BlockItem = ({ block }: { block: EditorBlock }) => {
  const materials = useEditorStore((state) => state.materials);
  const schema = useEditorStore((state) => state.schema);
  const active = useEditorStore((state) => state.activeElement);
  const setSchema = useEditorStore((state) => state.setSchema);
  const readOnly = useEditorStore((state) => state.readOnly);
  const [open, setOpen] = useState(false);
  const [parameters, setParameters] = useState<Record<string, string>>(
    () => block.configure?.defaults ?? {},
  );
  const [error, setError] = useState<string | null>(null);
  const fields: BlockField[] = block.configure?.fields(parameters) ?? block.parameters;
  const ready = fields.every((field) => field.optional || parameters[field.name]?.trim());
  const prepared = useMemo(() => {
    if (!ready) return {};
    try {
      return { definition: block.configure?.build(parameters) ?? block };
    } catch (reason) {
      return { issue: reason instanceof Error ? reason.message : '模块配置无效' };
    }
  }, [block, parameters, ready]);
  const template = prepared.definition?.schema ?? block.schema;
  const root = materials.find(
    (item) => item.type === template.elements[template.layout.root]?.type,
  );
  if (!root) return null;
  const update = (name: string, value: string) => {
    setError(null);
    setParameters((previous) => ({ ...previous, [name]: value }));
  };
  const { definition, issue } = prepared;
  const insert = () => {
    if (!definition || readOnly) return;
    try {
      const parentId =
        root.editorConfig?.presentation !== 'overlay' && active?.material.acceptsChildren
          ? active.id
          : schema.layout.root;
      const parent = schema.elements[parentId];
      if (!parent || (root.dropTypes && !root.dropTypes.includes(parent.type)))
        throw new Error('请先选择允许放置该模块的容器');
      const result = instantiateBlock({
        block: definition,
        parameters,
        schema,
        parentId,
        createId: () => `element-${nanoid()}`,
        createElementId: createEditorElementId,
      });
      setSchema(result.schema, { source: 'panel' });
      setOpen(false);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '插入失败，草稿已保留');
    }
  };
  return (
    <div className='space-y-2 rounded border border-border p-3'>
      {definition && !readOnly ? (
        <Draggable material={{ ...root, title: block.title, block: { definition, parameters } }}>
          <div className='cursor-grab rounded bg-muted p-2 text-sm'>{block.title} · 拖入画布</div>
        </Draggable>
      ) : (
        <div className='text-sm font-medium'>{block.title}</div>
      )}
      <p className='text-xs text-muted-foreground'>{block.description}</p>
      <Button size='sm' variant='outline' disabled={readOnly} onClick={() => setOpen(true)}>
        配置并插入
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{block.title}</DialogTitle>
            <DialogDescription>
              {block.description} 插入后可分别编辑元素和事件逻辑。
            </DialogDescription>
          </DialogHeader>
          <div className='grid max-h-[55vh] gap-4 overflow-y-auto p-1'>
            {fields.map(({ name, label, options, optional }) => (
              <label className='grid gap-2 text-sm' key={name}>
                {label}
                {optional && '（可选）'}
                {options ? (
                  <FlowSelect
                    label={label}
                    options={options}
                    value={parameters[name] ?? ''}
                    onChange={(value) => update(name, value)}
                  />
                ) : (
                  <Input
                    value={parameters[name] ?? ''}
                    onChange={(event) => update(name, event.target.value)}
                  />
                )}
              </label>
            ))}
          </div>
          {(error || issue) && (
            <p role='alert' className='text-sm text-destructive'>
              {error || issue}
            </p>
          )}
          <DialogFooter>
            <Button variant='outline' onClick={() => setOpen(false)}>
              关闭
            </Button>
            <Button disabled={!definition || readOnly} onClick={insert}>
              插入当前容器
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
export const BlockPanel = () => {
  const blocks = useEditorStore((state) => state.blocks);
  return (
    <div className='h-full space-y-3 overflow-auto p-3' aria-label='组合模块'>
      {blocks.length ? (
        blocks.map((block) => <BlockItem key={block.id} block={block} />)
      ) : (
        <p className='text-xs text-muted-foreground'>当前编辑目标没有可用的组合模块</p>
      )}
    </div>
  );
};
