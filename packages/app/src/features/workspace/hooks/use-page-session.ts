import { useCallback, useState } from 'react';
import { useAgentChat } from '@/features/page-agent/use-agent-chat';
import { useWorkingDraft } from '@/features/editor/use-working-draft';
import { useEditorMaterials } from '@/materials/use-editor-materials';
import { usePageApplyState } from './use-page-apply-state';

export const derivePageCapabilities = ({
  agentActivity,
  applyStatus,
  hasLocalEdits = false,
}: {
  hasLocalEdits?: boolean;
  agentActivity: 'unknown' | 'idle' | 'running';
  applyStatus: ReturnType<typeof usePageApplyState>['applyStatus'];
}) => {
  const agentIdle = agentActivity === 'idle';
  return {
    canEdit: agentIdle,
    canApply:
      agentIdle && (applyStatus === 'saved_pending_apply' || applyStatus === 'result_pending'),
    canSaveVersion: agentIdle && (hasLocalEdits || applyStatus === 'draft_unsaved'),
    canReload: agentIdle,
    agentChecking: agentActivity === 'unknown',
  };
};

export const usePageSession = ({
  projectId,
  pageId,
  active,
  editing,
  exportsZip,
}: {
  projectId: string;
  pageId: string;
  active: boolean;
  editing: boolean;
  exportsZip: boolean;
}) => {
  const materials = useEditorMaterials(projectId, editing);
  const [refresh, setRefresh] = useState<{
    signal: number | symbol | null;
    agentVersion: number | null;
  }>({ signal: null, agentVersion: null });
  const [observedWorkingVersion, setObservedWorkingVersion] = useState(0);
  const [visualCommit, setVisualCommit] = useState<{ version: number; dirty: boolean }>();
  const visualWorkingVersion = visualCommit?.version ?? 0;
  const observeWorking = useCallback(
    (version: number) => setObservedWorkingVersion((current) => Math.max(current, version)),
    [],
  );
  const confirmedWorkingVersion = Math.max(
    observedWorkingVersion,
    visualWorkingVersion,
    refresh.agentVersion ?? 0,
    typeof refresh.signal === 'number' ? refresh.signal : 0,
  );
  const agent = useAgentChat(projectId, pageId, {
    active,
    workingVersion: confirmedWorkingVersion || undefined,
  });
  const agentVersion =
    Math.max(agent.committedWorkingVersion ?? 0, agent.sharedWorkingVersion ?? 0) || null;
  // Consume committed changes in the same render that unlocks the editor.
  // A later non-writing Run must not invalidate the loaded schema.
  if (agentVersion !== null && agentVersion > (refresh.agentVersion ?? 0))
    setRefresh({
      signal:
        typeof refresh.signal === 'number' ? Math.max(refresh.signal, agentVersion) : agentVersion,
      agentVersion,
    });

  const working = useWorkingDraft(
    projectId,
    pageId,
    agent.activity !== 'idle',
    (version, result) =>
      setVisualCommit({ version, dirty: result.workingHash !== result.savedSchemaHash }),
    editing && Boolean(materials.registration),
    refresh.signal,
  );

  const pageApply = usePageApplyState({
    projectId,
    pageId,
    externalWorkingChange: refresh.signal,
    visualWorkingVersion: exportsZip ? 0 : visualWorkingVersion,
    visualCommit,
    active,
    exportsZip,
    working,
    onWorkingObserved: observeWorking,
    onSchemaCommitted: (signal) => setRefresh((current) => ({ ...current, signal })),
  });

  return {
    working,
    materials,
    pageApply,
    agent,
    externalWorkingChange: refresh.signal,
    capabilities: derivePageCapabilities({
      agentActivity: agent.activity,
      applyStatus: pageApply.applyStatus,
      hasLocalEdits: working.hasLocalEdits,
    }),
  };
};
