import { reviewApiDraft } from '@/projects/shared/api-draft-review';
import { expect, it } from 'vitest';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { Check } from '@sinclair/typebox/value';
import {
  ApiCenterProjectSchema,
  ApiScenarioSchema,
  ApiCallResultSchema,
  apiCallIssue,
  apiProjectionIssue,
} from '@origamix/shared';
import { patientContracts, patientSpec } from '../fixtures/api-center/pagination';
import { patientServices } from '../fixtures/patients';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDesktopSnapshot } from '@/projects/desktop/load-project-api';

const page = { scope: 'page', flowId: 'query', nodeId: 'list' } as const;

it.each([1, 2] as const)(
  'traces patient revision %i from a page to the source and checks both wire responses',
  async (revision) => {
    const { node, project, snapshot, bindings, manifest, scenario, request, result, tableValue } =
      patientContracts(revision);
    expect(Check(ApiCenterProjectSchema, project)).toBe(true);
    expect(Check(ApiScenarioSchema, scenario)).toBe(true);
    expect(apiProjectionIssue(snapshot, bindings, manifest)).toBeNull();
    expect(apiCallIssue(node.props, page, bindings)).toBeNull();

    const installed = snapshot.services[0]!;
    const copy = installed.operations.find((o) => o.apiId === node.props.apiId)!;
    const service = project.services.find((s) => s.serviceId === installed.source?.serviceId)!;
    expect(installed.source).toMatchObject({
      workspaceId: project.workspaceId,
      apiProjectId: project.apiProjectId,
      revision,
    });
    const source = service.operations.find((o) => o.operationKey === copy.operationKey)!;
    expect(source).toMatchObject({
      pointer: '/paths/~1patients/get',
      modelIds: [service.models[0]!.modelId],
    });
    expect(source.contractDigest).toBe(copy.contractDigest);
    expect(scenario.contractDigest).toBe(copy.contractDigest);
    const spec = patientSpec(revision);
    expect(service.document).toEqual(spec);
    const list = spec.paths['/patients'].get;
    const ajv = new Ajv2020().addKeyword('components');
    const checkResponse = (status: '200' | '400' | '401', value: unknown) => {
      const { schema } = list.responses[status].content['application/json'];
      // Keep local component pointers intact when validating just the response schema.
      expect(ajv.validate({ ...schema, components: spec.components }, value)).toBe(true);
    };
    const plan = manifest.operations[0]!;
    expect(plan.parameters[0]).toMatchObject({ name: list.parameters[0].name, required: true });
    const url = new URL(plan.path, manifest.services[0]!.endpoints[0]!.baseUrl);
    url.searchParams.set(plan.parameters[0]!.name, '2');
    expect({ method: plan.method, url: url.href }).toEqual(request);
    const { clinic, users } = patientServices(revision);
    const login = await users(
      new Request(new URL('/login', url), {
        method: 'POST',
        body: JSON.stringify({ user: 'alice' }),
      }),
    );
    const headers = { authorization: 'Bearer ' + (await login.json()).data.token };
    const response = await clinic(new Request(url, { method: plan.method, headers }));
    const wire = await response.json();
    if (scenario.outcome.kind !== 'response') throw Error('Expected response fixture');
    expect(response.status).toBe(scenario.outcome.status);
    expect(response.headers.get('content-type')).toContain(scenario.outcome.mediaType);
    expect(wire).toEqual(JSON.parse(scenario.outcome.body!));
    checkResponse('200', wire);
    expect(Check(ApiCallResultSchema, result)).toBe(true);
    expect(wire.data).toEqual(result.data);
    const output = bindings.operations[0]!.responses[0]!.fields[0]!.path.slice(1);
    expect(tableValue).toBe('result.' + node.id + '.data.' + output);
    expect(wire.data[output]).toEqual([{ id: 'p2', name: '样例乙' }]);
    const unauthenticated = await clinic(new Request(url));
    expect(unauthenticated.status).toBe(401);
    checkResponse('401', await unauthenticated.json());
    const missingPage = await clinic(new Request(new URL('/patients', url), { headers }));
    expect(missingPage.status).toBe(400);
    checkResponse('400', await missingPage.json());
  },
);

it('keeps an installed copy usable while detecting a mixed revision and an obsolete pagination binding', async () => {
  const old = patientContracts(1),
    next = patientContracts(2);
  expect(apiProjectionIssue(old.snapshot, old.bindings, next.manifest)).toMatchObject({
    code: 'STALE_SNAPSHOT',
  });
  expect(apiCallIssue(old.node.props, page, next.bindings)).toMatchObject({
    code: 'MISSING_INPUT',
    pointer: '/flows/query/nodes/list/props/queryParams/pageNumber',
  });
  const response = await patientServices(2).clinic(
    new Request(old.request.url, { headers: { authorization: 'Bearer fixture-alice' } }),
  );
  expect(response.status).toBe(400);
  delete old.snapshot.services[0]!.source;
  expect(apiProjectionIssue(old.snapshot, old.bindings, old.manifest)).toBeNull();
  next.manifest.operations[0]!.contractDigest = old.manifest.operations[0]!.contractDigest;
  expect(apiProjectionIssue(next.snapshot, next.bindings, next.manifest)).toMatchObject({
    code: 'STALE_SNAPSHOT',
  });
});

it('rejects changed targets, incomplete model sets, and preview-only data in a release', () => {
  const { snapshot, manifest, bindings, scenario } = patientContracts(1);
  const altered = structuredClone(manifest);
  altered.services[0]!.endpoints[0]!.baseUrl = 'https://other.example.invalid';
  expect(apiProjectionIssue(snapshot, bindings, altered)).toMatchObject({
    code: 'INCONSISTENT_PROJECTION',
  });
  expect(apiProjectionIssue(snapshot, bindings, { ...manifest, scenario })).toMatchObject({
    code: 'INVALID_FORMAT',
  });
  const mismatched = structuredClone(manifest);
  mismatched.operations[0]!.parameters[0]!.name = 'pageNumber';
  expect(apiProjectionIssue(snapshot, bindings, mismatched)).toEqual({
    code: 'INCONSISTENT_PROJECTION',
    pointer: '/snapshot/services/0/operations/0',
  });
  snapshot.services[0]!.models = [];
  expect(apiProjectionIssue(snapshot, bindings, manifest)).toMatchObject({
    code: 'INVALID_REFERENCE',
  });
});

it('rejects a mismatched project API format without rewriting or initializing the working copy', async ({
  onTestFinished,
}) => {
  const dir = await mkdtemp(join(tmpdir(), 'api-center-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'origamix.contracts.json');
  const source = JSON.stringify({ ...patientContracts(1).snapshot, version: 0 });
  await writeFile(path, source);
  await expect(readDesktopSnapshot(dir, 'project_console')).rejects.toThrow('应用接口快照格式');
  expect(await readFile(path, 'utf8')).toBe(source);
  await expect(readFile(join(dir, '.origamix', 'api-installation.json'))).rejects.toMatchObject({
    code: 'ENOENT',
  });
});
// Keep the expected bindings and wire plan independent of the compiler.
it.each([1, 2] as const)(
  'reproduces the reviewed patient contract for revision %i',
  async (revision) => {
    const { snapshot, bindings, manifest } = patientContracts(revision);
    const capabilities = { methods: ['GET'], encodings: [], queryString: false };
    const host = { debug: capabilities, execute: capabilities };
    const expected = { snapshot, bindings, manifest, diagnostics: [] };
    const { compiled } = await reviewApiDraft(snapshot, host, expected);
    expect(compiled).toEqual(expected);
    const altered = structuredClone(expected);
    altered.manifest.operations[0]!.responses[1]!.decoder = 'text';
    await expect(reviewApiDraft(snapshot, host, altered)).rejects.toThrow('重新预览');
  },
);
it('reports both sides of a patient upgrade before the node is changed', async () => {
  const before = patientContracts(1);
  const { snapshot, bindings, manifest } = patientContracts(2);
  const capabilities = { methods: ['GET'], encodings: [], queryString: false };
  const usage = {
    location: page,
    props: before.node.props,
    outputs: [{ status: '200', mediaType: 'application/json', path: '/records' }],
  };
  const review = await reviewApiDraft(
    snapshot,
    { debug: capabilities, execute: capabilities },
    { snapshot, bindings, manifest, diagnostics: [] },
    before.snapshot,
    [usage],
  );
  expect(review.issues).toMatchObject([
    {
      code: 'MISSING_INPUT',
      location: page,
      pointer: '/flows/query/nodes/list/props/queryParams/pageNumber',
    },
    { code: 'MISSING_OUTPUT', location: page, pointer: '/records' },
  ]);
  expect(review.requiresAuthorization).toBe(false);
});
