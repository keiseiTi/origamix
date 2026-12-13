import { equalJson, getElementLabel, type OrigamixPageSchema } from '@origamix/shared';
import { Button } from '@origamix/ui';
import { useMemo, useState } from 'react';

interface Change {
  label: string;
  before: unknown;
  after: unknown;
  kind: '新增' | '删除' | '修改';
}

const compareSchemas = (before: OrigamixPageSchema, after: OrigamixPageSchema) => {
  const changes: Change[] = [];
  const add = (label: string, left: unknown, right: unknown) => {
    if (equalJson(left, right)) return;
    changes.push({
      label,
      before: left,
      after: right,
      kind: left === undefined ? '新增' : right === undefined ? '删除' : '修改',
    });
  };
  const compareMap = (
    left: Record<string, unknown>,
    right: Record<string, unknown>,
    label: (id: string) => string,
  ) => {
    for (const id of new Set([...Object.keys(left), ...Object.keys(right)])) {
      add(
        label(id),
        Object.hasOwn(left, id) ? left[id] : undefined,
        Object.hasOwn(right, id) ? right[id] : undefined,
      );
    }
  };
  compareMap(before.elements, after.elements, (id) => {
    const element = Object.hasOwn(after.elements, id) ? after.elements[id] : before.elements[id];
    return `组件 · ${getElementLabel(id, element)} (${id})`;
  });
  compareMap(before.flows, after.flows, (id) => `流程 · ${id}`);
  add('根组件', before.layout.root, after.layout.root);
  compareMap(before.layout.structure, after.layout.structure, (id) => `子组件顺序 · ${id}`);
  add('事件绑定', before.bindElements, after.bindElements);
  add('全局变量', before.context.globalVariables, after.context.globalVariables);
  add('流程图布局', before.extensions.flowGraph, after.extensions.flowGraph);
  add('版本信息', before.extensions.origamix, after.extensions.origamix);
  return changes;
};

const ChangeDetails = ({ change }: { change: Change }) => {
  const [open, setOpen] = useState(false);
  return (
    <li className='border-t border-border'>
      <details onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className='cursor-pointer break-all rounded-sm py-2 hover:bg-muted focus-visible:outline-primary'>
          <span className='mr-2 font-medium'>{change.kind}</span>
          {change.label}
        </summary>
        {open &&
          (
            [
              ['变更前', change.before],
              ['变更后', change.after],
            ] as const
          ).map(
            ([label, value]) =>
              value !== undefined && (
                <div key={label} className='mb-2'>
                  <p className='text-muted-foreground'>{label}</p>
                  <pre className='mt-1 whitespace-pre-wrap break-all rounded bg-muted p-2'>
                    {JSON.stringify(value, null, 2)}
                  </pre>
                </div>
              ),
          )}
      </details>
    </li>
  );
};

export const SchemaChanges = ({
  before,
  after,
  title,
}: {
  before: OrigamixPageSchema;
  after: OrigamixPageSchema;
  title: string;
}) => {
  const changes = useMemo(() => compareSchemas(before, after), [before, after]);
  const [limit, setLimit] = useState(30);
  return (
    <section aria-label={title} className='min-w-0 text-xs text-foreground'>
      <h4 className='font-medium break-words'>{title}</h4>
      <p className='my-2 text-muted-foreground'>
        {changes.length
          ? (['新增', '删除', '修改'] as const)
              .map((kind) => kind + ' ' + changes.filter((change) => change.kind === kind).length)
              .join(' · ')
          : '内容相同'}
      </p>
      <ul>
        {changes.slice(0, limit).map((change) => (
          <ChangeDetails key={change.label} change={change} />
        ))}
      </ul>
      {changes.length > limit && (
        <Button variant='ghost' size='sm' onClick={() => setLimit((value) => value + 30)}>
          显示更多差异
        </Button>
      )}
    </section>
  );
};
