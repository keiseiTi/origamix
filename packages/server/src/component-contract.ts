export interface ComponentOrigin {
  projectId: string;
  pageId: string;
  runId: string;
  conversationId: string;
  baseWorkingVersion: number;
}
export type ComponentDraftProvider = (
  origin: ComponentOrigin,
  prompt: string,
  signal: AbortSignal,
) => Promise<{ id: string; name: string; version: string }>;
