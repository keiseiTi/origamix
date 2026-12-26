import { useBackendServices } from '@/services/context';
import { Button } from '@origamix/ui';
import { useEffect, useState } from 'react';
import { agentProgressEntry } from '@/features/page-agent/agent-chat-state';

const terminalLabels = new Map([
  ['run.completed', '处理完成'],
  ['run.failed', '处理失败'],
  ['run.cancelled', '处理已停止'],
  ['run.interrupted', '处理已中断'],
]);

type PageRunIdentity = {
  projectId: string;
  pageId: string;
  runId: string;
};

const PageRunProgress = ({ projectId, pageId, runId }: PageRunIdentity) => {
  const { subscribeAgentEvents } = useBackendServices();
  const [messages, setMessages] = useState<string[]>([]);
  const [terminal, setTerminal] = useState<string>();
  const [disconnected, setDisconnected] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let finished = false;
    const onDisconnect = () => {
      if (!finished) setDisconnected(true);
    };
    return subscribeAgentEvents(projectId, runId, {
      replayCompleted: true,
      onOpen: () => setDisconnected(false),
      onEvent: (event) => {
        if (event.pageId !== pageId) return;
        const outcome = terminalLabels.get(event.type);
        if (outcome) {
          finished = true;
          setTerminal(outcome);
          return;
        }
        const entry = agentProgressEntry(event);
        if (entry)
          setMessages((current) => (current.at(-1) === entry ? current : [...current, entry]));
      },
      onClose: onDisconnect,
      onError: onDisconnect,
    });
  }, [projectId, pageId, runId, attempt, subscribeAgentEvents]);

  return (
    <div className='mt-2 space-y-2 border-l border-border pl-3 text-xs text-muted-foreground'>
      {messages.length > 0 && (
        <ol className='max-h-48 space-y-1 overflow-y-auto' aria-label='页面 Agent 操作链路'>
          {messages.map((message, index) => (
            <li key={`${index}:${message}`} className='wrap-break-word'>
              {message}
            </li>
          ))}
        </ol>
      )}
      {terminal && (
        <p role='status'>
          {terminal}
          {!messages.length && '，详细操作记录已不可用。'}
        </p>
      )}
      {disconnected && !terminal && (
        <div className='flex flex-wrap items-center gap-2'>
          <p role='status'>进度连接已断开</p>
          <Button
            size='sm'
            variant='outline'
            onClick={() => {
              setDisconnected(false);
              setMessages([]);
              setAttempt((value) => value + 1);
            }}
          >
            重新连接
          </Button>
        </div>
      )}
      {!terminal && !disconnected && !messages.length && <p role='status'>正在读取页面执行进度…</p>}
    </div>
  );
};

export const ProjectPageAgentProgress = ({
  visible,
  ...identity
}: PageRunIdentity & { visible: boolean }) => {
  const [expanded, setExpanded] = useState(false);
  return (
    <details open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className='w-fit cursor-pointer rounded-sm py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring'>
        操作链路
      </summary>
      {expanded && visible && <PageRunProgress {...identity} />}
    </details>
  );
};
