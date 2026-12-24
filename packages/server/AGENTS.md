# Server maintenance

Read the [root guide](../../AGENTS.md) first. See [README](README.md) for usage and commands.

## Service boundaries

- Keep command admission, step execution and settlement distinguishable. Centralize request identity and retry decisions. Keep locked rechecks next to the protected operation and preserve their order.

- `src/server.ts` exports only startServer. Web and utility process bootstraps live in `src/hosts/`. Keep tooling and evaluation out of runtime bundles. Use relative production imports or declared package exports. Preserve `scripts/eslint-boundaries.ts` and its architecture tests.
- HTTP owns authenticated adapters, scoped TypeBox validation and redacted errors. Keep loopback binding, bearer or browser session, Origin and service-instance checks. JSON operations use named POST routes with IDs in bodies. Health and SSE use GET. Preserve response envelopes and request IDs. Keep permissions narrow in `http/types.ts` and tools.
- Services own business rules. Repositories and filesystem services own persistence. Validate project/page/Run/conversation ownership before access. UI navigation is client state. Only consume Materials' pure Manifest and React-free validation exports. Generic validation and material-family semantics stay separate.
- `projects/desktop` owns authorized paths and manifest reconciliation. `projects/web` owns MySQL transactions. Reuse `projects/shared` rules and `projects/export` snapshot creation. Validate current runtime, framework, materialSet, shell, layout, routing and page references. Reject incompatible formats without conversion. ProjectService owns settings and read-only navigation.

## Persistence and recovery

- Use Drizzle query builders for business reads, writes, joins and pagination in both databases. Keep SQL fragments limited to expressions such as JSON operations and conditional aggregates. Reserve driver SQL for bootstrap, physical schema checks, connection-level management, migrations and tests of those boundaries. Bind queries to the connection that owns the transaction and locks.

- Serialize manifest read-modify-write and index reconciliation under the project queue. Coordinate exclusive project mutations, Run admission and page leases in `projects/project-activity.ts`. Only the current exclusive owner may nest Schema work. Never hold a project lock across a model request.
- Validate every existing path component, including metadata leaves, before reads, writes and cleanup. Reject traversal, symlinks, unauthorized directories, placeholder projects and conflicts. Never infer paths, silently replace missing user files or import external changes during reconciliation. Reload requires confirmation and matching Working version and target hash.
- `schema/schema-service.ts` owns the single page queue, validation and write order. Keep operation preparation and draft calculation free of writes. Both editing paths validate the complete candidate at the expected version. Preserve unrelated drafts. Only `revision-commit.ts` coordinates checkpoint recovery. Only ProjectApplyService writes target Schema during initialization and explicit Apply. Retain idempotent request receipts and external-change checks.
- SQLite models and initialization DDL must agree. Keep exact version, column, index and live-schema checks. Never add foreign keys, cascades or equivalent triggers. Enforce ownership, ordering and orphan handling in services. File replacement cannot guarantee multi-file or database atomicity.
- Desktop prepares the page Agent receipt before writing Working, then confirms it. Reconcile against Run, page, operation digest, version and hash without replay. Keep evidence until page deletion. Web checks ownership and version and writes Working plus receipt on one transaction connection under the project row lock. A matching committed receipt remains evidence after later edits. One host owns recovery. Reject mismatched MySQL schemas without reset.
- Manual and Agent deletion share preflight and locked revalidation. Check live drafts, latest saved and applied references, active tasks and external changes. Validate source ancestors and archive paths. Archive source before metadata cleanup. Retain pending, files-removed and completed receipts across restarts and index rebuilds. Block Schema access to marked IDs. Resume only on explicit delete, never touch a replacement with the same slug.
- Capture Web saved pages under lock and package after release. Use the same page generator and template allowlist as Desktop. Exclude dependencies, caches, archives, symlinks, secrets and generated output. Authenticated template downloads select a supplied version, never a client path.

## Agent and diagnostics

- Page admission belongs to `agent/page/agent-service.ts`. Keep one active Run per page and four globally. Preserve duplicate identity. Bind the selected model, page and starting version at admission. Main protects the Desktop master key. Server encrypts provider keys for both hosts. Never expose secrets in logs or client responses.
- Keep execution, terminal submission, settlement and state transitions in their respective page modules. Allocate new IDs through the existing tools. Stage typed operations in the Run-owned `agent_page_schema` workspace. Only `complete_page_run` promotes a validated candidate to Working under the original version and hash. Never replay a retained prefix or restore a candidate from a different conversation. Check flow references, executable changes, material capabilities, size and budget before commit. Count every provider turn, disable hidden retries and abort fatal budget errors. Keep validation errors actionable and redacted.
- Project start, resume, decision and history handlers share `agent/project/project-execution.ts` reservations and conditional checkpoints. Retain scoped request identity, confirmation expiry, stable step-derived page IDs and child Run receipts. Delegate page edits through Page Agent. Never retry an ambiguous commit or restart model work during recovery.
- SSE is transient. Bound replay and backpressure, recover terminal results from durable records. Filter runtime reports by page, Working version/hash, preview and sequence. Bound caches. Audit only safe metadata and digests. Redact unexpected failures before persistence, SSE and logging.
- Fence admission, abort and drain tasks, close streams then databases. A drain timeout preserves persistence for an explicit close retry. Clean up startup failures.

## Verification

Prepare Materials before isolated checks. Run `pnpm check` and `pnpm --filter @origamix/server gate:agent` for Agent work. The gate uses synthetic fixtures. Use service tests first, limited HTTP coverage and temporary data. Run relevant `pnpm test:integration` targets for Desktop, Web, template or supervisor changes. Cover interrupted writes and concurrency when changing persistence.
