import { lazy, Suspense, useMemo, useState } from 'react';
import { Button } from '@origamix/ui';
import {
  initializationDocument,
  initializationIssue,
  type AppVariable,
  type Initialization,
} from '@origamix/shared';
import { FlowEditorSessionContext, type FlowEditorSession } from './flow-editor-context';
import { readGraph } from './flow-graph';

const Canvas = lazy(() => import('./index').then((module) => ({ default: module.FlowEditor })));
const target = { elementId: 'app', event: 'onInit', label: '初始化' };

export const ApplicationFlowEditor = ({
  initial,
  variables,
  theme,
  onConfirm,
  onCancel,
}: {
  initial?: Initialization;
  variables: readonly AppVariable[];
  theme: 'dark' | 'light';
  onConfirm: (init?: Initialization) => void;
  onCancel: () => void;
}) => {
  const [{ stack, index }, setHistory] = useState(() => ({
    stack: [initializationDocument(initial)],
    index: 0,
  }));
  const schema = stack[index]!;
  const issue = initializationIssue(
    { flow: schema.flows.onInit! },
    new Set(variables.map((item) => item.name)),
  );
  const session = useMemo<FlowEditorSession>(() => {
    const move = (delta: number) =>
      setHistory((current) => ({
        ...current,
        index: Math.max(0, Math.min(current.stack.length - 1, current.index + delta)),
      }));
    return {
      application: true,
      theme,
      schema,
      materials: [],
      catalog: [],
      pageNavigation: { pages: [], appVariables: variables },
      history: {
        canUndo: index > 0,
        canRedo: index < stack.length - 1,
        undo: () => move(-1),
        redo: () => move(1),
      },
      onChange: (next) => {
        setHistory((current) => {
          const stack = [...current.stack.slice(0, current.index + 1), next].slice(-101);
          return { stack, index: stack.length - 1 };
        });
        return next;
      },
    };
  }, [theme, schema, variables, index, stack.length]);
  return (
    <>
      <FlowEditorSessionContext.Provider value={session}>
        <Suspense fallback={<p role='status'>正在加载流程画布…</p>}>
          <Canvas target={target} onTargetChange={() => {}} />
        </Suspense>
      </FlowEditorSessionContext.Provider>
      <div className='flex items-center gap-2'>
        {initial && (
          <Button variant='outline' onClick={() => onConfirm()}>
            移除初始化流程
          </Button>
        )}
        <span role='status' className='flex-1 text-xs text-destructive'>
          {issue}
        </span>
        <Button variant='outline' onClick={onCancel}>
          取消
        </Button>
        <Button
          disabled={!!issue}
          onClick={() =>
            onConfirm({
              flow: schema.flows.onInit!,
              positions: readGraph(schema, target).nodes.map(({ id, x, y }) => ({ id, x, y })),
            })
          }
        >
          完成
        </Button>
      </div>
    </>
  );
};
