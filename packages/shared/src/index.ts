export { createElementId } from './page/element-id.ts';
export { equalJson, isSafePropertyKey } from './json.ts';
export { compileJsonSchema } from './json-schema.ts';
export {
  CreateAgentRunRequestSchema,
  CreateAgentRunResponseSchema,
  ListConversationsResponseSchema,
  ListMessagesResponseSchema,
  GetPageAgentActivityResponseSchema,
  GetAgentRunResponseSchema,
  GetAgentRunRequestSchema,
  SubscribeAgentEventsRequestSchema,
  CancelAgentRunRequestSchema,
  CancelAgentRunResponseSchema,
  AgentErrorPayloadSchema,
} from './agent/agent-api.ts';
export type {
  CreateAgentRunRequest,
  CreateAgentRunResponse,
  ListConversationsResponse,
  ListMessagesResponse,
  GetPageAgentActivityResponse,
  GetAgentRunRequest,
  GetAgentRunResponse,
  SubscribeAgentEventsRequest,
  CancelAgentRunRequest,
  CancelAgentRunResponse,
  AgentErrorPayload,
} from './agent/agent-api.ts';

export {
  AgentEvaluationCaseResultSchema,
  AgentEvaluationReportSchema,
} from './agent/agent-evaluation.ts';
export type { AgentEvaluationCaseResult, AgentEvaluationReport } from './agent/agent-evaluation.ts';

export {
  AgentEventSchema,
  AgentProgressEventPayloadSchema,
  AgentRunCompletedEventPayloadSchema,
  AgentRunFailedEventPayloadSchema,
  WorkingCommittedEventPayloadSchema,
  AgentToolActivityEventPayloadSchema,
  ClarificationAvailableEventPayloadSchema,
} from './agent/agent-event.ts';
export type {
  AgentEvent,
  AgentProgressEventPayload,
  AgentRunCompletedEventPayload,
  AgentRunFailedEventPayload,
  WorkingCommittedEventPayload,
  AgentToolActivityEventPayload,
  ClarificationAvailableEventPayload,
} from './agent/agent-event.ts';

export {
  MessageContentBlockSchema,
  MessageContentSchema,
  AgentMessageSchema,
  ConversationSchema,
} from './agent/agent-message.ts';
export type {
  MessageContentBlock,
  MessageContent,
  AgentMessage,
  Conversation,
} from './agent/agent-message.ts';

export {
  ClarificationCandidateSchema,
  CompletePageRunInputSchema,
  CompletePageRunToolParametersSchema,
  PageAgentOutcomeSchema,
  ClarificationResultSchema,
  ClarificationSelectionSchema,
  OperationValidationFailureSchema,
} from './agent/agent-outcome.ts';
export type {
  ClarificationCandidate,
  CompletePageRunInput,
  PageAgentOutcome,
  ClarificationResult,
  ClarificationSelection,
  OperationValidationFailure,
} from './agent/agent-outcome.ts';

export {
  AgentRunKindSchema,
  isAgentCommitRetryBlocked,
  AgentRunStatusSchema,
  RunBudgetSchema,
  ToolPolicySchema,
  AgentRunSchema,
} from './agent/agent-run.ts';
export type {
  AgentRunKind,
  AgentRunStatus,
  RunBudget,
  ToolPolicy,
  AgentRun,
} from './agent/agent-run.ts';

export {
  AgentProtocolVersionSchema,
  AgentRunIdSchema,
  ConversationIdSchema,
  MessageIdSchema,
  PageIdSchema,
  RequestIdSchema,
  IsoDateTimeSchema,
} from './agent/agent-schema.ts';

export {
  validateAgentRun,
  validateRunBudget,
  validateToolPolicy,
  validateMessageContent,
  validateAgentMessage,
  validateAgentEvent,
  validateRuntimeDiagnostic,
  validateRuntimeRenderReport,
  validateRuntimeReportResult,
  validatePageRuntimeState,
  validateCreateAgentRunRequest,
  validateCreateAgentRunResponse,
  validateGetAgentRunRequest,
  validateGetAgentRunResponse,
  validateGetPageAgentActivityResponse,
  validateSubscribeAgentEventsRequest,
  validateCancelAgentRunRequest,
  validateCancelAgentRunResponse,
  validateAgentErrorPayload,
  validateListConversationsResponse,
  validateListMessagesResponse,
  validateAgentEvaluationReport,
  validateCompletePageRunInput,
  validatePageAgentOutcome,
  validateClarificationResult,
  validateOperationValidationFailure,
} from './agent/agent-validation.ts';
export type { AgentProtocolValidationResult } from './agent/agent-validation.ts';

export {
  RuntimeDiagnosticSchema,
  RuntimeRenderReportSchema,
  RuntimeReportResultSchema,
  PageRuntimeStateSchema,
} from './agent/runtime-report.ts';
export type {
  RuntimeDiagnostic,
  RuntimeRenderReport,
  RuntimeReportResult,
  PageRuntimeState,
} from './agent/runtime-report.ts';

export {
  FLOW_NODE_MANIFEST_VERSION,
  flowNodeManifests,
  flowNodeManifestCatalog,
  getFlowNodeManifest,
  isFlowNodeProps,
} from './flow/flow-node-manifest.ts';
export type {
  FlowNodeManifest,
  FlowNodeType,
  FlowNodeProps,
  RuntimeFlowNodeType,
} from './flow/flow-node-manifest.ts';

export {
  FlowIdSchema,
  PageFlowSchema,
  PageFlowNodeSchema,
  ElementEventBindingSchema,
} from './flow/flow-schema.ts';
export { validateFlowSemantics, type FlowSemanticError } from './flow/flow-validation.ts';
export type { PageFlow, PageFlowNode, ElementEventBinding } from './flow/flow-schema.ts';

export { HyperValueSchema, FunctionValueSchema, isHyperValue } from './flow/hyper-value.ts';
export type { HyperValue, FunctionValue } from './flow/hyper-value.ts';

export {
  MATERIAL_MANIFEST_FORMAT_VERSION,
  getMaterialDisplay,
  getMaterialValueProp,
} from './material/material-manifest.ts';
export type {
  MaterialRole,
  MaterialLayout,
  RuntimeMaterialMetadata,
  JsonSchema,
  MaterialContextEntry,
  MaterialManifest,
  ValidationMaterialManifest,
  MaterialManifestCatalog,
  AgentMaterialSummary,
} from './material/material-manifest.ts';

export {
  PageRecordSchema,
  CreatePageSchema,
  ApplyPageSchema,
  ReloadFromProjectSchema,
  type ReloadFromProjectRequest,
  SaveWorkingRevisionSchema,
  RestoreWorkingRevisionSchema,
  WorkingSchemaStateSchema,
  ApplyWorkingOperationsSchema,
  RevisionHistoryItemSchema,
  RevisionHistorySchema,
  PageApplyStateSchema,
  ApplyPageResultSchema,
  RenamePageSchema,
  isPageApplyState,
  isApplyPageResult,
} from './page/page-api.ts';
export type {
  PageRecord,
  PageApplyState,
  ApplyPageResult,
  RevisionHistoryItem,
  RevisionHistory,
} from './page/page-api.ts';

export {
  ElementIdSchema,
  RevisionIdSchema,
  PageElementSchema,
  PageSchema,
  getElementLabel,
  getAgentElementLabel,
  GlobalVariableSchema,
} from './page/page-schema.ts';
export type { OrigamixPageSchema, GlobalVariable } from './page/page-schema.ts';

export {
  validatePage,
  validateSchemaOperation,
  validateSchemaOperationBatch,
  isPageSchema,
} from './page/page-validation.ts';
export type {
  ValidationResult,
  SemanticError,
  PageValidationResult,
} from './page/page-validation.ts';

export {
  ChangeSourceSchema,
  AddElementOperationSchema,
  InsertSubtreeOperationSchema,
  RemoveElementOperationSchema,
  MoveElementOperationSchema,
  UpdateElementPropsOperationSchema,
  ReplaceElementOperationSchema,
  AddFlowOperationSchema,
  UpdateFlowOperationSchema,
  RemoveFlowOperationSchema,
  SetElementBindingsOperationSchema,
  SetElementEventBindingOperationSchema,
  RemoveElementEventBindingOperationSchema,
  UpdatePageContextOperationSchema,
  SchemaOperationSchema,
  EditorSchemaOperationSchema,
  SchemaOperationBatchSchema,
} from './page/schema-operation.ts';
export type {
  ChangeSource,
  SchemaOperation,
  WorkingSchemaOperation,
  SchemaOperationBatch,
} from './page/schema-operation.ts';

export {
  ProjectRecordSchema,
  ProjectWithPagesSchema,
  CreateProjectSchema,
  OpenProjectSchema,
  RenameProjectSchema,
} from './project/project-api.ts';
export type { ProjectWithPages, ProjectRecord, OpenProjectResult } from './project/project-api.ts';

export {
  ProjectPageManifestSchema,
  ProjectManifestSchema,
  TEMPLATE_PROJECT_ID,
  isProjectManifest,
} from './project/project-manifest.ts';
export type { ProjectPageManifest, ProjectManifest } from './project/project-manifest.ts';

export {
  VersionedStackReferenceSchema,
  ProjectStackSchema,
  BUILTIN_PROJECT_STACK,
  resolveProjectStack,
  validateResolvedProjectStack,
  projectStackCompatibilityIssue,
} from './project/project-stack.ts';
export type { ProjectStack } from './project/project-stack.ts';

export { ApiResultSchema, isApiResultEnvelope } from './transport/api-result.ts';
export type { ApiResult } from './transport/api-result.ts';

export { ModelSettingsInputSchema } from './transport/model-settings.ts';
export type {
  ModelSettingsInput,
  ModelProviderOption,
  ModelSettings,
} from './transport/model-settings.ts';

export type {
  BackendConnection,
  BackendStatus,
  DirectoryGrant,
  UserProfile,
  DesktopApi,
} from './transport/desktop-api.ts';

export {
  PreviewRenderDiagnosticSchema,
  PreviewRenderReportSchema,
  isPreviewRenderReport,
} from './transport/preview-message.ts';
export type {
  PreviewSnapshot,
  PreviewRenderDiagnostic,
  PreviewRenderReport,
} from './transport/preview-message.ts';

export {
  ORIGAMIX_VERSION,
  SCHEMA_VERSION,
  MATERIAL_CONTRACT_VERSION,
  SEMVER_PATTERN,
  isSemanticVersion,
  contractCompatibilityIssue,
} from './version.ts';

export {
  PagePreviewSnapshotSchema,
  isPagePreviewSnapshot,
  PagePreviewReportSchema,
  isPagePreviewReport,
} from './transport/page-preview.ts';
export type { PagePreviewSnapshot, PagePreviewReport } from './transport/page-preview.ts';

export { ProjectLayoutConfigSchema, isProjectLayoutEnabled } from './project/project-manifest.ts';

export { BlockDefinitionSchema, instantiateBlock } from './block/block.ts';
export type { BlockDefinition } from './block/block.ts';

export {
  ProjectRoutingSchema,
  isProjectRouting,
  InitialLayoutVariantSchema,
  DEFAULT_PROJECT_ROUTING,
} from './project/project-routing.ts';
export type { ProjectRouting, InitialLayoutVariant } from './project/project-routing.ts';

export {
  authenticatedHomePage,
  applicationPages,
  applicationAccess,
} from './project/application-pages.ts';

export {
  LayoutAssistantRequestSchema,
  LayoutAssistantResultSchema,
  applyLayoutOperations,
  isLayoutAssistantResult,
} from './project/layout-assistant.ts';
export type {
  LayoutAssistantRequest,
  LayoutAssistantResult,
  LayoutDraft,
} from './project/layout-assistant.ts';
export {
  ProjectShellSchema,
  ProjectMenuItemSchema,
  PROJECT_SETTINGS_AGENT_ACTIVE,
  ProjectSettingsUpdateSchema,
  defaultProjectShell,
  projectShellIssue,
} from './project/project-shell.ts';
export type {
  ProjectShell,
  ProjectMenuItem,
  ProjectSettings,
  ProjectSettingsUpdate,
} from './project/project-shell.ts';

export { isProjectLogo, readProjectShell } from './project/project-shell.ts';

export type {
  PageNavigationMetadata,
  ProjectNavigationInfo,
} from './project/project-navigation.ts';

export type { ProjectExportSnapshot, ProjectExportFile } from './project/project-export.ts';

export type {
  AgentUsageScope,
  AgentTokenUsage,
  AgentPageUsage,
  AgentUsageDay,
  AgentUsagePage,
  AgentUsageProject,
  AgentDailyUsage,
} from './agent/agent-usage.ts';
export type { RuntimeRepairEvidence } from './agent/runtime-repair.ts';

export { layoutIconNames, LayoutIconNameSchema } from './project/layout-icons.ts';
export type { LayoutIconName } from './project/layout-icons.ts';

export {
  ProjectAgentStartSchema,
  ProjectAgentPlanSchema,
  ProjectAgentResumeSchema,
  ProjectAgentDecisionSchema,
  isProjectAgentPlan,
  ProjectAgentResultSchema,
  ProjectAgentHistorySchema,
  ProjectAgentConversationQuerySchema,
  ProjectAgentRunQuerySchema,
  ProjectAgentClarificationSchema,
  ProjectAgentConfirmationSchema,
  ProjectAgentStepSchema,
  isProjectAgentResult,
  isProjectAgentRun,
  isProjectAgentRunList,
  isProjectAgentConversationList,
} from './project/project-agent.ts';
export type {
  ProjectAgentStart,
  ProjectAgentPlan,
  ProjectAgentResume,
  ProjectAgentDecision,
  ProjectAgentRun,
  ProjectAgentResult,
} from './project/project-agent.ts';
export {
  ApplicationConfigSchema,
  defaultApplicationConfig,
  applicationIssue,
  appDefaultValue,
  matchesAppType,
  type AppVariable,
  type ApplicationConfig,
} from './project/application.ts';
export {
  initializationDocument,
  initializationNodeTypes,
  initializationIssue,
  type Initialization,
} from './project/initialization.ts';
export {
  ApplicationPatchSchema,
  previewApplicationProposal,
  type ApplicationProposal,
} from './project/application-proposal.ts';

export {
  MaterialPackageSchema,
  isMaterialPackage,
  materialKey,
  schemaMaterial,
  resolveMaterial,
  type MaterialPackage,
  MaterialQuerySchema,
  type MaterialQuery,
  type MaterialList,
  type MaterialSummary,
} from './material/package.ts';
export { syncMaterialImports, materialImports } from './page/page-schema.ts';

export {
  resolveInstalledMaterials,
  expandMaterialReferences,
  validCodeSettings,
  resolvePageMaterials,
  resolveRuntimePage,
} from './material/package.ts';
export {
  ApiRequestReferenceSchema,
  ProjectApiDocumentSchema,
  isApiRequestReference,
  isProjectApiDocument,
  emptyProjectApi,
  type ApiRequestReference,
  type ProjectApiDocument,
  type ProjectApiOperation,
  type ApiImportPreview,
  type ApiReview,
  isApiSchema,
} from './project/api-catalog.ts';
export {
  MaterialInstanceReferenceSchema,
  type MaterialInstanceReference,
  MaterialImportSchema,
  type MaterialImport,
} from './page/page-schema.ts';

export {
  codeType,
  codeManifest,
  CodeContractSchema,
  type CodeContract,
} from './material/code-contract.ts';
export {
  ApiCenterProjectSchema,
  ApiScenarioSchema,
  ApiSnapshotSchema,
  ApiBindingDescriptionSchema,
  ApiExecutionManifestSchema,
  type ApiCenterProject,
  type ApiScenario,
  type ApiSnapshot,
  type ApiBindingDescription,
  type ApiExecutionManifest,
} from './api-center/contracts.ts';
export {
  ApiCallSchema,
  ApiCallResultSchema,
  apiCallIssue,
  type ApiCall,
  type ApiCallResult,
  type ApiCallIssue,
  type ApiCallLocation,
} from './api-center/call.ts';
export {
  isApiExecutionManifest,
  apiProjectionIssue,
  type ApiProjectionIssue,
} from './api-center/projections.ts';
export {
  ApiCenterCommands,
  type ScenarioScope,
  type ScenarioEdit,
  checkApiCenterResponse,
  type ApiExportRequest,
  type ApiChangeRequest,
  type ApiCenterResponse,
} from './api-center/commands.ts';
export { responseFields, resultUsages } from './api-center/outputs.ts';
