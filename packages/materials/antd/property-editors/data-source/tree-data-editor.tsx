import { Flag, type StructuredEditorProps, type RecordValue } from '../collection/structured-field';
import { Choice } from '@/editor-controls/choice';
import { validateAntdMaterialProps } from '../../validation';
import { useState } from 'react';
import {
  Button,
  Input,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@origamix/ui';

type Node = RecordValue & { children?: Node[] };

const nodeIssue = (nodes: Node[], kind: string): string => {
  for (const node of nodes) {
    const key = kind === 'tree' ? node.key : node.value;
    const title = node[kind === 'cascader' ? 'label' : 'title'];
    if (
      !['string', 'number'].includes(typeof key) ||
      key === '' ||
      typeof title !== 'string' ||
      !title.trim()
    )
      return '请填写节点文本和有效的文本或数字标识。';
    if (node.children) {
      const issue = nodeIssue(node.children, kind);
      if (issue) return issue;
    }
  }
  return '';
};

const Nodes = ({
  nodes,
  change,
  kind,
  prefix = '节点',
}: {
  nodes: Node[];
  change: (next: Node[]) => void;
  kind: string;
  prefix?: string;
}) => (
  <div className='space-y-2'>
    {nodes.map((node, index) => {
      const keyField = kind === 'tree' ? 'key' : 'value';
      const labelField = kind === 'cascader' ? 'label' : 'title';
      const update = (field: string, value: unknown) =>
        change(nodes.map((old, i) => (i === index ? { ...old, [field]: value } : old)));
      return (
        <fieldset key={index} className='min-w-0 space-y-2 rounded border border-border p-2'>
          <legend className='text-xs'>
            {prefix} {index + 1}
          </legend>
          <Input
            aria-label={`${prefix} ${index + 1} 文本`}
            value={String(node[labelField] ?? '')}
            onChange={(event) => update(labelField, event.target.value)}
          />
          <Choice
            label={`${prefix} ${index + 1} 标识类型`}
            value={typeof node[keyField] === 'number' ? 'number' : 'string'}
            options={[
              { value: 'string', label: '文本' },
              { value: 'number', label: '数字' },
            ]}
            onChange={(next) =>
              update(keyField, next === 'number' ? 0 : String(node[keyField] ?? ''))
            }
          />
          <Input
            aria-label={`${prefix} ${index + 1} 标识`}
            type={typeof node[keyField] === 'number' ? 'number' : 'text'}
            value={String(node[keyField] ?? '')}
            onChange={(event) =>
              update(
                keyField,
                typeof node[keyField] === 'number'
                  ? Number(event.target.value)
                  : event.target.value,
              )
            }
          />
          <Flag
            label={`${prefix} ${index + 1} 禁用`}
            checked={Boolean(node.disabled)}
            change={(next) => update('disabled', next)}
          />
          {kind === 'tree' && (
            <>
              <Flag
                label='允许选择'
                checked={node.selectable !== false}
                change={(next) => update('selectable', next)}
              />
              <Flag
                label='禁用复选框'
                checked={Boolean(node.disableCheckbox)}
                change={(next) => update('disableCheckbox', next)}
              />
            </>
          )}
          <Nodes
            nodes={node.children ?? []}
            kind={kind}
            prefix={`${prefix}${index + 1}子节点`}
            change={(next) => update('children', next)}
          />
          <div className='flex gap-1'>
            <Button
              size='sm'
              variant='outline'
              disabled={index === 0}
              onClick={() => {
                const next = [...nodes];
                [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
                change(next);
              }}
            >
              上移节点
            </Button>
            <Button
              size='sm'
              variant='outline'
              disabled={index === nodes.length - 1}
              onClick={() => {
                const next = [...nodes];
                [next[index + 1], next[index]] = [next[index]!, next[index + 1]!];
                change(next);
              }}
            >
              下移节点
            </Button>
            <Button
              size='sm'
              variant='outline'
              onClick={() => change(nodes.filter((_, i) => i !== index))}
            >
              删除节点
            </Button>
          </div>
        </fieldset>
      );
    })}
    <Button
      size='sm'
      variant='outline'
      onClick={() =>
        change([
          ...nodes,
          kind === 'tree'
            ? { title: '', key: '' }
            : kind === 'cascader'
              ? { label: '', value: '' }
              : { title: '', value: '' },
        ])
      }
    >
      添加{prefix}
    </Button>
  </div>
);
const NodeEditor = ({ value, onChange, kind }: { kind: string } & StructuredEditorProps) => {
  const [nodes, setNodes] = useState<Node[]>(() =>
    Array.isArray(value) ? structuredClone(value) : [],
  );
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setNodes(Array.isArray(value) ? structuredClone(value) : []);
        setError('');
        setOpen(next);
      }}
    >
      <p className='text-xs text-muted-foreground'>
        已配置 {Array.isArray(value) ? value.length : 0} 个根节点
      </p>
      <DialogTrigger render={<Button size='sm' variant='outline' disabled={!onChange} />}>
        配置节点
      </DialogTrigger>
      <DialogContent className='flex max-h-[85dvh] flex-col sm:max-w-3xl'>
        <DialogHeader>
          <DialogTitle>配置树节点</DialogTitle>
          <DialogDescription>编辑节点层级、文本和标识，确认后生效。</DialogDescription>
        </DialogHeader>
        <div className='min-h-0 overflow-auto'>
          <Nodes nodes={nodes} change={setNodes} kind={kind} />
        </div>
        {error && (
          <p role='alert' className='text-xs text-destructive'>
            {error}
          </p>
        )}
        <DialogFooter>
          <Button size='sm' variant='outline' onClick={() => setOpen(false)}>
            取消
          </Button>
          <Button
            size='sm'
            onClick={() => {
              const type =
                kind === 'tree' ? 'tree' : kind === 'cascader' ? 'cascader' : 'treeSelect';
              const field = kind === 'cascader' ? 'options' : 'treeData';
              const issue =
                nodeIssue(nodes, kind) ||
                validateAntdMaterialProps(type, { [field]: nodes })[0]?.message;
              if (issue) {
                setError(issue);
                return;
              }
              onChange?.(nodes);
              setOpen(false);
            }}
          >
            确定
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const TreeDataEditor = (props: StructuredEditorProps) => (
  <NodeEditor {...props} kind='tree' />
);
export const TreeSelectDataEditor = (props: StructuredEditorProps) => (
  <NodeEditor {...props} kind='treeSelect' />
);
export const CascaderDataEditor = (props: StructuredEditorProps) => (
  <NodeEditor {...props} kind='cascader' />
);

export const KeysEditor = ({ value, onChange, elementProps }: StructuredEditorProps) => {
  const keys: unknown[] = Array.isArray(value) ? value : [];
  const nodes: Node[] = [];
  const visit = (items: Node[]) =>
    items.forEach((node) => {
      nodes.push(node);
      visit(node.children ?? []);
    });
  visit(Array.isArray(elementProps?.treeData) ? (elementProps.treeData as Node[]) : []);
  return (
    <div className='space-y-2'>
      {!nodes.length && <p className='text-xs text-muted-foreground'>请先配置节点数据。</p>}
      {nodes.map((node) => (
        <Flag
          key={String(node.key)}
          label={String(node.title)}
          checked={keys.includes(node.key)}
          change={(checked) =>
            onChange?.(
              (checked ? [...keys, node.key] : keys.filter((key) => key !== node.key)).filter(
                (key) => nodes.some((node) => node.key === key),
              ),
            )
          }
        />
      ))}
      {keys.some((key) => !nodes.some((node) => node.key === key)) && (
        <p role='alert' className='text-xs text-destructive'>
          已有引用指向移除的节点，请重新选择。
        </p>
      )}
    </div>
  );
};
