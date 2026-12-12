import { retainWorkingFixture } from '../helpers/retain-working-fixture';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationDatabase } from '@/database/database';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { ProjectService } from '@/projects/desktop/project-service';
import { ProjectApplyService } from '@/schema/project-apply-service';
import {
  applyWorkingSchemaOperations,
  fileSchemaPageResolver,
  getWorkingSchemaState,
} from '@/schema/schema-service';
import { AgentRunRepository } from '@/agent/persistence/run-repository';
import { AgentRunService } from '@/agent/page/run-service';
import { ConversationRepository } from '@/conversations/conversation-repository';
import { ConversationService } from '@/conversations/conversation-service';
import { recoverAgentRunsOnStartup } from '@/agent/page/run-recovery';
import { createLogger } from '@/logging/logger';
import { createPageAgentRuntime } from '@/agent/page/page-agent-runtime';
import { DEFAULT_AGENT_RUN_BUDGET } from '@/agent/model/run-budget';
import { FakeAgentEngine } from '../fixtures/fake-agent-engine';
import { RuntimeDiagnosticCache } from '@/diagnostics/diagnostic-cache';
import { RuntimeDiagnosticService } from '@/diagnostics/diagnostic-service';
import { createCompletePageRunTool } from '@/agent/tools/complete-page-run';
import { loadProjectMaterials } from '@/projects/desktop/load-project-materials';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

const setup = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'origamix-agent-receipt-'));
  directories.push(directory);
  const database = new ApplicationDatabase(':memory:');
  const projects = new ProjectRepository(database);
  const projectService = new ProjectService(
    projects,
    fileURLToPath(new URL('../../../template', import.meta.url)),
    new ProjectApplyService(projects),
  );
  projectService.registerGrant('grant', directory);
  const project = await projectService.createProject({
    directoryGrantId: 'grant',
    name: 'Receipt',
    code: 'receipt',
  });
  const page = await projectService.createPage(project.id, { name: 'Home', slug: 'home' });
  const pageRef = {
    projectPath: project.path,
    pageId: page.id,
    slug: page.slug,
    relativePath: page.relativePath,
  };
  const runs = new AgentRunRepository(database);
  const messages = new ConversationRepository(database);
  const conversations = new ConversationService(database, projects, messages, runs);
  return { database, projects, project, page, pageRef, runs, conversations, messages };
};

const startApplyingRun = async (
  fixture: Awaited<ReturnType<typeof setup>>,
  requestId: string,
  submit = true,
) => {
  const current = await getWorkingSchemaState(fixture.pageRef);
  const operationDigest = `${requestId}-digest`;
  const started = fixture.conversations.startRun({
    projectId: fixture.project.id,
    pageId: fixture.page.id,
    clientRequestId: requestId,
    baseWorkingVersion: current.workingVersion,
    content: { version: '1', blocks: [{ type: 'text', text: '修改页面' }] },
    modelRef: 'deepseek/deepseek-flash',
    runKind: 'page_assistant',
    budget: {
      maxModelCalls: 2,
      maxToolCalls: 2,
      maxOutputTokens: 100,
      maxDurationMs: 10_000,
      maxSchemaBytes: 10_000,
      maxRepairAttempts: 1,
    },
    promptVersion: '1',
    policyVersion: '1',
    toolsetVersion: '1',
    materialManifestVersion: 'official-antd@1.0.0',
  });
  const service = new AgentRunService(fixture.runs);
  await service.transition(started.run.id, 'preparing');
  await service.transition(started.run.id, 'reasoning');
  await service.transition(started.run.id, 'reading');
  if (!submit) return { run: started.run, current, operationDigest };
  await service.transition(started.run.id, 'deciding', {
    outcomeJson: {
      outcome: 'apply_changes',
      operations: [],
      response: '页面已经完成修改。',
    },
    operationCount: 1,
    operationDigest,
  });
  await service.transition(started.run.id, 'validating');
  return { run: started.run, current, operationDigest };
};

describe('Agent Working commit receipt recovery', () => {
  it('rejects an oversized final Schema before preparing a receipt even when the Operation List is small', async () => {
    const fixture = await setup();
    try {
      const started = await startApplyingRun(fixture, 'schema-size', false);
      const tool = createCompletePageRunTool(
        {
          projects: fixture.projects,
          runs: fixture.runs,
          runService: new AgentRunService(fixture.runs),
          loadMaterials: loadProjectMaterials,
        },
        {
          runId: started.run.id,
          messageId: started.run.userMessageId,
          projectId: fixture.project.id,
          pageId: fixture.page.id,
          baseWorkingVersion: started.current.workingVersion,
          maxSchemaBytes: Buffer.byteLength(JSON.stringify(started.current.schema)) - 1,
          maxOperationBytes: 1024,
          maxRepairAttempts: 1,
        },
      );
      await expect(
        tool.execute(
          {
            outcome: 'apply_changes',
            response: 'update',
            operations: [
              {
                operation: 'updateElementProps',
                elementId: started.current.schema.layout.root,
                set: { padding: 22 },
              },
            ],
          },
          new AbortController().signal,
        ),
      ).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED' });
      expect(await getWorkingSchemaState(fixture.pageRef)).toEqual(started.current);
    } finally {
      fixture.database.close();
    }
  });
  it('completes from the Working receipt when the live Run result write fails', async () => {
    const fixture = await setup();
    try {
      const before = await getWorkingSchemaState(fixture.pageRef);
      const engine = new FakeAgentEngine(async (request) => {
        const tool = request.tools!.find(({ name }) => name === 'complete_page_run')!;
        const input = {
          outcome: 'apply_changes',
          response: '已修改页面内边距。',
          answeredQuestion: true,
          operations: [
            {
              operation: 'updateElementProps',
              elementId: before.schema.layout.root,
              set: { padding: 24 },
            },
          ],
        };
        const event = { toolCallId: 'terminal', toolName: tool.name };
        await request.onEvent?.({ ...event, type: 'tool_start', input });
        await tool.execute(input, request.signal!);
        throw new Error('expected the injected Run write failure');
      });
      const modelRun = vi.spyOn(engine, 'run');
      const agent = createPageAgentRuntime({
        projects: fixture.projects,
        resolvePage: fileSchemaPageResolver(fixture.projects),
        runs: fixture.runs,
        conversations: fixture.conversations,
        history: fixture.messages,
        diagnostics: new RuntimeDiagnosticService(
          fixture.projects,
          new RuntimeDiagnosticCache(),
          () => getWorkingSchemaState(fixture.pageRef),
        ),
        engine,
        budget: DEFAULT_AGENT_RUN_BUDGET,
        recordReportedUsage: undefined,
        audit: () => undefined,
      });
      vi.spyOn(agent.http.runs, 'recordWorkingCommit').mockRejectedValueOnce(
        new Error('simulated Run result write failure'),
      );
      const input = {
        version: '1' as const,
        projectId: fixture.project.id,
        pageId: fixture.page.id,
        baseWorkingVersion: before.workingVersion,
        clientRequestId: 'working-commit-recovery',
        content: {
          version: '1' as const,
          blocks: [{ type: 'text' as const, text: '修改内边距并解释' }],
        },
      };
      const started = await agent.http.service.start(input);
      const result = await started.completion;
      const after = await getWorkingSchemaState(fixture.pageRef);
      expect(after.workingVersion).toBe(before.workingVersion + 1);
      expect(after.revisionId).toBe(before.revisionId);
      expect(result).toMatchObject({
        status: 'completed',
        outcome: 'changed_and_answered',
        text: '已修改页面内边距。',
      });
      const durableRun = fixture.runs.get(started.run.id);
      expect(durableRun).toMatchObject({
        status: 'completed',
        recoveredCommit: true,
        resultWorkingHash: after.workingHash,
        resultWorkingVersion: after.workingVersion,
      });
      expect(durableRun?.outcomeJson).toEqual({
        outcome: 'apply_changes',
        answeredQuestion: true,
        response: '已修改页面内边距。',
      });
      await expect(agent.http.service.start(input)).resolves.toMatchObject({
        run: { id: started.run.id },
      });
      expect(modelRun).toHaveBeenCalledTimes(1);
      expect(
        fixture.conversations.history(fixture.project.id, fixture.page.id, started.conversationId),
      ).toContainEqual(expect.objectContaining({ role: 'assistant', status: 'completed' }));
    } finally {
      fixture.database.close();
    }
  });

  it('recovers a Working write completed before the Run result was persisted', async () => {
    const fixture = await setup();
    try {
      const started = await startApplyingRun(fixture, 'committed-before-db');
      const committed = await applyWorkingSchemaOperations(
        fixture.pageRef,
        {
          baseWorkingVersion: started.current.workingVersion,
          operations: [
            {
              operation: 'updateElementProps',
              elementId: started.current.schema.layout.root,
              set: { padding: 24 },
            },
          ],
        },
        {
          agentCommit: {
            runId: started.run.id,
            projectId: fixture.project.id,
            operationDigest: started.operationDigest,
          },
        },
      );
      const logLines: string[] = [];
      const logger = createLogger('desktop', 'restarted-instance', {
        write: (line) => logLines.push(line),
      });
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await recoverAgentRunsOnStartup(
          fixture.runs,
          fixture.projects,
          fixture.conversations,
          undefined,
          logger,
        );
      }
      expect(logLines.map((line) => JSON.parse(line) as unknown)).toEqual([
        expect.objectContaining({
          event: 'agent.run.recovered',
          runId: started.run.id,
          serviceInstanceId: 'restarted-instance',
          recoveredCommit: true,
          resultWorkingVersion: committed.workingVersion,
        }),
      ]);
      expect(fixture.runs.get(started.run.id)).toMatchObject({
        status: 'completed',
        outcome: 'changed',
        resultWorkingVersion: committed.workingVersion,
        resultWorkingHash: committed.workingHash,
      });
      expect(
        fixture.conversations
          .history(fixture.project.id, fixture.page.id, started.run.conversationId)
          .find(({ role }) => role === 'assistant'),
      ).toMatchObject({
        status: 'completed',
        content: { blocks: [{ type: 'text', text: '页面已经完成修改。' }] },
      });
      expect(
        fixture.conversations
          .history(fixture.project.id, fixture.page.id, started.run.conversationId)
          .filter(({ role }) => role === 'assistant'),
      ).toHaveLength(1);
    } finally {
      fixture.database.close();
    }
  });

  it('fails closed when the receipt no longer matches the current Working state', async () => {
    const fixture = await setup();
    try {
      const started = await startApplyingRun(fixture, 'receipt-conflict');
      const committed = await applyWorkingSchemaOperations(
        fixture.pageRef,
        {
          baseWorkingVersion: started.current.workingVersion,
          operations: [
            {
              operation: 'updateElementProps',
              elementId: started.current.schema.layout.root,
              set: { padding: 40 },
            },
          ],
        },
        {
          agentCommit: {
            runId: started.run.id,
            projectId: fixture.project.id,
            operationDigest: started.operationDigest,
          },
        },
      );
      await retainWorkingFixture(fixture.pageRef, {
        baseWorkingVersion: committed.workingVersion,
        schema: {
          ...committed.schema,
          elements: {
            ...committed.schema.elements,
            [committed.schema.layout.root]: {
              ...committed.schema.elements[committed.schema.layout.root]!,
              props: {
                ...committed.schema.elements[committed.schema.layout.root]!.props,
                padding: 48,
              },
            },
          },
        },
      });
      await recoverAgentRunsOnStartup(fixture.runs, fixture.projects, fixture.conversations);
      expect(fixture.runs.get(started.run.id)).toMatchObject({
        status: 'failed',
        errorCode: 'AGENT_COMMIT_RECOVERY_CONFLICT',
      });
    } finally {
      fixture.database.close();
    }
  });

  it('rechecks an unreadable receipt on the next startup without replaying the edit', async () => {
    const fixture = await setup();
    try {
      const started = await startApplyingRun(fixture, 'unreadable-receipt');
      const receipts = join(
        fixture.project.path,
        '.origamix',
        'pages',
        fixture.page.id,
        'agent-commits',
      );
      await mkdir(receipts, { recursive: true });
      await writeFile(join(receipts, `${started.run.id}.json`), '{');

      await recoverAgentRunsOnStartup(
        fixture.runs,
        fixture.projects,
        fixture.conversations,
        fileSchemaPageResolver(fixture.projects),
      );
      expect(fixture.runs.get(started.run.id)).toMatchObject({
        status: 'failed',
        errorCode: 'WORKING_COMMIT_UNCONFIRMED',
      });
      expect(await getWorkingSchemaState(fixture.pageRef)).toEqual(started.current);

      await rm(join(receipts, `${started.run.id}.json`));
      await recoverAgentRunsOnStartup(fixture.runs, fixture.projects, fixture.conversations);
      expect(fixture.runs.get(started.run.id)).toMatchObject({
        status: 'interrupted',
        errorCode: 'PROCESS_INTERRUPTED',
      });
      expect(await getWorkingSchemaState(fixture.pageRef)).toEqual(started.current);
    } finally {
      fixture.database.close();
    }
  });

  it('interrupts without mutation when failure occurs after receipt preparation', async () => {
    const fixture = await setup();
    try {
      const started = await startApplyingRun(fixture, 'prepared-only');
      await expect(
        applyWorkingSchemaOperations(
          fixture.pageRef,
          {
            baseWorkingVersion: started.current.workingVersion,
            operations: [
              {
                operation: 'updateElementProps',
                elementId: started.current.schema.layout.root,
                set: { padding: 32 },
              },
            ],
          },
          {
            agentCommit: {
              runId: started.run.id,
              projectId: fixture.project.id,
              operationDigest: started.operationDigest,
            },
            afterWorkingStage: (stage) => {
              if (stage === 'receipt_prepared') throw new Error('simulated interruption');
            },
          },
        ),
      ).rejects.toMatchObject({ cause: new Error('simulated interruption') });
      await recoverAgentRunsOnStartup(fixture.runs, fixture.projects, fixture.conversations);
      expect(fixture.runs.get(started.run.id)).toMatchObject({
        status: 'interrupted',
        errorCode: 'PROCESS_INTERRUPTED',
      });
      expect((await getWorkingSchemaState(fixture.pageRef)).workingVersion).toBe(
        started.current.workingVersion,
      );
    } finally {
      fixture.database.close();
    }
  });
});
