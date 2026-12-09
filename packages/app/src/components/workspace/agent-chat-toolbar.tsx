import { ToolbarIconButton } from './toolbar/toolbar-icon-button';
import { MessageSquarePlus } from 'lucide-react';
import type { AgentChatSession } from '@/components/agent-chat/use-agent-chat';
import { ConversationHistoryDialog } from '@/components/agent-chat/conversation-history-dialog';
import { PageToolbarShell, type PageToolbarSharedProps } from './page-toolbar';

export const AgentChatToolbar = ({
  agent,
  ...props
}: PageToolbarSharedProps & {
  agent: Pick<AgentChatSession, 'activity' | 'conversationId' | 'selectConversation'>;
}) => (
  <PageToolbarShell
    {...props}
    navigation='edit'
    actions={
      <>
        <ToolbarIconButton
          label='新建对话'
          tooltip={agent.activity === 'idle' ? '新建对话' : '新建对话 · 当前暂不可用'}
          disabled={agent.activity !== 'idle'}
          onClick={() => agent.selectConversation(null)}
        >
          <MessageSquarePlus size={16} />
        </ToolbarIconButton>
        <ConversationHistoryDialog
          active={props.active}
          projectId={props.projectId}
          pageId={props.pageId}
          agent={agent}
        />
      </>
    }
  />
);
