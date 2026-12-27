import { createProjectExecution, type ProjectAgentDependencies } from './project-execution';
import { createProjectStart } from './project-start';
import { createProjectResume } from './project-resume';
import { createProjectDecide } from './project-decide';
import { createProjectHistory } from './project-history';

export const createProjectAgentService = (dependencies: ProjectAgentDependencies) => {
  const execution = createProjectExecution(dependencies);
  const history = createProjectHistory(dependencies, execution);
  return {
    start: createProjectStart(dependencies, execution),
    resume: createProjectResume(dependencies, execution),
    decide: createProjectDecide(dependencies, execution),
    ...history,
    cancel: async (projectId: string, runId: string) => {
      const run = await history.getRun(projectId, runId);
      execution.cancelIfActive(projectId, runId);
      return run;
    },
    recover: () => dependencies.repository.recover(new Date().toISOString()),
    shutdown: execution.shutdown,
    withIdleProject: execution.withIdleProject,
  };
};

export type ProjectAgentService = ReturnType<typeof createProjectAgentService>;
