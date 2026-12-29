import { errorMessage } from '@/lib/error-message';
import { useBackendServices } from '@/services/context';
import { useState, useRef } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@origamix/ui';
import { type ChangeTarget } from '@/services/schema';
import { SchemaChanges } from '../history/schema-changes';

export type UndoChange = (conversationId: string, runId: string, version: number) => Promise<void>;
export const AgentChangeDialog = ({
  scope,
  onUndo,
  disabled,
}: {
  scope: ChangeTarget;
  onUndo: UndoChange;
  disabled: boolean;
}) => {
  const { schemaService } = useBackendServices();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Awaited<ReturnType<typeof schemaService.agentChange>>>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const generation = useRef(0);
  const pending = useRef(false);

  const show = async () => {
    const attempt = ++generation.current;
    setOpen(true);
    setData(undefined);
    setNotice('');
    setConfirm(false);
    try {
      const result = await schemaService.agentChange(scope);
      if (attempt === generation.current) setData(result);
    } catch (e) {
      if (attempt === generation.current) setNotice(errorMessage(e, '无法读取修改记录'));
    }
  };

  const undo = async () => {
    if (!data?.canUndo || disabled || pending.current) return;
    if (!confirm) {
      setConfirm(true);
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      await onUndo(scope.conversationId, scope.runId, data.workingVersion);
      setNotice('已撤销，修改前的内容已恢复为草稿。');
    } catch (e) {
      setNotice(errorMessage(e, '撤销结果待核实，请刷新草稿。'));
    } finally {
      pending.current = false;
      setBusy(false);
      setConfirm(false);
      setData(undefined);
    }
  };

  return (
    <>
      <Button size='sm' variant='ghost' onClick={() => void show()}>
        查看修改记录
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!busy) setOpen(v);
        }}
      >
        <DialogContent className='flex max-h-[85dvh] flex-col sm:max-w-2xl'>
          <DialogHeader>
            <DialogTitle>AI 修改记录</DialogTitle>
            <DialogDescription>
              仅能撤销仍是当前草稿的修改。撤销不会保存版本或应用到项目。
            </DialogDescription>
          </DialogHeader>
          <div className='min-h-0 overflow-auto'>
            {notice ? (
              <p role='status'>{notice}</p>
            ) : data ? (
              <SchemaChanges {...data} title='运行前 → 运行后' />
            ) : (
              <p role='status'>正在读取修改记录…</p>
            )}
          </div>
          {data && !data.canUndo && (
            <p className='text-sm text-muted-foreground'>草稿已变化，仅可查看。</p>
          )}
          {confirm && <p role='alert'>确认用运行前的内容替换当前草稿？</p>}
          <DialogFooter>
            <Button variant='outline' disabled={busy} onClick={() => setOpen(false)}>
              {confirm ? '取消' : '关闭'}
            </Button>
            {data?.canUndo && (
              <Button disabled={disabled || busy} onClick={() => void undo()}>
                {busy ? '撤销中…' : confirm ? '确认撤销' : '撤销本次修改'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
